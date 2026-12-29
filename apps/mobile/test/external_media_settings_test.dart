// 设置 · 偏好里的「外部图片和媒体」（features/settings/external_media_section.dart，D50）：选项的顺序和文案、说明随选项变、
// 实例不能代取时没有「安全加载」、私密笔记本单独一项（没有「安全加载」）；改的是服务器上的偏好，连不上时提示。
// 还有笔记页怎么用：加载策略交给编辑器，从一区的笔记换到另一区的先清掉上一篇。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/data/instances/instance_store.dart';
import 'package:securenote/domain/library/library_actions.dart';
import 'package:securenote/domain/library/space.dart';

import 'support/app_harness.dart';
import 'support/fake_editor.dart';
import 'support/fake_instance.dart';
import 'support/library_helpers.dart';

const hint = '加载外部图片会让那个网站知道此刻有人在看这张图，并得到你的 IP。';
const proxyHint = '图片由实例代取：图床看不到你的 IP，但会看到实例的域名。视频和音频点击后直连。';

void main() {
  Future<Harness> pump(
    WidgetTester tester, {
    bool capable = true,
    FakeEditorRuntime? editor,
    LibraryPreferences preferences = const LibraryPreferences(),
  }) => pumpLoggedIn(
    tester,
    editor: editor,
    preferences: preferences,
    prepare: (h) =>
        h.server.routes['GET $origin/api/v1/meta'] = (_, _) =>
            json(200, metaJson(capabilities: ['vault', if (capable) 'external_image_proxy'], title: 'My notes')),
  );

  /// 选项面板里自上而下的选项
  List<String> choices(WidgetTester tester) {
    final found = [
      'click',
      'proxy',
      'always',
      'never',
    ].where((value) => find.byKey(Key('external-media-$value')).evaluate().isNotEmpty).toList();
    double top(String value) => tester.getTopLeft(find.byKey(Key('external-media-$value'))).dy;
    return found..sort((a, b) => top(a).compareTo(top(b)));
  }

  Finder within(String key, String text) => find.descendant(of: find.byKey(Key(key)), matching: find.text(text));

  testWidgets('普通笔记：四种选项，选「安全加载」后说明跟着变；改的是服务器上的偏好，编辑器跟着；连不上时提示，不改', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pump(tester, editor: editor);
    await openSettings(tester, 'preferences');
    await scrollAndTap(tester, 'settings-external-media');
    expect(find.text('普通笔记里的外部图片和媒体'), findsOne);
    expect(choices(tester), ['click', 'proxy', 'always', 'never']);
    for (final (value, label) in [('click', '点击后加载'), ('proxy', '安全加载'), ('always', '始终加载'), ('never', '不加载')]) {
      expect(within('external-media-$value', label), findsOne);
    }
    await tapKey(tester, 'external-media-proxy');
    expect(h.server.last('PATCH', '/api/v1/preferences').body, {'external_media_normal': 'proxy'});
    expect(h.registry.saved.current?.preferences.externalMedia, 'proxy');
    expect(within('settings-external-media', '安全加载'), findsOne);
    expect(find.text(proxyHint), findsOne);
    expect(find.text(hint), findsNothing);

    // 连不上：提示，不变
    final patch = h.server.routes.remove('PATCH $origin/api/v1/preferences')!;
    await scrollAndTap(tester, 'settings-external-media');
    await tapKey(tester, 'external-media-never');
    expect(find.text('连接服务器失败，保存失败。'), findsOne);
    expect(h.registry.saved.current?.preferences.externalMedia, 'proxy');
    await tester.pumpAndSettle(const Duration(seconds: 3));
    h.server.routes['PATCH $origin/api/v1/preferences'] = patch;

    // 换回别的：说明也换回来
    await scrollAndTap(tester, 'settings-external-media');
    await tapKey(tester, 'external-media-always');
    expect(find.text(hint), findsOne);
    expect(find.text(proxyHint), findsNothing);
    await scrollAndTap(tester, 'settings-external-media');
    await tapKey(tester, 'external-media-proxy');

    await tapKey(tester, 'tab-notes');
    await openWelcome(tester);
    expect(editor.externalMedia, 'proxy');
  });

  testWidgets('私密笔记本：单独一项，没有「安全加载」，改的是它自己的偏好', (tester) async {
    final h = await pump(tester);
    await openSettings(tester, 'preferences');
    await tester.scrollUntilVisible(
      find.byKey(const Key('settings-external-media-vault')),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(within('settings-external-media-vault', '私密笔记本'), findsOne);
    expect(within('settings-external-media-vault', '不加载'), findsOne);
    expect(find.text('与普通笔记分开设置。'), findsOne);
    await scrollAndTap(tester, 'settings-external-media-vault');
    expect(find.text('私密笔记本里的外部图片和媒体'), findsOne);
    expect(choices(tester), ['click', 'always', 'never']);
    await tapKey(tester, 'external-media-click');
    expect(h.server.last('PATCH', '/api/v1/preferences').body, {'external_media_vault': 'click'});
    expect(h.registry.saved.current?.preferences.externalMediaVault, 'click');
    expect(h.registry.saved.current?.preferences.externalMedia, 'click');
  });

  testWidgets('实例不能代取（旧版本）：没有「安全加载」', (tester) async {
    await pump(tester, capable: false);
    await openSettings(tester, 'preferences');
    await scrollAndTap(tester, 'settings-external-media');
    expect(choices(tester), ['click', 'always', 'never']);
  });

  testWidgets('笔记页「安全加载」：提示条数的是还要点的，「全部加载」交给编辑器', (tester) async {
    final editor = FakeEditorRuntime();
    await pump(tester, editor: editor);
    await openSettings(tester, 'preferences');
    await scrollAndTap(tester, 'settings-external-media');
    await tapKey(tester, 'external-media-proxy');
    await tapKey(tester, 'tab-notes');
    await openWelcome(tester);
    editor.emit('externalMedia', {'total': 3, 'pending': 0});
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('external-media-notice')), findsNothing, reason: '只有图片：都代取了');
    editor.emit('externalMedia', {'total': 3, 'pending': 1});
    await tester.pumpAndSettle();
    expect(find.text('本篇有 1 个外部媒体未加载'), findsOne);
    await tapKey(tester, 'external-media-load');
    expect(editor.types(), contains('loadExternalMedia'));
  });

  testWidgets('点过「全部加载」之后换了加载策略：不算数了，进全屏阅读不再带过去', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pump(tester, editor: editor);
    await openWelcome(tester);
    await tapKey(tester, 'note-edit');
    editor.emit('externalMedia', {'total': 2, 'pending': 2});
    await tester.pumpAndSettle();
    await tapKey(tester, 'external-media-load');
    final updating = h.container.read(libraryActionsProvider(Space.normal)).updateExternalMedia(normal: 'proxy');
    await tester.pumpAndSettle();
    await updating;
    expect(editor.externalMedia, 'proxy');
    await tapKey(tester, 'note-reading');
    expect(editor.covered, isTrue);
    expect(editor.types().where((type) => type == 'loadExternalMedia'), hasLength(1), reason: '只有点的那一次');
  });

  testWidgets('上一篇是私密笔记、还没清掉就打开普通笔记：先清空编辑器再换加载策略，私密笔记里的地址不会拿去代取', (tester) async {
    final editor = FakeEditorRuntime();
    await pump(tester, editor: editor);
    editor.hold(Object(), vault: true);
    await openWelcome(tester);
    expect(editor.mediaPolicies.first, ('click', 'clear'));
    expect(editor.showingVault, isFalse);

    // 同一区的接着用，不多清一次
    await back(tester);
    final clears = editor.types().where((type) => type == 'clear').length;
    await tapKey(tester, 'note-$syncNoteId');
    expect(editor.types().where((type) => type == 'clear'), hasLength(clears));
  });
}
