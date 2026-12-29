// App 的部件测试：首屏（没有实例时是连接页）、连接和登录的流程、多实例、界面语言、主色。列表这些页面见 library_test.dart。
// 接口是假的（support/fake_instance.dart），密钥派生不真的算，清单和机密都在内存里。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/app.dart';
import 'package:securenote/core/platform/system_accent.dart';
import 'package:securenote/core/platform/webview_info.dart';
import 'package:securenote/core/theme/app_theme.dart';
import 'package:securenote/core/theme/theme_providers.dart';
import 'package:securenote/core/ui/time_format.dart';

import 'package:securenote/data/instances/instance_store.dart';
import 'package:url_launcher_platform_interface/url_launcher_platform_interface.dart';

import 'support/app_harness.dart';
import 'support/fake_instance.dart';
import 'support/fake_url_launcher.dart';

void main() {
  testWidgets('没有登记实例时首屏是连接页（中文）', (tester) async {
    await pumpApp(tester);
    expect(find.text('连接实例'), findsWidgets);
    expect(find.textContaining('断网也能看、能写'), findsOneWidget);
  });

  testWidgets('系统语言是英文时界面是英文', (tester) async {
    await pumpApp(tester, locale: const Locale('en', 'US'));
    expect(find.text('Connect'), findsWidgets);
  });

  testWidgets('「高级」里的「如何获取」打开官网的帮助：按界面语言，盖在 App 上面；浏览器不支持时跳到浏览器', (tester) async {
    final original = UrlLauncherPlatform.instance;
    addTearDown(() => UrlLauncherPlatform.instance = original);
    for (final (locale, customTabs, url, mode) in [
      (
        const Locale('zh', 'CN'),
        true,
        'https://securenote.maxsky.cc/zh/help/access/',
        PreferredLaunchMode.inAppBrowserView,
      ),
      (
        const Locale('en', 'US'),
        false,
        'https://securenote.maxsky.cc/help/access/',
        PreferredLaunchMode.externalApplication,
      ),
    ]) {
      final launcher = FakeUrlLauncher(customTabs: customTabs);
      UrlLauncherPlatform.instance = launcher;
      await pumpApp(tester, locale: locale);
      await tapKey(tester, 'connect-advanced');
      await tapKey(tester, 'connect-access-help');
      expect(launcher.opened, [(url, mode)]);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('连接、登录：存下会话和设备令牌，回到首页；界面语言改成服务器上的偏好', (tester) async {
    final h = await pumpApp(tester);
    await tester.enterText(find.byKey(const Key('connect-address')), 'note.example.com');
    await tapKey(tester, 'connect-next');
    expect(find.text('登录'), findsWidgets);
    expect(find.text(origin), findsOneWidget);

    await tapKey(tester, 'login-submit');
    expect(find.text('请输入主密码。'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('login-password')), 'wrong');
    await tapKey(tester, 'login-submit');
    expect(find.text('主密码不正确。'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('login-password')), 'correct horse');
    await tapKey(tester, 'login-submit');
    // 服务器上的语言偏好是英文
    expect(find.text('My notes'), findsWidgets);
    expect(h.registry.saved.current?.id, instanceId);
    expect(h.registry.saved.current?.language, 'en');
    // 偏好里的排序方式、默认笔记类型也记下了；实例的编辑器 schema 版本也是
    expect(h.registry.saved.current?.preferences.folderSort, 'manual');
    expect(h.registry.saved.current?.editorSchema, 3);
    // 登录之后马上同步：首页列出服务端的文件夹和笔记
    expect(h.opened, [instanceId]);
    expect(find.text('Folders'), findsOneWidget);
    expect(find.text('工作'), findsOneWidget);
    expect(find.text('Recent'), findsOneWidget);
    // 笔记在「工作」里，不在首页亮出来
    expect(find.text('欢迎'), findsNothing);
    expect(find.byKey(const Key('home-sync-status')), findsNothing);
    expect(h.server.calls.where((call) => call.contains('/sync/contents')), hasLength(1));
    expect(h.registry.dirs, {instanceId});
    expect(h.secrets.values['instance.$instanceId.session_token'], 'session-token');
    expect(h.secrets.values['instance.$instanceId.device_token'], 'device-token');
    expect((h.server.last('POST', '/api/v1/auth/login').body! as Map)['device_name'], 'Test Phone');
  });

  testWidgets('连接失败时说明原因；被 Access 挡住时展开「高级」', (tester) async {
    final server = FakeInstance({'GET $origin/api/v1/meta': (_, _) => text(403, 'Forbidden')});
    await pumpApp(tester, harness: Harness(server: server));
    expect(find.byKey(const Key('connect-access-id')), findsNothing);
    await tester.enterText(find.byKey(const Key('connect-address')), origin);
    await tapKey(tester, 'connect-next');
    expect(find.textContaining('Cloudflare Access'), findsWidgets);
    expect(find.byKey(const Key('connect-access-id')), findsOneWidget);

    await tester.enterText(find.byKey(const Key('connect-access-id')), 'id.access');
    await tapKey(tester, 'connect-next');
    expect(find.text('Client ID 和 Client Secret 要一起填。'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('connect-access-secret')), 'secret');
    await tapKey(tester, 'connect-next');
    expect(find.textContaining('没有放行这个服务令牌'), findsOneWidget);
    expect(server.requests.last.options.headers['CF-Access-Client-Secret'], 'secret');
  });

  testWidgets('多实例：切换、添加第二个、移除；移除最后一个后回到连接页', (tester) async {
    final initial = const InstancesSnapshot()
        .upsert(record(otherInstanceId, 'Work'))
        .upsert(record(instanceId, 'Personal'))
        .withCurrent(instanceId);
    final h = Harness(initial: initial);
    await h.secrets.write('instance.$instanceId.session_token', 'personal-token');
    await pumpApp(tester, harness: h);
    expect(find.text('Personal'), findsWidgets);

    await openInstances(tester);
    expect(find.text('Work'), findsOneWidget);
    await tapKey(tester, 'instance-$otherInstanceId');
    expect(h.registry.saved.currentId, otherInstanceId);
    expect(find.text('Work'), findsWidgets);

    // 已经登记过的实例不能再添加
    await openInstances(tester);
    await tapKey(tester, 'instances-add');
    await tester.enterText(find.byKey(const Key('connect-address')), origin);
    await tapKey(tester, 'connect-next');
    expect(find.text('这个实例已经添加过了。'), findsOneWidget);
    // tester.pageBack() 找的是框架里的旧 Cupertino 返回按钮，App 用的是 cupertino_ui 的
    await tester.tap(find.byType(CupertinoNavigationBarBackButton));
    await tester.pumpAndSettle();

    // 移除 Personal：服务端吊销这台设备的会话，本地的目录和机密删掉
    await tester.drag(find.byKey(const Key('instance-$instanceId')), const Offset(-300, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('移除').last);
    await tester.pumpAndSettle();
    expect(find.text('移除「Personal」？'), findsOneWidget);
    await tapKey(tester, 'instances-remove-confirm');
    expect(find.text('已移除'), findsOneWidget);
    expect(h.server.last('POST', '/api/v1/auth/logout').options.headers['Authorization'], 'Bearer personal-token');
    expect(h.secrets.values.keys.where((key) => key.contains(instanceId)), isEmpty);
    expect(h.registry.saved.records.map((r) => r.id), [otherInstanceId]);
    await tester.pump(const Duration(seconds: 3));

    // 移除最后一个：连不上服务器（假的实例上没有 work.example.com），本地照样删，提示去 Web 里移除这台设备
    await tester.drag(find.byKey(const Key('instance-$otherInstanceId')), const Offset(-300, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('移除').last);
    await tester.pumpAndSettle();
    await h.secrets.write('instance.$otherInstanceId.session_token', 'work-token');
    await tapKey(tester, 'instances-remove-confirm');
    expect(find.textContaining('设置 · 安全 · 登录的设备'), findsOneWidget);
    await tester.tap(find.text('好'));
    await tester.pumpAndSettle();
    expect(find.text('连接实例'), findsWidgets);
    expect(h.registry.saved.records, isEmpty);
  });

  testWidgets('会话失效：首页提示重新登录，登录后提示消失', (tester) async {
    final h = Harness(initial: const InstancesSnapshot().upsert(record(instanceId, 'Personal', needsLogin: true)));
    await h.secrets.write('instance.$instanceId.device_token', 'kept-device');
    await pumpApp(tester, harness: h);
    expect(find.byKey(const Key('home-needs-login')), findsOneWidget);
    await tapKey(tester, 'home-needs-login');
    expect(find.text('Personal'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('login-password')), 'correct horse');
    await tapKey(tester, 'login-submit');
    expect(find.byKey(const Key('home-needs-login')), findsNothing);
    expect(h.registry.saved.current?.needsLogin, isFalse);
    // 重新登录时带上留着的设备令牌，服务端认得这台设备
    expect((h.server.last('POST', '/api/v1/auth/login').body! as Map)['device_token'], 'kept-device');
  });

  testWidgets('同步时会话失效（401）：删掉会话令牌，首页提示重新登录，本地库照样开着', (tester) async {
    final server = healthyInstance()
      ..routes['GET $origin/api/v1/sync/head'] = (_, _) => apiError(401, 'unauthenticated');
    final h = Harness(server: server, initial: const InstancesSnapshot().upsert(record(instanceId, 'Personal')));
    await h.secrets.write('instance.$instanceId.session_token', 'old-session');
    await pumpApp(tester, harness: h);
    expect(find.byKey(const Key('home-needs-login')), findsOneWidget);
    expect(h.registry.saved.current?.needsLogin, isTrue);
    // 本地的笔记最多留 7 天（D46），首页写到什么时候
    final lapsedAt = h.registry.saved.current!.lapsedAt!;
    final until = TimeFormat().full(lapsedAt.add(lapsedKeep).millisecondsSinceEpoch);
    expect(find.text('登录已失效，点这里重新登录。本机笔记保留到 $until。'), findsOneWidget);
    expect(h.secrets.values.containsKey('instance.$instanceId.session_token'), isFalse);
    expect(h.opened, [instanceId]);
    expect(find.text('这里还没有笔记'), findsOneWidget);
  });

  testWidgets('会话失效满 7 天还没重新登录（D46）：打开 App 时清掉它的本地库，首页改说已经清掉；不满 7 天的照样留着', (tester) async {
    final now = DateTime.now().toUtc();
    final h = Harness(
      initial: const InstancesSnapshot()
          .upsert(
            record(otherInstanceId, 'Work', needsLogin: true).copyWith(lapsedAt: now.subtract(const Duration(days: 6))),
          )
          .upsert(
            record(instanceId, 'Personal', needsLogin: true).copyWith(lapsedAt: now.subtract(const Duration(days: 8))),
          ),
    );
    await pumpApp(tester, harness: h);
    await tester.pumpAndSettle();
    expect(h.erased, [instanceId]);
    expect(h.registry.saved.current?.needsLogin, isTrue);
    expect(h.registry.saved.current?.lapsedAt, isNull);
    expect(h.registry.saved.byId(otherInstanceId)?.lapsedAt, isNotNull);
    expect(find.text('登录已失效，本机笔记已清除。点这里重新登录。'), findsOneWidget);
    // 回到前台再查一次：没有到期的，不再删
    for (final state in [
      AppLifecycleState.inactive,
      AppLifecycleState.hidden,
      AppLifecycleState.inactive,
      AppLifecycleState.resumed,
    ]) {
      tester.binding.handleAppLifecycleStateChanged(state);
    }
    await tester.pumpAndSettle();
    expect(h.erased, [instanceId]);
  });

  testWidgets('连不上服务器：首页说改动已存在本机', (tester) async {
    final server = healthyInstance()..routes.remove('GET $origin/api/v1/meta');
    final h = Harness(server: server, initial: const InstancesSnapshot().upsert(record(instanceId, 'Personal')));
    await h.secrets.write('instance.$instanceId.session_token', 'session');
    await pumpApp(tester, harness: h);
    expect(find.text('连接服务器失败，改动已存在本机'), findsOneWidget);
  });

  test('界面语言：按系统的语言列表找中文或英文，都没有时用英文', () {
    const supported = [Locale('zh'), Locale('en')];
    expect(resolveLocale(const [Locale('zh', 'TW')], supported), const Locale('zh'));
    expect(resolveLocale(const [Locale('ja'), Locale('en', 'GB')], supported), const Locale('en'));
    expect(
      resolveLocale(const [
        Locale('ja'),
        Locale.fromSubtags(languageCode: 'zh', scriptCode: 'Hans', countryCode: 'CN'),
      ], supported),
      const Locale('zh'),
    );
    expect(resolveLocale(const [Locale('fr')], supported), const Locale('en'));
    expect(resolveLocale(null, supported), const Locale('en'));
  });

  testWidgets('主色：默认 #2F6FED；打开跟随手机配色且读得到取色时用系统的颜色', (tester) async {
    const accent = AccentColors(light: Color(0xFF8A4F00), dark: Color(0xFFFFB86E));
    final h = await pumpApp(tester, accent: accent);
    final container = h.container;
    expect(container.read(primaryProvider), brandColor);
    container.read(followSystemAccentProvider.notifier).set(true);
    await tester.pumpAndSettle();
    final primary = container.read(primaryProvider) as CupertinoDynamicColor;
    expect(primary.color, accent.light);
    expect(primary.darkColor, accent.dark);
    expect(primaryColor(followSystem: true, accent: null), brandColor);
  });

  test('WebView 的版本门槛：Chromium 126 起', () {
    expect(const WebViewInfo('com.google.android.webview', '149.0.7827.5').supported, isTrue);
    expect(const WebViewInfo('com.google.android.webview', '126.0.1').supported, isTrue);
    expect(const WebViewInfo('com.android.webview', '125.0.6422.165').supported, isFalse);
    expect(const WebViewInfo('com.android.webview', '').supported, isFalse);
  });
}
