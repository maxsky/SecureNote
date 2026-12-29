// 分享（阶段 7½，docs/12-sharing.md 第 8 节），在模拟器上对本机起的实例跑：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --port 8791 --out build/screens/share -- \
//     flutter test integration_test/share_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// tool/screens.py 看到 `SNNET offline` / `SNNET online` 就去掉、恢复 adb reverse（断网），看到 `SNBACK` 就按返回键，
// 看到 `SNSHOT` 就截屏。
//
// 走一遍：
// - 「Web」建一篇笔记；App 打开它，点导航栏上的分享，建一个不带密码的分享：拿到的链接在分享页的接口上读得到
//   这篇的内容（匿名，令牌在链接的 # 后面）；
// - 「复制链接」进了系统剪贴板；「发送给…」打开系统的分享面板（截一张图，按返回关掉）；
// - 点空白处关掉，再打开：链接还在（记在这台设备上），表单收起；点「新建一个分享链接」再建一个带密码、
//   限访问次数的：读的时候要密码；
// - 断网时打开分享面板说连不上，联网后重试就好；
// - 设置 · 分享里列出这两条，勾选后批量撤销：两个链接都失效了。
// 结束时移除实例，回到连接页。

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_store/sn_store.dart';

import 'editor_test.dart' show password, pumpUntil, removeInstance, tap;
import 'support/settings_nav.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');

void log(String line) {
  // ignore: avoid_print
  print(line);
}

/// 截一张图：先停下动画，打印标记，等 tool/screens.py 截完
Future<void> shot(WidgetTester tester, String name) async {
  await tester.pumpAndSettle();
  log('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

/// 分享面板里列出的完整链接（这台设备上记着的）：分享的 id 和链接
List<({String id, String url})> links(WidgetTester tester) => [
  for (final element
      in find
          .byWidgetPredicate(
            (widget) =>
                widget is Text &&
                widget.key is ValueKey<String> &&
                (widget.key! as ValueKey<String>).value.startsWith('share-link-'),
          )
          .evaluate())
    (
      id: ((element.widget.key! as ValueKey<String>).value).substring('share-link-'.length),
      url: (element.widget as Text).data!,
    ),
];

/// 分享链接 `<规范地址>/s/<id>#<令牌>` 拆成 id 和令牌
({String id, String token}) parseShareUrl(String url) {
  final uri = Uri.parse(url);
  expect(uri.pathSegments.first, 's');
  return (id: uri.pathSegments[1], token: uri.fragment);
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('建分享、按链接读到内容；复制、发送给…；断网时说明；设置里批量撤销', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');

    // ---- 「Web」：登录，建一篇笔记
    final web = ApiClient(baseUrl: baseUrl);
    final params = await web.call((api) => api.auth.getAuthParams());
    final crypto = await sc.SnCrypto.init();
    final auth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
    web.token = (await web.call(
      (api) => api.auth.login(
        body: LoginRequest(loginAuth: auth, deviceName: 'share_test (web)', client: ClientKind.app),
      ),
    )).token;
    final meta = await web.call((api) => api.instance.getMeta());
    expect(meta.capabilities, contains(Capability.shares));
    final run = DateTime.now().millisecondsSinceEpoch % 100000;
    final title = '分享样例 $run';
    const markdown = '拿到链接的人能看到这段话。';
    final created = await web.pushMutations(SyncScope.normal, [
      {
        'mutation_id': 'share-test-$run',
        'type': 'note.create',
        'id': uuidv7(),
        'title': title,
        'format': 'markdown',
        'markdown': markdown,
        'excerpt': markdown,
        'schema_version': 0,
      },
    ]);
    expect(created.results.single.status, MutationStatus.ok);

    // 访客：不登录，按链接读
    final visitor = ApiClient(baseUrl: baseUrl);
    Future<SharedNote> visit(String url) {
      final link = parseShareUrl(url);
      return visitor.call((api) => api.shares.readShare(id: link.id, xShareToken: link.token));
    }

    // ---- App：连接、登录，打开这篇
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await pumpUntil(tester, () async => find.byKey(const Key('login-password')).evaluate().isNotEmpty, what: 'login');
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tester.tap(find.byKey(const Key('login-submit')));
    await pumpUntil(tester, () async => find.text(title).evaluate().isNotEmpty, what: 'list');
    await tap(tester, find.text(title));
    // 核对 meta 之后才知道能分享（第一次同步时就核对）
    await pumpUntil(
      tester,
      () async => find.byKey(const Key('note-share')).evaluate().isNotEmpty,
      what: 'share button',
    );

    // ---- 不带密码的分享：访客读得到内容；链接记在这台设备上
    await tap(tester, find.byKey(const Key('note-share')));
    await pumpUntil(tester, () async => find.byKey(const Key('share-create')).evaluate().isNotEmpty, what: 'sheet');
    expect(find.byKey(const Key('share-list')), findsNothing);
    await shot(tester, 'share-sheet');
    await tester.ensureVisible(find.byKey(const Key('share-create')));
    await tap(tester, find.byKey(const Key('share-create')));
    await pumpUntil(tester, () async => links(tester).length == 1, what: 'created');
    await tester.pumpAndSettle();
    await shot(tester, 'share-created');
    final (id: openId, url: open) = links(tester).single;
    final read = await visit(open);
    expect(read.passwordRequired, isFalse);
    expect(read.note!.title, title);
    expect(read.note!.markdown, markdown);

    // 复制进了系统剪贴板（标成敏感，复制后左下角的预览里不显示链接，截一张看）
    await tap(tester, find.byKey(Key('share-copy-$openId')));
    expect((await Clipboard.getData(Clipboard.kTextPlain))?.text, open);
    log('SNSHOT share-copied');
    await Future<void>.delayed(const Duration(seconds: 2));

    // 「发送给…」：系统的分享面板盖上来（App 退到「不活跃」），截图后按返回关掉
    await tester.tap(find.byKey(Key('share-send-$openId')));
    await pumpUntil(
      tester,
      () async => WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed,
      what: 'system share sheet',
    );
    await Future<void>.delayed(const Duration(seconds: 2));
    log('SNSHOT share-send');
    await Future<void>.delayed(const Duration(seconds: 2));
    log('SNBACK');
    await pumpUntil(
      tester,
      () async => WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed,
      what: 'back from share sheet',
    );
    await tester.pumpAndSettle();
    expect(find.byKey(Key('share-link-$openId')), findsOneWidget);

    // 点空白处关掉；再打开，链接还在，表单收起
    await tester.tapAt(const Offset(200, 30));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('share-sheet')), findsNothing);
    await tap(tester, find.byKey(const Key('note-share')));
    await pumpUntil(tester, () async => links(tester).length == 1, what: 'reopened');
    expect(find.byKey(const Key('share-form')), findsNothing);
    await shot(tester, 'share-existing');

    // ---- 带密码、限访问次数的：访客要先输密码
    await tap(tester, find.byKey(const Key('share-new')));
    await tester.enterText(find.byKey(const Key('share-password')), 'pass-$run');
    await tester.enterText(find.byKey(const Key('share-max-views')), '3');
    await tester.ensureVisible(find.byKey(const Key('share-create')));
    await tap(tester, find.byKey(const Key('share-create')));
    await pumpUntil(tester, () async => links(tester).length == 2, what: 'second share');
    final locked = links(tester).firstWhere((link) => link.id != openId).url;
    final guarded = await visit(locked);
    expect(guarded.passwordRequired, isTrue);
    expect(guarded.note, isNull);
    await tester.pumpAndSettle();
    expect(find.textContaining('到期 已访问：0 / 3'), findsOneWidget);
    await shot(tester, 'share-list');
    await tap(tester, find.byKey(const Key('share-close')));
    expect(find.byKey(const Key('share-sheet')), findsNothing);

    // ---- 断网：说连不上；联网后重试就好
    log('SNNET offline');
    await Future<void>.delayed(const Duration(seconds: 2));
    await tap(tester, find.byKey(const Key('note-share')));
    await pumpUntil(
      tester,
      () async => find.byKey(const Key('share-load-error')).evaluate().isNotEmpty,
      what: 'offline',
    );
    expect(find.text('连接服务器失败，请联网后重试。'), findsOneWidget);
    await shot(tester, 'share-offline');
    log('SNNET online');
    await Future<void>.delayed(const Duration(seconds: 2));
    await tap(tester, find.byKey(const Key('share-retry')));
    await pumpUntil(tester, () async => links(tester).length == 2, what: 'online');
    await tap(tester, find.byKey(const Key('share-close')));

    // ---- 设置 · 分享：两条都在，勾选后批量撤销，两个链接都失效
    await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);
    await openSettings(tester, 'shares');
    await pumpUntil(tester, () async => find.text('当前有效 2 个，上限 50 个').evaluate().isNotEmpty, what: 'shares page');
    await shot(tester, 'settings-shares');
    await tap(tester, find.byKey(const Key('shares-check-all')));
    await tap(tester, find.byKey(const Key('shares-revoke-selected')));
    await tap(tester, find.byKey(const Key('shares-revoke-confirm')));
    await pumpUntil(tester, () async => find.text('当前有效 0 个，上限 50 个').evaluate().isNotEmpty, what: 'revoked');
    for (final url in [open, locked]) {
      await expectLater(
        visit(url),
        throwsA(isA<ApiException>().having((error) => error.status, 'status', anyOf(404, 410))),
      );
    }

    await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);
    await tap(tester, find.byKey(const Key('tab-notes')));
    await removeInstance(tester);
    visitor.close();
    web.close();
  });
}
