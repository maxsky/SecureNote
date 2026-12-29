// 部件测试里的编辑页：没有 WebView，桥的请求在这里按编辑器的样子回答（docs/15-mobile-client.md 第 5.3 节）。
// 「编辑器」里只记一份 Markdown 文本：富文本笔记的文档是一段话，内容就是这段文本。
import 'dart:async';
import 'dart:convert';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:securenote/core/editor/editor_bridge.dart';
import 'package:securenote/core/editor/editor_runtime.dart';
import 'package:securenote/core/editor_bundle.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
import 'package:securenote/domain/vault/vault_session.dart';

const testManifest = EditorManifest(
  bridge: 1,
  schemaVersion: 3,
  csp: '',
  colors: EditorColors(
    text: ['red', 'blue'],
    highlight: ['yellow', 'green'],
    swatches: {
      'text': {
        'light': {'red': '#cf222e', 'blue': '#0969da'},
        'dark': {'red': '#ff7b72', 'blue': '#79c0ff'},
      },
      'highlight': {
        'light': {'yellow': '#fff8c5', 'green': '#dafbe1'},
        'dark': {'yellow': '#4b3d00', 'green': '#033a16'},
      },
    },
  ),
);

/// 只有一段话的富文本文档
Map<String, Object?> paragraphDoc(String text) => {
  'type': 'doc',
  'content': [
    {
      'type': 'paragraph',
      if (text.isNotEmpty)
        'content': [
          {'type': 'text', 'text': text},
        ],
    },
  ],
};

String textOfDoc(Object? doc) {
  final buffer = StringBuffer();
  void walk(Object? node) {
    if (node is! Map) return;
    if (node['text'] is String) buffer.write(node['text']);
    for (final child in node['content'] as List? ?? const []) {
      walk(child);
    }
  }

  walk(doc);
  return buffer.toString();
}

class FakeEditorRuntime extends EditorRuntime {
  @override
  final EditorManifest manifest = testManifest;

  final _events = StreamController<BridgeEvent>.broadcast();

  /// 收到的请求，按顺序
  final requests = <(String, Map<String, Object?>)>[];

  /// 编辑器里此刻的内容
  String format = 'markdown';
  String text = '';

  /// 编辑还是阅读（setDocument 的 view）、Markdown 的视图
  String? view;
  String? mode;

  /// 编辑器能不能改（setDocument 的 editable、setEditable）
  bool editable = true;

  /// 全屏阅读的样子（setDocument 的 fullscreen、setFullscreen）、跳到过的标题（D49）
  bool fullscreen = false;

  /// 编辑器上面盖着阅读层（openReading、closeReading）
  bool covered = false;
  final jumps = <String>[];

  /// 下一次 getDocument（或者 compose）量出来超过上限
  bool exceeded = false;

  /// 拼过的正文（接收分享，compose 的参数）
  final composed = <Map<String, Object?>>[];

  /// 插入过的附件（finishUpload 的 attachment），和收到失败的上传（failUpload 的 token）
  final inserted = <Map<String, Object?>>[];
  final failedUploads = <String>[];

  /// 编辑器里引用的附件 id（正文里的 `sn-attachment:<id>`）
  List<String> get attachmentIds => [
    for (final match in RegExp(r'sn-attachment:([0-9a-f-]{36})').allMatches(text)) match.group(1)!,
  ];

  List<String> types() => [for (final (type, _) in requests) type];

  void emit(String type, [Object? payload]) => _events.add(BridgeEvent(type, payload));

  /// 用户在编辑器里打字：内容变了，发 dirty
  void type(String value) {
    text = value;
    emit('dirty');
  }

  @override
  Stream<BridgeEvent> get events => _events.stream;

  @override
  Future<Object?> request(
    String type, [
    Map<String, Object?> payload = const {},
    Duration timeout = const Duration(seconds: 20),
  ]) async {
    requests.add((type, payload));
    switch (type) {
      case 'setDocument':
        format = payload['format'] as String;
        view = payload['view'] as String?;
        mode = payload['mode'] as String?;
        editable = payload['editable'] as bool? ?? true;
        fullscreen = payload['fullscreen'] as bool? ?? false;
        covered = false;
        text = format == 'rich' ? textOfDoc(payload['doc']) : payload['markdown'] as String? ?? '';
        return {'kind': view == 'read' ? 'viewer' : format, 'reused': false};
      case 'setFullscreen':
        fullscreen = payload['on'] as bool;
        return null;
      case 'openReading' || 'closeReading':
        covered = type == 'openReading';
        return null;
      case 'scrollToHeading':
        jumps.add(payload['id'] as String);
        return null;
      case 'setEditable':
        editable = payload['editable'] as bool;
        return null;
      case 'setView':
        mode = payload['mode'] as String?;
        return null;
      case 'getDocument':
        if (view != 'edit') throw const BridgeException('getDocument', 'no editor');
        return {
          'format': format,
          if (format == 'rich') ...{'doc': paragraphDoc(text), 'schemaVersion': 3},
          'markdown': text,
          'excerpt': text,
          'attachmentIds': attachmentIds,
          'size': {'exceeded': exceeded},
        };
      case 'toRich':
        final source = payload['markdown'] as String? ?? '';
        return {
          'doc': jsonEncode(paragraphDoc(source)),
          'markdown': source,
          'excerpt': source,
          'schemaVersion': 3,
          'exceeded': false,
        };
      case 'compose':
        // 接收分享（M12 阶段 6）：文字一段一段，附件的写法跟在后面（真的由编辑器包的 composeNote 拼）
        final attachments = [
          for (final item in (payload['attachments'] as List? ?? const [])) (item as Map).cast<String, Object?>(),
        ];
        final source = [
          if ((payload['text'] as String? ?? '').trim().isNotEmpty) payload['text'] as String,
          for (final a in attachments) '${a['kind'] == 'file' ? '' : '!'}[${a['name']}](sn-attachment:${a['id']})',
        ].join('\n\n');
        composed.add(payload);
        return {
          'format': payload['format'],
          if (payload['format'] == 'rich') 'doc': jsonEncode(paragraphDoc(source)),
          'markdown': source,
          'excerpt': payload['text'],
          'attachmentIds': [for (final a in attachments) a['id']],
          'schemaVersion': payload['format'] == 'rich' ? 3 : 0,
          'size': {'exceeded': exceeded},
        };
      case 'beginUpload':
        // 只有编辑器能插入；阅读视图里不接受
        return view == 'edit';
      case 'finishUpload':
        final attachment = (payload['attachment']! as Map).cast<String, Object?>();
        inserted.add(attachment);
        // 和编辑器一样插入引用（富文本是附件节点，派生的 Markdown 里也是这样的写法），然后发 dirty
        final kind = attachment['kind'];
        final mark = kind == 'file' ? '' : '!';
        this.type('$text\n$mark[${attachment['name']}](sn-attachment:${attachment['id']})');
        return null;
      case 'failUpload':
        failedUploads.add(payload['token'] as String);
        return null;
      case 'clear':
        view = null;
        text = '';
        return null;
      default:
        return null;
    }
  }

  @override
  Widget buildView() => Container(
    key: const Key('fake-webview'),
    alignment: Alignment.topLeft,
    child: Text(text, key: const Key('fake-webview-text')),
  );

  /// 最后一次 configure 给的外部媒体策略（普通笔记、私密笔记各用自己的那项）
  String? externalMedia;

  /// 每次 configure 给的外部媒体策略，和给之前最后一个请求（换区时要先 clear）
  final mediaPolicies = <(String, String?)>[];

  /// 最后一次 configure 给的底部留白（百分比，0 是关掉）
  int? endSpace;

  @override
  Future<void> configure({String? theme, String? externalMedia, bool? attachments, int? endSpace}) async {
    if (externalMedia != null) {
      this.externalMedia = externalMedia;
      mediaPolicies.add((externalMedia, requests.lastOrNull?.$1));
    }
    if (endSpace != null) this.endSpace = endSpace;
  }

  /// 上锁时清理过几次、重新加载过几次（私密笔记本，M11 阶段 6）
  int scrubs = 0;
  int reloads = 0;

  @override
  Future<void> scrub() async {
    scrubs++;
    vaultShown = false;
    text = '';
  }

  @override
  Future<void> reload() async => reloads++;

  @override
  Future<void> dispose() async => _events.close();
}

/// 编辑页的 WebView：[runtime] 为 null 时是「用不了」（系统 WebView 太旧）
class FakeEditorEngine extends EditorEngine {
  FakeEditorEngine(this.runtime);

  final EditorRuntime? runtime;

  @override
  EditorState build() {
    // 和真的一样：私密笔记本上锁时清掉显示过私密笔记的编辑页
    ref.onDispose(
      ref.read(vaultLockHooksProvider).add(() async {
        final runtime = this.runtime;
        if (runtime == null || !runtime.vaultShown) return;
        await runtime.scrub();
        await runtime.reload();
      }),
    );
    return runtime == null ? const EditorUnavailable(null) : EditorReady(runtime!);
  }

  @override
  Future<void> warm({required String lang, required String theme}) async {}
}
