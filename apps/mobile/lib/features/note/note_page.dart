// 笔记页（docs/15-mobile-client.md 第 5 节）：WebView 里的编辑器和阅读视图，列表和其余界面是原生的。
//
// - 点开先是阅读视图（只读渲染器），导航栏上点「编辑」才换成编辑器（2026-12-01 定的，D37）；新建的笔记、
//   被拒绝后「去修改」直接进编辑（地址里带 ?edit=1）。
// - 编辑时和移动 Web 的编辑页一样：上面是标题，下面是编辑器，最下面是贴着键盘的工具栏；Markdown 笔记在源码和预览
//   之间切换（每篇上次用的视图记在这台手机上）。导航栏中间是保存状态，点一下马上保存。
// - 保存见 domain/editor/note_saver.dart：停 1 秒写进本地库，停 4 秒或满 30 秒推上去，离开、切到后台、点「完成」时马上。
// - 别处改了这篇：阅读时直接换成新的；编辑时没有没存的改动就换成新的，有的话（同步那一刻正在打字）另存为冲突副本。
// - 被服务端拒绝的改动：顶上提示，可以「丢弃」（新建的）或「放弃改动」（已有的）；不修改就离开，也算放弃（D37）。
// - 新建（D46，App 2026-12-15 跟上 Web）：点「新建」只在内存里准备一篇（fresh_notes.dart），标题或正文第一次有输入时
//   才写进本地库；什么都没写就离开，它就没有存在过。这次打开期间写进本地库的，离开时标题和正文又都空了，就彻底删掉；
//   已有的笔记被删空不动。
// - 断网（D46）：私密笔记断网时只读（最近一次同步连不上服务器），顶上说明，按 5、15、30、60 秒再试，连上后恢复编辑；
//   断网之前写进本地库的照常推。这次新建、服务端还没收到过的私密笔记，断着网离开时丢掉（私密笔记本不留没上传的新笔记）。
//   普通区服务端还没收到过的笔记，连不上、暂停写入时顶上说明先存在手机上、之后自动上传。
// - 不能编辑的：在回收站里、由更新的版本创建、内容校验失败、不认识的类型，只用阅读视图，顶上说明原因。
// - 系统 WebView 被停用或低于 126：只显示纯文本（富文本笔记显示派生的 Markdown），提示去更新。
// - 分享（阶段 7½）：导航栏上「更多」的左边，和移动 Web 一样；实例不能分享、在回收站里时没有。打开前先存好、推上去。
// - 私密笔记本里的笔记（M11，地址在 /vault 下面）也是这一页：读的是解锁时解开的标题和正文，写之前先加密；
//   没有分享；标题下面标出「私密笔记本」；上锁时先把改动加密写进本地库、清空编辑器，再丢钥匙（vault_session.dart）。
//   附件（阶段 6）：选的文件先加密再排进队列，编辑器只拿得到私密附件（回环服务现解密）；点文件卡片先说明会以明文交给
//   别的 App（attachment_actions.dart）。
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:clock/clock.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:sn_api/sn_api.dart' show ApiException, ApiFailureKind, SecureNoteApiNames;
import 'package:sn_store/sn_store.dart';

import '../../core/editor/editor_bridge.dart';
import '../../core/platform/attachment_platform.dart';
import '../../core/editor/editor_runtime.dart';
import '../../core/editor_bundle.dart';
import '../../core/platform/sensitive_clipboard.dart';
import '../../core/platform/system_bars.dart';
import '../../core/platform/webview_info.dart';
import '../../core/theme/theme_providers.dart';
import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/attachments/attachments.dart';
import '../../domain/editor/editor_providers.dart';
import '../../domain/instances/instance_api.dart';
import '../../domain/editor/note_blank.dart';
import '../../domain/editor/note_saver.dart';
import '../../domain/editor/outline.dart';
import '../../domain/library/fresh_notes.dart';
import '../../domain/library/library_actions.dart';
import '../../domain/library/library_providers.dart';
import '../../domain/library/space.dart';
import '../../domain/lock/app_lock.dart';
import '../../domain/sync/sync_controller.dart';
import '../../domain/sync/upload_hold.dart';
import '../../domain/vault/vault_session.dart';
import '../../l10n/app_localizations.dart';
import '../library/library_widgets.dart';
import '../share/share_sheet.dart';
import '../vault/zone_move_dialog.dart';
import 'attachment_actions.dart';
import 'editor_toolbar.dart';
import 'editor_warmup.dart';
import 'outline_sheet.dart';
import '../../core/ui/app_dialog.dart';

/// 不能编辑的原因。undecryptable：私密笔记本里正文的密文解不开
enum ReadOnlyReason { trashed, newer, invalid, unknownFormat, undecryptable }

/// WebView 里此刻显示的正文
typedef _Text = ({String format, String? doc, String markdown});

class NotePage extends ConsumerStatefulWidget {
  const NotePage({super.key, required this.id, this.space = Space.normal, this.edit = false});

  final String id;

  /// 普通区，或者私密笔记本
  final Space space;

  /// 打开就进编辑
  final bool edit;

  @override
  ConsumerState<NotePage> createState() => _NotePageState();
}

class _NotePageState extends ConsumerState<NotePage> with WidgetsBindingObserver {
  late bool _editing = widget.edit;
  late final NoteSaver _saver;
  late final SyncController _sync;
  late final LibraryActions _actions;
  void Function()? _unregisterFlush;
  void Function()? _unregisterSettle;

  EditorRuntime? _runtime;
  StreamSubscription<BridgeEvent>? _events;

  /// WebView 里此刻的正文、是在编辑还是阅读、Markdown 的视图
  _Text? _shownText;
  bool _shownEditing = false;
  String? _shownView;

  /// 编辑时正文基于的服务端版本：变了而且内容也不是自己存的，就是别处改了
  int? _knownBase;

  /// 编辑时看到正文要重新下载（冲突副本生成之后、被拒绝的改动放弃之后）
  bool _awaitingRemote = false;
  bool _reconciling = false;
  bool _again = false;

  bool _fetchStarted = false;
  bool _fetching = false;

  /// 编辑器报告的内容问题：newer / invalid
  String? _contentError;
  Map<String, Object?>? _selection;
  int _mediaPending = 0;

  /// 编辑时点过「全部加载」外部媒体（「安全加载」时要点的只剩视频和音频，图片本来就代取了；换了加载策略就不算数了）：进全屏阅读自动带过去（D49）
  bool _mediaLoaded = false;

  /// 目录、正在看的那一节（D49，编辑器报的）
  List<OutlineItem> _outline = const [];
  String? _activeHeading;

  /// 全屏阅读（D49）：藏起系统栏，只读。从编辑里进来的，_editing 不变，退出后接着编辑
  bool _reading = false;

  final _title = TextEditingController();
  final _titleFocus = FocusNode();
  Timer? _titleTimer;
  bool _titleDirty = false;
  bool _titleEdited = false;

  /// 打开时这篇有被拒绝的改动（不修改就离开算放弃）
  bool? _rejectedAtOpen;

  /// 点「新建」准备的、打开时本地库里还没有的这一篇（D46）。本地库里有了这一行之后不再用
  FreshNote? _fresh;
  late final FreshNotes _freshNotes;

  /// 正在（或已经）把准备的那一篇写进本地库
  Future<void>? _materializing;

  /// 写进本地库时用的标题（库的监听推过来之前，页面按它显示）
  String _materializedTitle = '';

  /// 这一篇是这次打开期间写进本地库的：离开时标题和正文都空着，就彻底删掉
  bool _createdHere = false;

  /// 私密笔记断网时只读（D46）：最近一次同步连不上服务器。只读期间隔一阵再同步一次，连上就恢复
  bool _offlineLocked = false;
  Timer? _offlineRetry;
  int _offlineAttempts = 0;
  bool _left = false;
  AppLocalizations? _l10n;

  String get _id => widget.id;

  Space get _space => widget.space;

  bool get _vault => _space == Space.vault;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _sync = ref.read(syncControllerProvider.notifier);
    _actions = ref.read(libraryActionsProvider(_space));
    _freshNotes = ref.read(freshNotesProvider.notifier);
    final fresh = ref.read(freshNotesProvider)[_id];
    if (fresh != null && fresh.space == _space) _fresh = fresh;
    _saver = NoteSaver(
      // WebView 已经被别的笔记页占了（替换成了另一篇）：里面不是这篇，不能取
      read: () async {
        if (!_holding) throw StateError('the editor shows another note');
        return ((await _runtime!.request('getDocument')) as Map).cast<String, Object?>();
      },
      save: (body) async {
        await _whenCreated();
        final library = await _actions.writer();
        await library.saveContent(_id, body, notify: false);
        _shownText = (format: body.format, doc: body.doc, markdown: body.markdown);
      },
      push: () => unawaited(_sync.syncNow()),
      onTooLarge: () => Toast.post(_l10n?.editorTooLarge ?? ''),
      onChanged: () {
        if (mounted) setState(() {});
      },
    );
    // 同步之前先把编辑器里没存的写进本地库（不在这里推：同步本身就要推）
    _unregisterFlush = _sync.registerFlush(() async {
      await _flushTitle();
      if (_editing) await _saver.flush();
    });
    ref.listenManual(editorEngineProvider, (_, next) => _onEngine(next), fireImmediately: true);
    ref.listenManual(noteContentProvider(_space, _id), (_, next) {
      _lastContent = next.value;
      _schedule();
    });
    ref.listenManual(noteRowProvider(_space, _id), (previous, next) => _onRow(previous?.value, next.value));
    if (_vault) {
      // 上锁之前（钥匙还在）：改动加密写进本地库，清空编辑器，之后这一页随路由回到解锁页
      _unregisterSettle = ref.read(vaultSessionProvider.notifier).registerSettle(_settleForLock);
      // 不能离线写私密笔记（D46）：连不上服务器时只读。每次同步完按它的结果；进编辑时另外探测一次
      _offlineLocked = ref.read(syncControllerProvider).status == SyncStatus.offline;
      if (_offlineLocked) _scheduleOfflineRetry();
      ref.listenManual(syncControllerProvider, (_, next) {
        // 正在同步、别的连接在同步（这次没问服务器）：不算
        if (next.syncing || next.status == null || next.status == SyncStatus.busy) return;
        _setOfflineLocked(next.status == SyncStatus.offline);
      });
      if (widget.edit && _fresh == null) scheduleMicrotask(() => unawaited(_checkOnline()));
    }
    // 应用锁锁上了：编辑器失去焦点、收起键盘（回来时键盘不在锁屏上弹出来，打的字不进笔记）
    ref.listenManual(appLockProvider.select((s) => s.locked), (_, locked) {
      if (locked) unawaited(_blurEditor());
    });
    ref.listenManual(notePendingProvider(_id), (_, next) {
      final rows = next.value;
      if (rows != null) _rejectedAtOpen ??= rows.any((row) => row.rejectedCode != null);
    }, fireImmediately: true);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _l10n = AppLocalizations.of(context);
    warmEditor(context, ref);
    final theme = editorThemeOf(context);
    final runtime = _runtime;
    if (runtime != null) unawaited(runtime.configure(theme: theme).catchError((Object _) {}));
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // 切到后台马上存、马上推：之后系统随时可能结束 App
    if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) unawaited(_flushAll(push: true));
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(setImmersive(false));
    _unregisterSettle?.call();
    _offlineRetry?.cancel();
    unawaited(_leave());
    _titleTimer?.cancel();
    _title.dispose();
    _titleFocus.dispose();
    super.dispose();
  }

  // ---------------------------------------------------------------- WebView

  void _onEngine(EditorState state) {
    final runtime = state is EditorReady ? state.runtime : null;
    if (identical(runtime, _runtime)) return;
    _detach();
    if (runtime == null) {
      _scheduleSetState();
      return;
    }
    _runtime = runtime;
    runtime.holder.addListener(_onHolder);
    _events = runtime.events.listen(_onEvent);
    // 占住 WebView 放到这一帧之后：另一个笔记页（被替换掉的那个）还在树里，不能在构建的过程中通知它
    scheduleMicrotask(() {
      if (mounted && identical(_runtime, runtime)) runtime.hold(this, vault: _vault);
    });
    // 上一篇是另一区的，可能还没来得及清掉：先清，再换加载策略。不然上一篇的外部图片会按这一区的策略加载，
    // 私密笔记引用的地址就交给了实例或图床
    if (runtime.showingVault != _vault) {
      unawaited(runtime.request('clear').catchError((Object _) => null));
    }
    final prefs = ref.read(libraryPreferencesProvider);
    final attachments = _attachmentsEnabled(ref.read(syncStateRowProvider).value);
    unawaited(
      runtime
          .configure(
            externalMedia: prefs.externalMediaFor(vault: _vault),
            attachments: attachments,
            endSpace: prefs.editorEndSpace,
          )
          .catchError((Object _) {}),
    );
    _schedule();
    _scheduleSetState();
  }

  void _detach() {
    final runtime = _runtime;
    if (runtime == null) return;
    runtime.holder.removeListener(_onHolder);
    runtime.release(this);
    unawaited(_events?.cancel());
    _events = null;
    _runtime = null;
    _shownText = null;
    _shownView = null;
    _outline = const [];
    _activeHeading = null;
  }

  void _onHolder() => _scheduleSetState();

  bool get _holding => _runtime != null && _runtime!.holder.value == this;

  void _onEvent(BridgeEvent event) {
    if (!_holding || !mounted) return;
    switch (event.type) {
      case 'dirty' when _shownEditing:
        _saver.markDirty();
        // 准备着的新笔记第一次有输入：马上写进本地库
        if (_unborn) unawaited(_materialize().catchError((Object _) {}));
      case 'selection':
        setState(() => _selection = event.map);
      case 'externalMedia':
        setState(() => _mediaPending = event.map['pending'] as int? ?? 0);
      case 'outline':
        setState(() => _outline = outlineItemsOf(event.map['items']));
      case 'activeHeading':
        // 只在打开目录时用到，不用重画
        _activeHeading = event.map['id'] as String?;
      case 'contentError':
        // 编辑器认出这篇由更新的版本创建、或者内容不合规定：只读显示，没有可以保存的内容
        setState(() {
          _contentError = event.map['reason'] as String? ?? 'invalid';
          _editing = false;
        });
        _schedule();
      case 'notice':
        _onNotice(event.map['code'] as String? ?? '');
      case 'openAttachment':
        if (event.map['id'] case final String id) unawaited(openAttachmentFlow(context, ref, id, space: _space));
      case 'copyText':
        // 代码块的「复制」。标成敏感：代码块里常有密钥、.env 这类内容，Android 13 起复制的预览里不显示内容。
        // 编辑器的按钮自己会显示「已复制」，这里不再提示
        if (event.map['text'] case final String text) unawaited(copySensitive(text));
    }
  }

  // ---------------------------------------------------------------- 附件

  /// 选文件上传（维护者定的「先插入、后台上传」，D37）：编辑器先在插入的位置显示占位，文件排进上传队列后马上换成附件节点，
  /// 图片从本机的副本显示；上传在后台进行，离开编辑页也不中断
  Future<void> _upload(UploadSource source) async {
    final l10n = AppLocalizations.of(context);
    final platform = ref.read(attachmentPlatformProvider);
    List<PickedFile> picked;
    try {
      // 选择器开着时离开 App 不算（应用锁）
      picked = await ref
          .read(appLockProvider.notifier)
          .whileAway(
            () async => switch (source) {
              UploadSource.photos => await platform.pickImages(),
              UploadSource.camera => [?await platform.takePhoto()],
              UploadSource.files => await platform.pickFiles(),
            },
          );
    } catch (_) {
      Toast.post(l10n.uploadPickFailed);
      return;
    }
    for (final file in picked) {
      final runtime = _runtime;
      if (!mounted || runtime == null || !_holding || !_shownEditing) {
        await _discardPicked(file);
        continue;
      }
      final token = newMutationId();
      final began = await runtime
          .request('beginUpload', {'token': token, 'name': file.name})
          .catchError((Object _) => false);
      if (began != true) {
        await _discardPicked(file);
        continue;
      }
      try {
        final inserted = await ref.read(uploadControllerProvider.notifier).add(file, noteId: _id, space: _space);
        await runtime.request('finishUpload', {'token': token, 'attachment': inserted.toJson()});
      } catch (error) {
        Toast.post(error is UploadRefused ? uploadRefusedMessage(l10n, error) : l10n.uploadAddFailed(file.name));
        unawaited(runtime.request('failUpload', {'token': token}).catchError((Object _) => null));
        await _discardPicked(file);
      }
    }
  }

  /// 没用上的选择器副本删掉（选择器复制到了 App 的缓存目录）
  Future<void> _discardPicked(PickedFile file) async {
    try {
      final copy = File(file.path);
      if (await copy.exists()) await copy.delete();
    } catch (_) {}
  }

  void _onNotice(String code) {
    final l10n = _l10n;
    if (l10n == null) return;
    final message = switch (code) {
      'attachments-disabled' => l10n.editorNoticeAttachmentsDisabled,
      'upload-unavailable' => l10n.editorNoticeUploadUnavailable,
      'size-warning' => l10n.editorNoticeSizeWarning,
      'size-exceeded' => l10n.editorNoticeSizeExceeded,
      'external-media-rejected' => l10n.editorNoticeExternalMediaRejected,
      _ => null,
    };
    if (message != null) Toast.post(message);
  }

  void _schedule() => scheduleMicrotask(() {
    if (mounted) unawaited(_reconcile());
  });

  void _scheduleSetState() => scheduleMicrotask(() {
    if (mounted) setState(() {});
  });

  /// 让 WebView 显示该显示的：正文变了、阅读和编辑切换了、Markdown 换了视图
  Future<void> _reconcile() async {
    if (_reconciling) {
      _again = true;
      return;
    }
    _reconciling = true;
    try {
      do {
        _again = false;
        await _reconcileOnce();
      } while (_again && mounted);
    } catch (_) {
      // 页面重新加载、WebView 被换掉之类：下次有变化再来
    } finally {
      _reconciling = false;
    }
  }

  Future<void> _reconcileOnce() async {
    final runtime = _runtime;
    final row = _currentRow();
    final content = _currentContent();
    if (runtime == null || !_holding || row == null) return;
    if (content == null) {
      _fetchContent();
      return;
    }
    if (content.baseVersion < row.contentVersion && content.baseVersion >= 0) _fetchContent();
    if (_readOnly(row, content)
        case ReadOnlyReason.unknownFormat || ReadOnlyReason.invalid || ReadOnlyReason.undecryptable) {
      return;
    }
    final text = (format: content.format, doc: content.doc, markdown: content.markdown);
    if (content.baseVersion == -1) {
      // 正文要重新下载（冲突副本已经生成、或者放弃了被拒绝的改动）：先接着显示手上的
      if (_shownEditing) _awaitingRemote = true;
      if (_shownText != null) return;
    }
    final editing = _editing && _canEdit(row, content);
    final view = ref.read(markdownViewsProvider)[_id] ?? 'source';

    if (_shownEditing && editing) {
      // 编辑中：正文以编辑器里的为准，只有别处改了才换
      final remote = content.baseVersion != _knownBase && !_sameText(text, _saver.lastSaved) && text != _shownText;
      if (!remote) {
        if (content.baseVersion != _knownBase && content.baseVersion >= 0) _knownBase = content.baseVersion;
        if (content.format == 'markdown' && view != _shownView) {
          await runtime.request('setView', {'mode': view});
          _shownView = view;
        }
        return;
      }
      await _onRemoteWhileEditing(row);
    } else if (text == _shownText && editing == _shownEditing && (!editing || view == _shownView)) {
      return;
    }

    final payload = <String, Object?>{
      'format': content.format,
      'view': editing ? 'edit' : 'read',
      'markdown': content.markdown,
      // 私密笔记断网时只读（D46）
      'editable': !_offlineLocked,
      'mode': view,
      'keepScroll': _shownText != null,
      'fullscreen': _reading && !editing,
      if (content.format == 'rich') ...{
        'doc': jsonDecode(content.doc ?? 'null'),
        'schemaVersion': content.schemaVersion,
      },
    };
    await runtime.request('setDocument', payload);
    _shownText = text;
    _shownEditing = editing;
    _shownView = view;
    // 全屏阅读时别处改了这篇：编辑器换成新的，阅读层再盖上
    if (editing && _reading) await _coverEditor(runtime);
    if (editing) {
      _knownBase = content.baseVersion;
      _saver.lastSaved = null;
    }
  }

  bool _sameText(_Text text, NoteBody? body) =>
      body != null && body.format == text.format && body.doc == text.doc && body.markdown == text.markdown;

  /// 编辑中别处改了这篇（同步下载了新的正文）
  Future<void> _onRemoteWhileEditing(NoteRow row) async {
    final l10n = _l10n!;
    var copied = _awaitingRemote;
    _awaitingRemote = false;
    if (_saver.dirty) {
      // 同步那一刻还在打字：编辑器里这些改动另存为冲突副本，不丢
      try {
        await _saveCopy(row, suffix: true);
        copied = true;
      } catch (_) {}
    }
    Toast.post(copied ? l10n.editorConflictCopied : l10n.editorRemoteUpdated);
  }

  /// 用编辑器里的内容另建一篇（冲突副本，或者原笔记已经被彻底删除）。返回新笔记的 id
  Future<String?> _saveCopy(NoteRow row, {required bool suffix}) async {
    final runtime = _runtime;
    if (runtime == null) return null;
    final snapshot = ((await runtime.request('getDocument')) as Map).cast<String, Object?>();
    final library = await _actions.writer();
    final texts = CopyTexts.of(_l10n!.localeName == 'en' ? 'en' : 'zh-CN');
    final base = _title.text.isNotEmpty && _editing ? _title.text : row.title;
    final title = suffix
        ? '${base.isEmpty ? texts.untitled : base}${texts.conflictSuffix(copyStamp(clock.now().millisecondsSinceEpoch))}'
        : base;
    return library.createNote(folderId: row.folderId, title: title, body: noteBodyFromSnapshot(snapshot));
  }

  void _fetchContent() {
    if (_fetchStarted) return;
    _fetchStarted = true;
    _fetching = true;
    _scheduleSetState();
    unawaited(
      _sync.fetchContentNow(_id, space: _space).whenComplete(() {
        _fetching = false;
        if (mounted) setState(() {});
      }),
    );
  }

  // ---------------------------------------------------------------- 新建（D46）

  /// 最后读到的本地库里的那一行和正文：离开时（页面可能已经拆掉，不能再用 ref）按它判断
  NoteRow? _lastRow;
  NoteContentRow? _lastContent;

  /// 这篇的元数据：本地库里的那一行；还没写进去的新笔记用准备好的
  NoteRow? _currentRow() {
    if (mounted) _lastRow = ref.read(noteRowProvider(_space, _id)).value;
    return _lastRow ?? _fresh?.row(title: _materializedTitle);
  }

  NoteContentRow? _currentContent() {
    if (mounted) _lastContent = ref.read(noteContentProvider(_space, _id)).value;
    return _lastContent ?? _fresh?.content;
  }

  /// 点「新建」准备的这一篇还没有输入过（本地库里没有它）
  bool get _unborn => _fresh != null && _materializing == null;

  /// 第一次有输入：把准备的这一篇写进本地库（标题是此刻标题框里的，正文先是空的，随后照常存）。只写一次；
  /// 没写成（比如私密笔记本正好上了锁）的下次输入再试
  Future<void> _materialize() {
    final fresh = _fresh;
    if (fresh == null) return Future.value();
    return _materializing ??= () async {
      final title = _title.text;
      try {
        await _actions.materialize(fresh, title: title);
      } catch (_) {
        _materializing = null;
        rethrow;
      }
      _materializedTitle = title;
      _createdHere = true;
      if (mounted) setState(() {});
    }();
  }

  /// 存标题、存正文之前：准备着的新笔记先写进本地库
  Future<void> _whenCreated() async {
    if (_fresh == null || _createdHere) return;
    await _materialize();
  }

  /// 离开时这一篇是空的：标题只有空白，正文（最后存的，或者本地库里的）导出的 Markdown 只有空白、也没有附件引用
  bool _leftBlank() {
    final title = _editing ? _title.text : (_currentRow()?.title ?? '');
    if (!isBlankTitle(title)) return false;
    final saved = _saver.lastSaved;
    if (saved != null) return isBlankBody(saved.markdown, saved.attachmentIds);
    final content = _currentContent();
    return content != null && isBlankBody(content.markdown, attachmentIdsOf(content.attachmentIds));
  }

  // ---------------------------------------------------------------- 私密笔记断网时只读（D46）

  void _setOfflineLocked(bool locked) {
    if (!mounted || locked == _offlineLocked) return;
    _offlineLocked = locked;
    if (locked) {
      _titleFocus.unfocus();
      _scheduleOfflineRetry();
    } else {
      _offlineRetry?.cancel();
      _offlineAttempts = 0;
    }
    // 编辑器切成只读（或者恢复），内容和撤销记录不动
    if (_shownEditing && _holding) {
      unawaited(_runtime?.request('setEditable', {'editable': !locked}).catchError((Object _) => null));
    }
    setState(() {});
  }

  /// 只读期间隔一阵探测一次服务器：5、15、30 秒，之后每 60 秒（和 Web 保存失败后重试的间隔一样）。
  /// 连上了就恢复编辑，接着同步一次，断网之前写进本地库的推上去
  void _scheduleOfflineRetry() {
    _offlineRetry?.cancel();
    const steps = [5, 15, 30, 60];
    final wait = Duration(seconds: steps[math.min(_offlineAttempts, steps.length - 1)]);
    _offlineAttempts++;
    _offlineRetry = Timer(wait, () async {
      if (!mounted || !_offlineLocked) return;
      if (await _checkOnline()) {
        unawaited(_sync.syncNow());
      } else if (mounted && _offlineLocked) {
        _scheduleOfflineRetry();
      }
    });
  }

  /// 探测一次服务器（同步的 head 请求，和新建私密笔记之前的一样）。连不上就只读，连得上就恢复。返回连没连上；
  /// 别的错误（比如会话失效）不改，交给同步
  Future<bool> _checkOnline() async {
    if (!_vault || !mounted) return false;
    final call = ref.read(instanceApiProvider);
    try {
      await call((api) => api.sync.getSyncHead());
    } on ApiException catch (error) {
      if (error.kind == ApiFailureKind.network) _setOfflineLocked(true);
      return false;
    } catch (_) {
      return false;
    }
    _setOfflineLocked(false);
    return true;
  }

  /// 这次新建、服务端还没收到过的私密笔记（还没有输入的也算）：断网时离开就没了
  bool get _vaultUnsentHere => _vault && (_unborn || (_createdHere && _currentRow()?.server == null));

  void _onRow(NoteRow? previous, NoteRow? next) {
    _lastRow = next;
    // 本地库里有了这一行（准备的新笔记写进去了）：之后都按库里的
    if (next != null) _fresh = null;
    if (previous != null && next == null && _editing && _saver.dirty) {
      // 这篇在别处被彻底删除了，编辑器里还有没存的：另存为新笔记，打开它
      unawaited(() async {
        try {
          final id = await _saveCopy(previous, suffix: false);
          Toast.post(_l10n!.editorGone);
          _saver.dispose();
          if (id != null && mounted) context.pushReplacement(spacePath(_space, '/notes/$id?edit=1'));
        } catch (_) {}
      }());
      return;
    }
    // 在别处删掉了：先退出全屏阅读
    if (previous != null && (next == null || next.deletedAt != null)) unawaited(_setReading(false));
    if (next != null && next.deletedAt != null && _editing) {
      // 在别处进了回收站：存好，改成只读
      unawaited(_flushAll(push: true).then((_) => _setEditing(false)));
    }
    if (next != null && _editing && !_titleDirty && next.title != _title.text) _title.text = next.title;
    _schedule();
  }

  // ---------------------------------------------------------------- 阅读和编辑

  ReadOnlyReason? _readOnly(NoteRow row, NoteContentRow? content) {
    if (row.deletedAt != null) return ReadOnlyReason.trashed;
    if (content?.format == vaultUndecryptableFormat) return ReadOnlyReason.undecryptable;
    final format = content?.format ?? row.format;
    if (format != 'rich' && format != 'markdown') return ReadOnlyReason.unknownFormat;
    if (content != null && format == 'rich') {
      final bundled = ref.read(editorManifestProvider)?.schemaVersion ?? 0;
      if (content.schemaVersion > bundled) return ReadOnlyReason.newer;
      try {
        if (jsonDecode(content.doc ?? '') is! Map) return ReadOnlyReason.invalid;
      } catch (_) {
        return ReadOnlyReason.invalid;
      }
    }
    return switch (_contentError) {
      'newer' => ReadOnlyReason.newer,
      'invalid' => ReadOnlyReason.invalid,
      _ => null,
    };
  }

  bool _canEdit(NoteRow row, NoteContentRow? content) =>
      _runtime != null && content != null && content.baseVersion != -1 && _readOnly(row, content) == null;

  Future<void> _setEditing(bool editing) async {
    if (!mounted || editing == _editing) return;
    if (!editing) {
      await _flushAll(push: true);
      await _awaitOwnSave();
      _titleFocus.unfocus();
    } else {
      final row = _currentRow();
      if (row != null) _title.text = row.title;
      // 私密笔记：进编辑时探测一次服务器，连不上就只读（D46）。App 不监听网络状态，这样断网后第一次进编辑就知道
      if (_vault) unawaited(_checkOnline());
    }
    if (!mounted) return;
    setState(() => _editing = editing);
    _schedule();
  }

  /// 刚存进本地库的内容要等库的监听推过来；切回阅读之前等一下，免得先闪一下旧的
  Future<void> _awaitOwnSave() async {
    final saved = _saver.lastSaved;
    if (saved == null) return;
    for (var i = 0; i < 20; i++) {
      final content = ref.read(noteContentProvider(_space, _id)).value;
      if (content != null && _sameText((format: content.format, doc: content.doc, markdown: content.markdown), saved)) {
        return;
      }
      await Future<void>.delayed(const Duration(milliseconds: 25));
    }
  }

  // ---------------------------------------------------------------- 目录、全屏阅读（D49）

  Future<void> _openOutline() async {
    final id = await showOutlineSheet(context, items: _outline, activeId: _activeHeading);
    if (id == null || !mounted || !_holding) return;
    unawaited(_runtime?.request('scrollToHeading', {'id': id}).catchError((Object _) => null));
  }

  /// 在编辑器上面盖一层只读的排版；编辑时点过「全部加载」外部媒体的，这里直接加载
  Future<void> _coverEditor(EditorRuntime runtime) async {
    await runtime.request('openReading');
    if (_mediaLoaded) await runtime.request('loadExternalMedia');
  }

  /// 进、出全屏阅读。从编辑里进去时编辑器留在下面不动，退出后光标、位置、撤销记录都在（和网页一样）
  Future<void> _setReading(bool reading) async {
    if (!mounted || reading == _reading) return;
    final runtime = _holding ? _runtime : null;
    try {
      if (!_shownEditing) {
        unawaited(runtime?.request('setFullscreen', {'on': reading}).catchError((Object _) => null));
      } else if (reading) {
        _titleFocus.unfocus();
        await _blurEditor();
        // 先盖好再换界面：不闪一下编辑器
        if (runtime != null) await _coverEditor(runtime);
      } else {
        await runtime?.request('closeReading');
      }
    } catch (_) {
      // 编辑页重新加载之类：下次 _reconcile 会按 _reading 重新摆
    }
    if (!mounted) return;
    setState(() => _reading = reading);
    unawaited(setImmersive(reading));
  }

  // ---------------------------------------------------------------- 标题

  void _onTitleChanged(String value) {
    _titleDirty = true;
    _titleEdited = true;
    // 准备着的新笔记第一次有输入：马上写进本地库（标题就是这一次输入的）
    if (_unborn) unawaited(_materialize().catchError((Object _) {}));
    _titleTimer?.cancel();
    _titleTimer = Timer(const Duration(milliseconds: 800), () => unawaited(_flushTitle()));
    setState(() {});
  }

  Future<void> _flushTitle() async {
    _titleTimer?.cancel();
    if (!_titleDirty) return;
    _titleDirty = false;
    try {
      await _whenCreated();
    } catch (_) {
      _titleDirty = true;
      return;
    }
    final row = _currentRow();
    final title = _title.text;
    if (row == null || row.title == title) return;
    await (await _actions.writer()).updateNote(_id, title: title);
    if (mounted) setState(() {});
  }

  Future<void> _flushAll({bool push = false}) async {
    try {
      await _flushTitle();
      if (_shownEditing) await _saver.flush(pushNow: push);
    } catch (_) {}
  }

  /// 私密笔记本要上锁了（钥匙还在）：改动加密写进本地库，清空编辑器。之后不再保存（钥匙没了，也存不上）
  Future<void> _settleForLock() async {
    await _flushAll();
    _saver.dispose();
    // 上锁时只管存上，空的也不删（和 Web 一样）；还没有输入的新笔记丢掉
    _freshNotes.remove(_id);
    final runtime = _runtime;
    if (runtime != null && runtime.holder.value == this) {
      try {
        await runtime.request('clear', const {}, const Duration(seconds: 2));
      } catch (_) {}
    }
    _shownText = null;
    _left = true;
    _unregisterFlush?.call();
    _detach();
  }

  /// 编辑器里能不能插入附件：实例启用了附件（私密笔记本里也一样，选的文件先加密）
  bool _attachmentsEnabled(SyncStateRow? syncState) => syncState?.attachmentsEnabled != false;

  /// 离开这一页：存好、推上去，清掉 WebView 里的正文；被拒绝的改动没修改就算放弃。
  /// 新建（D46）：还没有输入的丢掉；这次打开期间写进本地库、离开时标题和正文又都空了的，彻底删掉（先判断再推：
  /// 还没推上去的只从本地删，服务端那边什么都没有）
  Future<void> _leave() async {
    if (_left) return;
    _left = true;
    _unregisterFlush?.call();
    final runtime = _runtime;
    _freshNotes.remove(_id);
    await _flushAll();
    // 第一次输入时开始的写入还没完：等它，再看是不是空的
    await _materializing?.catchError((Object _) {});
    if (_createdHere && !_saver.dirty && !_titleDirty && _leftBlank()) {
      try {
        await (await _actions.writer()).purgeNote(_id);
      } catch (_) {
        // 删不掉就留着：一篇空笔记留在列表里，用户自己能删
      }
    } else if (_offlineLocked && _createdHere && _vaultUnsentHere) {
      // 私密笔记本不留断网时没上传的新笔记（D46，和 Web 一样）：丢掉，说明写的没留下
      try {
        await (await _actions.writer()).purgeNote(_id);
        final l10n = _l10n;
        if (l10n != null) Toast.post(l10n.vaultNoteLost);
      } catch (_) {}
    } else {
      try {
        await _saver.flush(pushNow: true);
      } catch (_) {}
    }
    _saver.dispose();
    if (runtime != null && runtime.holder.value == this) {
      try {
        await runtime.request('clear', const {}, const Duration(seconds: 2));
      } catch (_) {}
    }
    _detach();
    if (_rejectedAtOpen == true && _saver.saves == 0 && !_titleEdited) {
      try {
        final fresh = await _actions.isNeverSaved(_id, folder: false);
        await _actions.discardRejected(_id);
        final l10n = _l10n;
        if (l10n != null) Toast.post(fresh ? l10n.noteDiscardedNew : l10n.noteDiscardedEdit);
      } catch (_) {}
    }
  }

  // ---------------------------------------------------------------- 菜单

  /// 收起键盘：编辑器失去焦点，键盘收起来的动画走一会儿（弹出的面板不被键盘挡住）
  Future<void> _blurEditor() async {
    _titleFocus.unfocus();
    if (!_shownEditing) return;
    try {
      await _runtime?.request('blur', const {}, const Duration(seconds: 2));
    } catch (_) {}
    if (mounted && MediaQuery.viewInsetsOf(context).bottom > 0) {
      await Future<void>.delayed(const Duration(milliseconds: 250));
    }
  }

  Future<void> _openMenu(NoteRow row, NoteContentRow? content) async {
    await _blurEditor();
    if (!mounted) return;
    final l10n = AppLocalizations.of(context);
    final item = NoteItem(
      id: row.id,
      folderId: row.folderId,
      title: row.title,
      excerpt: row.excerpt,
      format: row.format,
      pinned: row.pinned,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      deletedAt: row.deletedAt,
    );
    final actions = noteActions(context, ref, item).map((action) {
      if (action.key == const Key('note-action-zone')) {
        // 移到另一边（M11 阶段 8）：先把编辑器里的改动存进本地库（移之前会同步一次，推上去），移过去了就回到列表
        return SheetAction(action.label, action.icon, () async {
          await _flushAll();
          if (!mounted) return;
          final moved = await zoneMoveFlow(context, ref, folder: false, id: _id, name: noteTitle(l10n, row.title));
          if (moved && mounted) context.pop();
        }, key: action.key);
      }
      if (action.key != const Key('note-action-delete')) return action;
      // 删除之后回到列表
      return SheetAction(
        action.label,
        action.icon,
        () async {
          await _flushAll();
          if (!await runLibraryAction(l10n, () => _actions.deleteNote(_id))) return;
          Toast.post(l10n.noteDeleted);
          if (mounted) context.pop();
        },
        destructive: true,
        key: action.key,
      );
    }).toList();
    final format = content?.format ?? row.format;
    final canConvert = content != null && _readOnly(row, content) == null && (format == 'rich' || _runtime != null);
    if (canConvert) {
      // 删除放在最后
      final at = actions.indexWhere((action) => action.destructive);
      actions.insert(
        at < 0 ? actions.length : at,
        SheetAction(
          format == 'rich' ? l10n.convertToMarkdown : l10n.convertToRich,
          LucideIcons.replace,
          () => _convert(row),
          key: const Key('note-action-convert'),
        ),
      );
    }
    showActionSheet(context, title: noteTitle(l10n, row.title), actions: actions);
  }

  /// 分享：先收起键盘、存好并推上去（分享页看到的是服务器上的内容），再打开分享面板
  Future<void> _openShare() async {
    await _blurEditor();
    await _flushAll(push: true);
    unawaited(_sync.syncNow());
    if (mounted) await showShareSheet(context, noteId: _id);
  }

  /// 转换笔记类型（和 Web 一样）：可以原地转换，也可以转换为副本
  Future<void> _convert(NoteRow row) async {
    final l10n = AppLocalizations.of(context);
    final toRich = (ref.read(noteContentProvider(_space, _id)).value?.format ?? row.format) == 'markdown';
    final choice = await showCupertinoDialog<String>(
      context: context,
      builder: (context) => AppDialog(
        key: const Key('convert-dialog'),
        title: Text(l10n.convertTitle),
        content: Text(toRich ? l10n.convertToRichLoss : l10n.convertToMarkdownLoss),
        actions: [
          AppDialogAction(
            key: const Key('convert-in-place'),
            isDefaultAction: true,
            onPressed: () => Navigator.pop(context, 'inPlace'),
            child: Text(l10n.convertInPlace),
          ),
          AppDialogAction(
            key: const Key('convert-copy'),
            onPressed: () => Navigator.pop(context, 'copy'),
            child: Text(l10n.convertAsCopy),
          ),
          AppDialogAction(onPressed: () => Navigator.pop(context), child: Text(l10n.cancel)),
        ],
      ),
    );
    if (choice == null || !mounted) return;
    await _flushAll();
    await _awaitOwnSave();
    final content = ref.read(noteContentProvider(_space, _id)).value;
    if (content == null) return;
    final library = await _actions.writer();
    final ids = content.attachmentIds == null
        ? null
        : [for (final id in jsonDecode(content.attachmentIds!) as List) id as String];
    final NoteBody body;
    if (toRich) {
      final Map<String, Object?> result;
      try {
        result = ((await _runtime!.request('toRich', {'markdown': content.markdown})) as Map).cast<String, Object?>();
      } catch (_) {
        Toast.post(l10n.convertFailed);
        return;
      }
      if (result['exceeded'] == true) {
        Toast.post(l10n.convertTooLarge);
        return;
      }
      body = NoteBody(
        format: 'rich',
        doc: result['doc'] as String,
        markdown: result['markdown'] as String? ?? '',
        excerpt: result['excerpt'] as String? ?? '',
        schemaVersion: result['schemaVersion'] as int? ?? 1,
        attachmentIds: ids,
      );
    } else {
      body = NoteBody(
        format: 'markdown',
        markdown: content.markdown,
        excerpt: row.excerpt,
        schemaVersion: 0,
        attachmentIds: ids,
      );
    }
    if (choice == 'copy') {
      final id = await library.createNote(folderId: row.folderId, title: row.title, body: body);
      Toast.post(l10n.convertCopied);
      if (mounted) context.pushReplacement(spacePath(_space, '/notes/$id'));
      return;
    }
    await library.saveContent(_id, body);
    // 换了类型，编辑器要换一种：下次按库里的重新载入
    _shownText = null;
    _saver.lastSaved = null;
    Toast.post(l10n.convertConverted);
    _schedule();
  }

  // ---------------------------------------------------------------- 界面

  ({String label, Color color})? _saveState(List<PendingRow> pending, SyncView view, SyncStateRow? syncState) {
    final l10n = AppLocalizations.of(context);
    final now = clock.now().millisecondsSinceEpoch;
    if (_saver.dirty || _titleDirty) return (label: l10n.saveDirty, color: CupertinoColors.systemBlue);
    if (pending.any((row) => row.rejectedCode != null)) {
      return (label: l10n.saveRejected, color: CupertinoColors.systemRed);
    }
    if (pending.isNotEmpty) {
      // 和 Web 的说法一样：写保护、额度用完分开说。今天的请求额度用完（什么请求都不发）也算额度用完；
      // 被限流只停一小会儿，还算「正在保存」
      const orange = CupertinoColors.systemOrange;
      if ((syncState?.pausedUntil ?? 0) > now) return (label: l10n.saveQuotaExhausted, color: orange);
      if ((syncState?.pushPausedUntil ?? 0) > now) {
        switch (syncState?.pushPauseReason) {
          case 'write_protected':
            return (label: l10n.saveWriteProtected, color: orange);
          case 'quota_exhausted':
            return (label: l10n.saveQuotaExhausted, color: orange);
        }
      }
      if (view.status == SyncStatus.offline) return (label: l10n.saveOffline, color: orange);
      return (label: l10n.saveSaving, color: CupertinoColors.systemGrey);
    }
    return (label: l10n.saveClean, color: CupertinoColors.systemGrey);
  }

  /// 「正在上传 2 个文件（42%）」；断网、还没开始传时说等着联网
  String _uploadingText(
    AppLocalizations l10n,
    List<UploadRow> uploads,
    Map<String, UploadProgress> progress,
    SyncView sync,
  ) {
    final total = uploads.fold<int>(0, (sum, row) => sum + row.size);
    final sent = uploads.fold<int>(0, (sum, row) => sum + (progress[row.id]?.sent ?? 0));
    if (sent == 0 && sync.status == SyncStatus.offline) return l10n.uploadingWaiting(uploads.length);
    final percent = total == 0 ? 0 : (sent * 100 ~/ total).clamp(0, 99);
    return l10n.uploadingFiles(uploads.length, percent);
  }

  String _reason(AppLocalizations l10n, String? code) => switch (code) {
    'too_large' => l10n.noticeRejectedTooLarge,
    'invalid_request' => l10n.noticeRejectedInvalid,
    _ => l10n.noticeRejectedOther,
  };

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final note = ref.watch(noteRowProvider(_space, _id));
    // 准备着、还没写进本地库的新笔记（D46）：用准备好的元数据和空正文
    final content = ref.watch(noteContentProvider(_space, _id)).value ?? _fresh?.content;
    final engine = ref.watch(editorEngineProvider);
    final pending = ref.watch(notePendingProvider(_id)).value ?? const <PendingRow>[];
    final syncView = ref.watch(syncControllerProvider);
    final syncState = ref.watch(syncStateRowProvider).value;
    final prefs = ref.watch(libraryPreferencesProvider);
    final manifest = ref.watch(editorManifestProvider);
    final markdownView = ref.watch(markdownViewsProvider)[_id] ?? 'source';
    ref.listen(libraryPreferencesProvider.select((p) => p.externalMediaFor(vault: _vault)), (_, policy) {
      // 编辑器换了策略就忘掉点过的「全部加载」，这里跟着：不然进全屏阅读时会直连没同意加载的图片
      _mediaLoaded = false;
      // 不占着时 WebView 里是别的笔记（可能是另一区的）
      if (_holding) unawaited(_runtime?.configure(externalMedia: policy).catchError((Object _) {}));
    });
    // 编辑区底部留白（D46）：在设置里改了（或者同步时读到别的设备改了）马上跟上
    ref.listen(libraryPreferencesProvider.select((p) => p.editorEndSpace), (_, percent) {
      if (_holding) unawaited(_runtime?.configure(endSpace: percent).catchError((Object _) {}));
    });
    final attachmentsEnabled = _attachmentsEnabled(syncState);
    ref.listen(syncStateRowProvider.select((s) => _attachmentsEnabled(s.value)), (_, enabled) {
      if (_holding) unawaited(_runtime?.configure(attachments: enabled).catchError((Object _) {}));
    });
    final uploads = ref.watch(noteUploadsProvider(_id)).value ?? const <UploadRow>[];
    final uploadProgress = ref.watch(uploadControllerProvider);
    final row = note.value ?? _fresh?.row(title: _materializedTitle);
    final unborn = _unborn;
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);

    if (row == null) {
      return CupertinoPageScaffold(
        navigationBar: const CupertinoNavigationBar(),
        child: SafeArea(
          child: note.isLoading
              ? const Center(child: CupertinoActivityIndicator())
              : EmptyState(icon: LucideIcons.fileX, text: l10n.notePageMissing, textKey: const Key('note-missing')),
        ),
      );
    }

    final readOnly = _readOnly(row, content);
    final canEdit = _canEdit(row, content);
    final editing = _editing && canEdit && !_reading;
    final format = content?.format ?? row.format;
    final rejected = pending.where((p) => p.rejectedCode != null).firstOrNull;
    final fresh = row.server == null;
    // 私密笔记不能分享（服务端看不到内容）；还没有输入的新笔记、服务端还没收到的（断网时新建的）也不能，
    // 分享要等上传之后（D46，和网页一样）
    final canShare = !_vault && !unborn && !fresh && syncState?.sharesEnabled != false && row.deletedAt == null;
    final webView =
        engine is EditorReady &&
        readOnly != ReadOnlyReason.unknownFormat &&
        readOnly != ReadOnlyReason.invalid &&
        readOnly != ReadOnlyReason.undecryptable;
    final unavailable = engine is EditorUnavailable ? engine : null;

    // 普通区里服务端还没收到过的（断网时新建的，D46）：存不上去时说明先存在手机上
    final hold = !_vault && pending.any((p) => p.type == MutationKind.noteCreate) && rejected == null
        ? ref.watch(uploadHoldProvider)
        : null;
    final mediaNotice = _mediaPending > 0 && webView
        ? NoticeBar(
            key: const Key('external-media-notice'),
            prefs.externalMediaFor(vault: _vault) == 'never'
                ? l10n.editorExternalMediaBlocked(_mediaPending)
                : l10n.editorExternalMedia(_mediaPending),
            icon: LucideIcons.image,
            color: CupertinoColors.systemBlue,
            action: prefs.externalMediaFor(vault: _vault) == 'never'
                ? null
                : CupertinoButton(
                    key: const Key('external-media-load'),
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    minimumSize: const Size(44, 32),
                    onPressed: () {
                      _mediaLoaded = true;
                      unawaited(_runtime?.request('loadExternalMedia').catchError((Object _) => null));
                    },
                    child: Text(l10n.editorLoadExternalMedia),
                  ),
          )
        : null;
    final notices = <Widget>[
      if (_vault && editing && _offlineLocked)
        NoticeBar(
          key: const Key('note-vault-offline'),
          _vaultUnsentHere ? l10n.vaultNoteUnsent : l10n.vaultNoteOffline,
          icon: LucideIcons.cloudOff,
          color: CupertinoColors.systemOrange,
        ),
      if (hold != null)
        NoticeBar(
          key: const Key('note-unsent'),
          hold == UploadHold.offline ? l10n.noteUnsentOffline : l10n.noteUnsentPaused,
          icon: LucideIcons.cloudOff,
          color: CupertinoColors.systemOrange,
        ),
      if (rejected != null)
        NoticeBar(
          key: const Key('note-rejected'),
          fresh
              ? l10n.noteRejectedNew(_reason(l10n, rejected.rejectedCode))
              : l10n.noteRejectedEdit(_reason(l10n, rejected.rejectedCode)),
          icon: LucideIcons.circleAlert,
          color: CupertinoColors.systemRed,
          action: CupertinoButton(
            key: const Key('note-discard'),
            padding: const EdgeInsets.symmetric(horizontal: 8),
            minimumSize: const Size(44, 32),
            onPressed: () async {
              final done = await discardRejectedFlow(
                context,
                ref,
                id: _id,
                folder: false,
                title: noteTitle(l10n, row.title),
              );
              if (!done || !mounted) return;
              _rejectedAtOpen = false;
              _saver.lastSaved = null;
              if (fresh) {
                this.context.pop();
              } else {
                await _setEditing(false);
                _shownText = null;
                unawaited(_sync.syncNow());
              }
            },
            child: Text(fresh ? l10n.noticeDiscardNew : l10n.noticeDiscardEdit),
          ),
        ),
      if (readOnly != null)
        NoticeBar(key: const Key('note-read-only'), switch (readOnly) {
          ReadOnlyReason.trashed => l10n.editorReadOnlyTrashed,
          ReadOnlyReason.newer => l10n.editorReadOnlyNewer,
          ReadOnlyReason.invalid => l10n.editorReadOnlyInvalid,
          ReadOnlyReason.unknownFormat => l10n.editorReadOnlyUnknownFormat,
          ReadOnlyReason.undecryptable => l10n.vaultContentUndecryptable,
        }, color: readOnly == ReadOnlyReason.undecryptable ? CupertinoColors.systemRed : CupertinoColors.systemBlue),
      if (unavailable != null)
        NoticeBar(
          key: const Key('note-webview-unavailable'),
          l10n.editorWebViewOutdated('$editorMinChromium', unavailable.info?.versionName ?? l10n.editorWebViewMissing),
        ),
      if (content == null && !_fetching && _fetchStarted)
        NoticeBar(key: const Key('note-not-downloaded'), l10n.notePageNotDownloaded),
      if (uploads.isNotEmpty)
        NoticeBar(
          key: const Key('note-uploading'),
          _uploadingText(l10n, uploads, uploadProgress, syncView),
          icon: LucideIcons.upload,
          color: CupertinoColors.systemBlue,
        ),
      ?mediaNotice,
    ];

    // 刚新建、还没写过的那一篇不显示保存状态：它还没有存，也不需要存（和 Web 一样）
    final saveState = editing && !unborn ? _saveState(pending, syncView, syncState) : null;
    // 私密笔记断网时只读（D46）：标题框不能改，格式按钮收起
    final offlineLocked = _vault && editing && _offlineLocked;
    final header = editing
        ? Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
            child: CupertinoTextField.borderless(
              key: const Key('note-title'),
              controller: _title,
              focusNode: _titleFocus,
              placeholder: l10n.editorTitlePlaceholder,
              readOnly: offlineLocked,
              style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w600),
              padding: const EdgeInsets.symmetric(vertical: 6),
              textInputAction: TextInputAction.next,
              maxLines: 1,
              // 私密笔记的标题不让输入法记下来学习
              enableIMEPersonalizedLearning: !_vault,
              onChanged: _onTitleChanged,
              onSubmitted: (_) => unawaited(_runtime?.request('focus').catchError((Object _) => null)),
            ),
          )
        : Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 6),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  noteTitle(l10n, row.title),
                  key: const Key('note-title'),
                  style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w600, height: 1.25),
                ),
                const SizedBox(height: 4),
                Wrap(
                  spacing: 8,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    if (row.pinned)
                      Icon(LucideIcons.pin, size: 14, color: secondary, semanticLabel: l10n.libraryPinnedLabel),
                    Text(
                      l10n.notePageEdited(ref.watch(timeFormatProvider).full(row.updatedAt)),
                      style: TextStyle(fontSize: 13, color: secondary),
                    ),
                    if (format == 'markdown') Tag(l10n.libraryMarkdownTag, color: CupertinoColors.systemGrey),
                    if (_vault)
                      Tag(l10n.vaultName, key: const Key('vault-note-badge'), color: CupertinoColors.systemOrange),
                  ],
                ),
              ],
            ),
          );

    Widget body;
    if (webView) {
      final runtime = engine.runtime;
      body = ValueListenableBuilder<Object?>(
        valueListenable: runtime.holder,
        builder: (context, holder, _) => holder == this
            ? KeyedSubtree(key: const Key('note-webview'), child: runtime.buildView())
            : const SizedBox.expand(),
      );
      if (content == null) {
        body = Stack(
          children: [
            body,
            const Center(child: CupertinoActivityIndicator()),
          ],
        );
      }
    } else if (engine is EditorWarming && readOnly != ReadOnlyReason.unknownFormat) {
      body = const Center(child: CupertinoActivityIndicator());
    } else {
      // 没有 WebView（或者正文不能交给编辑器）：纯文本
      body = ListView(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
        children: [
          if (content == null || readOnly == ReadOnlyReason.undecryptable)
            Text(l10n.notePageNoContent, style: TextStyle(color: secondary))
          else
            Text(content.markdown, key: const Key('note-body'), style: const TextStyle(fontSize: 17, height: 1.55)),
        ],
      );
    }

    return PopScope(
      // 返回先退出全屏阅读，再返回才离开笔记
      canPop: !_reading,
      onPopInvokedWithResult: (didPop, _) {
        unawaited(didPop ? _leave() : _setReading(false));
      },
      child: CupertinoPageScaffold(
        // 和编辑页的底色一样（packages/editor/webview/src/page.css），标题和正文之间看不出接缝
        backgroundColor: webView
            ? (CupertinoTheme.brightnessOf(context) == Brightness.dark
                  ? const Color(0xFF0D1117)
                  : const Color(0xFFFFFFFF))
            : null,
        navigationBar: _reading
            ? _readingBar(l10n, noteTitle(l10n, _editing ? _title.text : row.title))
            : CupertinoNavigationBar(
                middle: saveState == null
                    ? null
                    : GestureDetector(
                        key: const Key('save-state'),
                        onTap: () async {
                          await _flushAll(push: true);
                          unawaited(_sync.syncNow());
                        },
                        child: Tag(saveState.label, color: saveState.color),
                      ),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    // 编辑时这两个在工具栏右端
                    if (webView && !editing) ...[
                      CupertinoButton(
                        key: const Key('note-outline'),
                        padding: EdgeInsets.zero,
                        minimumSize: const Size(44, 44),
                        onPressed: content == null ? null : _openOutline,
                        child: Icon(LucideIcons.tableOfContents, semanticLabel: l10n.outlineTitle),
                      ),
                      CupertinoButton(
                        key: const Key('note-reading'),
                        padding: EdgeInsets.zero,
                        minimumSize: const Size(44, 44),
                        onPressed: content == null ? null : () => _setReading(true),
                        child: Icon(LucideIcons.maximize, semanticLabel: l10n.readingOpen),
                      ),
                    ],
                    if (canShare)
                      CupertinoButton(
                        key: const Key('note-share'),
                        padding: EdgeInsets.zero,
                        minimumSize: const Size(44, 44),
                        onPressed: _openShare,
                        child: Icon(LucideIcons.share2, semanticLabel: l10n.shareAction),
                      ),
                    // 还没有输入的新笔记没有可操作的（置顶、移动、转换、删除都要先有这篇）
                    if (!unborn)
                      CupertinoButton(
                        key: const Key('note-more'),
                        padding: EdgeInsets.zero,
                        minimumSize: const Size(44, 44),
                        onPressed: () => _openMenu(row, content),
                        child: Icon(LucideIcons.ellipsis, semanticLabel: l10n.libraryMore),
                      ),
                    if (editing)
                      CupertinoButton(
                        key: const Key('note-done'),
                        padding: const EdgeInsets.only(left: 8),
                        minimumSize: const Size(44, 44),
                        onPressed: () => _setEditing(false),
                        child: Text(l10n.editorDone, style: const TextStyle(fontWeight: FontWeight.w600)),
                      )
                    else if (readOnly == null && row.deletedAt == null)
                      CupertinoButton(
                        key: const Key('note-edit'),
                        padding: const EdgeInsets.only(left: 8),
                        minimumSize: const Size(44, 44),
                        onPressed: canEdit ? () => _setEditing(true) : null,
                        child: Text(l10n.editorEdit),
                      ),
                  ],
                ),
              ),
        child: SafeArea(
          bottom: false,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (_reading) ?mediaNotice else ...[header, ...notices],
              if (editing && format == 'markdown')
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 6),
                  child: SizedBox(
                    width: double.infinity,
                    child: CupertinoSlidingSegmentedControl<String>(
                      key: const Key('view-switch'),
                      groupValue: markdownView,
                      children: {
                        'source': Text(l10n.editorViewSource, key: const Key('view-source')),
                        'preview': Text(l10n.editorViewPreview, key: const Key('view-preview')),
                      },
                      onValueChanged: (value) {
                        if (value == null) return;
                        unawaited(ref.read(markdownViewsProvider.notifier).remember(_id, value));
                        _schedule();
                      },
                    ),
                  ),
                ),
              // 带 key：上下的说明条、工具栏增减时 WebView 不重建
              Expanded(key: const ValueKey('note-body-area'), child: body),
              if (editing && webView)
                EditorToolbar(
                  format: format,
                  selection: _selection,
                  formatting: !offlineLocked && !(format == 'markdown' && markdownView == 'preview'),
                  onOutline: _openOutline,
                  onReading: () => _setReading(true),
                  colors: manifest?.colors ?? EditorColors.empty,
                  onBlur: _blurEditor,
                  attachments: attachmentsEnabled,
                  onUpload: (source) => unawaited(_upload(source)),
                  onExec: (command, [args]) => unawaited(
                    _runtime?.request('exec', {'command': command, 'args': ?args}).catchError((Object _) => false),
                  ),
                )
              else
                // 避开手势条；键盘弹出时（比如 Markdown 预览时改标题）是 0，同工具栏
                SizedBox(height: MediaQuery.paddingOf(context).bottom),
            ],
          ),
        ),
      ),
    );
  }

  /// 全屏阅读顶上的一条：退出、标题、目录
  CupertinoNavigationBar _readingBar(AppLocalizations l10n, String title) => CupertinoNavigationBar(
    automaticallyImplyLeading: false,
    leading: CupertinoButton(
      key: const Key('reading-close'),
      padding: EdgeInsets.zero,
      minimumSize: const Size(44, 44),
      onPressed: () => _setReading(false),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [const Icon(LucideIcons.x, size: 22), const SizedBox(width: 4), Text(l10n.readingClose)],
      ),
    ),
    middle: Text(title, key: const Key('reading-title'), maxLines: 1, overflow: TextOverflow.ellipsis),
    trailing: CupertinoButton(
      key: const Key('note-outline'),
      padding: EdgeInsets.zero,
      minimumSize: const Size(44, 44),
      onPressed: _openOutline,
      child: Icon(LucideIcons.tableOfContents, semanticLabel: l10n.outlineTitle),
    ),
  );
}
