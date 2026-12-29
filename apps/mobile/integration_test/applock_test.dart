// 应用锁（阶段 8，docs/15-mobile-client.md 第 6 节），在模拟器上对本机起的实例跑：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --port 8791 --out build/screens/applock -- \
//     flutter test integration_test/applock_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// 模拟器要设了锁屏密码、录了 1 号手指（securenote-m9：Android 17，PIN 1111）。tool/screens.py 看到 `SNFINGER` 就按 1 号手指，
// `SNKEY <键>` 按键（回桌面、最近任务），`SNFRONT <包名>` 从桌面打开 App，`SNSHADE expand|collapse` 拉下、收起通知栏，
// `SNBACK` 按返回键（取消指纹框），`SNSHOT` 截屏。
// 没设锁屏密码的模拟器（比如 securenote-m9-api34）加 --dart-define=SN_NO_SCREEN_LOCK=true：打开时说明要先设锁屏密码，开关不动。
// 没录指纹、只有锁屏密码的加 --dart-define=SN_PIN=1111：验证时输 PIN，不按手指。Android 10 上输 PIN 的是系统另开的
// 输锁屏密码界面（2026-12-06 实测），焦点在输入框里、键盘弹着，直接打字就行；取消时第一下返回键只收起键盘，测试会再按一下。
// 打开时焦点在「取消」按钮上的（M10 在 Android 8 上遇到过），再加 --dart-define=SN_PIN_FIELD=<x>,<y>：先点一下输入框
// （`SNTAP`，参数是输入框在屏幕上的位置），直接按键会点到「取消」。没设锁屏密码的模拟器测之前 `adb shell locksettings set-pin 1111`，
// 测完 `adb shell locksettings clear --old 1111`。
//
// 走一遍：
// - 设置里打开应用锁：系统的指纹框（标题「打开应用锁」），按手指通过；改成「立即」；
// - 回桌面，看最近任务里的卡片；从桌面打开：锁屏，指纹框自动弹出；按返回取消，锁屏还在；点「解锁」，按手指，回到设置页；
// - 拉下通知栏：盖着；收起：揭开，不用验证；
// - 关掉应用锁（要验证）。
// 开始前把这台手机上的应用锁关掉（上次中途失败时可能还开着），结束时移除实例，回到连接页。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/data/settings/app_settings.dart';
import 'package:securenote/main.dart' as app;

import 'editor_test.dart' show password, removeInstance, tap;
import 'support/settings_nav.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const noScreenLock = bool.fromEnvironment('SN_NO_SCREEN_LOCK');
const pin = String.fromEnvironment('SN_PIN');
const pinField = String.fromEnvironment('SN_PIN_FIELD');
const package = 'cc.maxsky.securenote';

void log(String line) {
  // ignore: avoid_print
  print(line);
}

/// 截一张图：打印标记，等 tool/screens.py 截完（指纹框开着时不能 pumpAndSettle 之后再截，App 不在前台）。
/// 系统的指纹框在设备里截屏是黑的，[host] 时从电脑上截模拟器的画面
Future<void> shot(String name, {bool host = false}) async {
  log('${host ? 'SNHOSTSHOT' : 'SNSHOT'} $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

AppLifecycleState? get lifecycle => WidgetsBinding.instance.lifecycleState;

/// 等到条件成立，只用计时器等，不 pump：App 在后台（hidden、paused）时 Flutter 不出帧，`tester.pump` 要等下一帧、
/// 会一直等下去（Android 14 起过一会儿系统还会冻结 App）。在前台时 pump 也不安全：按 Home、系统另开「确认 PIN 码」界面时，
/// App 可能正好在 pump 的那 200 毫秒里进了后台，这一帧就再也等不到（2026-12-01 在 Android 8 上遇到过）。
/// 界面照样更新：帧策略是 fullyLive，框架要的每一帧都画（见 main）
Future<void> waitFor(
  bool Function() done, {
  required String what,
  Duration timeout = const Duration(seconds: 60),
}) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await Future<void>.delayed(const Duration(milliseconds: 200));
    if (done()) return;
  }
  fail('timed out: $what');
}

bool present(String key) => find.byKey(Key(key)).evaluate().isNotEmpty;

/// 等系统的指纹框盖上来（App 失去焦点）
Future<void> waitForPrompt(String what) async {
  await waitFor(() => lifecycle != AppLifecycleState.resumed, what: what);
  await Future<void>.delayed(const Duration(seconds: 1));
}

/// 按手指（或者输 PIN），等指纹框关上
Future<void> touchFinger(WidgetTester tester) async {
  if (pin.isEmpty) {
    log('SNFINGER');
  } else {
    if (pinField.isNotEmpty) log('SNTAP ${pinField.replaceAll(',', ' ')}');
    log('SNKEYS $pin');
    log('SNKEY KEYCODE_ENTER');
  }
  await waitFor(() => lifecycle == AppLifecycleState.resumed, what: 'finger accepted');
  await tester.pumpAndSettle();
}

/// 应用锁的「离开多久后要验证」那一行上显示的时长
Finder afterText(String text) =>
    find.descendant(of: find.byKey(const Key('settings-app-lock-after')), matching: find.text(text));

Future<void> scrollTo(WidgetTester tester, String key) async {
  await tester.scrollUntilVisible(find.byKey(Key(key)), 200, scrollable: find.byType(Scrollable).first);
  await Scrollable.ensureVisible(tester.element(find.byKey(Key(key))), alignment: 0.5);
  await tester.pumpAndSettle();
}

void main() {
  // 默认的帧策略只在测试 pump 时重建界面；fullyLive 下框架要的每一帧都画，waitFor 不 pump 也看得到界面的变化
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy =
      LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('打开应用锁，离开再回来要验证；通知栏不算离开；关掉要验证', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final settings = AppSettingsStore(await getApplicationSupportDirectory());
    await settings.save(
      (await settings.load()).copyWith(appLock: false, appLockAfter: AppSettings.defaultAppLockAfter),
    );

    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await waitFor(() => present('login-password'), what: 'login');
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tester.tap(find.byKey(const Key('login-submit')));
    await waitFor(() => present('tab-settings'), what: 'library');
    // 等登录页滑走的动画做完：动画里标签栏还在屏幕外，点不到
    await tester.pumpAndSettle();
    await openSettings(tester, 'security');
    await scrollTo(tester, 'settings-app-lock');

    if (noScreenLock) {
      // 没设锁屏密码：说明，开关不动
      await tap(tester, find.byKey(const Key('settings-app-lock')));
      expect(find.textContaining('手机还没有锁屏密码'), findsOneWidget);
      await shot('applock-no-screen-lock');
      await tap(tester, find.text('好'));
      expect(present('settings-app-lock-after'), isFalse);
      await tap(tester, find.byKey(const Key('tab-notes')));
      await removeInstance(tester);
      return;
    }

    // ---- 打开：先验证一次
    await tester.tap(find.byKey(const Key('settings-app-lock')));
    await waitForPrompt('enable prompt');
    await shot('applock-enable-prompt', host: true);
    await touchFinger(tester);
    await waitFor(() => present('settings-app-lock-after'), what: 'enabled');
    await scrollTo(tester, 'settings-app-lock-after');
    // 设置页里「私密笔记本 · 离开多久后上锁」也显示时长：只看应用锁那一行
    expect(afterText('1 分钟'), findsOneWidget);
    await shot('applock-settings');

    // 改成「立即」：收紧不用验证
    await tap(tester, find.byKey(const Key('settings-app-lock-after')));
    await tap(tester, find.byKey(const Key('app-lock-after-0')));
    expect(afterText('立即'), findsOneWidget);

    // ---- 回桌面，看最近任务；从桌面打开：锁屏，指纹框自动弹出
    // 退到后台约 10 秒后系统会冻结进程，这一段要快
    log('SNKEY KEYCODE_HOME');
    await waitFor(() => lifecycle == AppLifecycleState.paused, what: 'home');
    await Future<void>.delayed(const Duration(seconds: 1));
    log('SNKEY KEYCODE_APP_SWITCH');
    await Future<void>.delayed(const Duration(seconds: 2));
    await shot('applock-recents');
    log('SNFRONT $package');
    await waitFor(() => present('app-lock-screen'), what: 'locked');
    await waitForPrompt('unlock prompt');
    await shot('applock-unlock-prompt', host: true);

    // 取消：锁屏还在，不再自动弹
    log('SNBACK');
    // 只有锁屏密码时（Android 10 实测）验证的是另开的输密码界面，键盘一开始就弹着，第一下返回键只收起键盘：
    // 4 秒内没回到 App 就再按一下
    final backDeadline = DateTime.now().add(const Duration(seconds: 4));
    while (lifecycle != AppLifecycleState.resumed && DateTime.now().isBefore(backDeadline)) {
      await Future<void>.delayed(const Duration(milliseconds: 250));
    }
    if (lifecycle != AppLifecycleState.resumed) log('SNBACK');
    await waitFor(() => lifecycle == AppLifecycleState.resumed, what: 'prompt canceled');
    await tester.pump(const Duration(seconds: 2));
    expect(lifecycle, AppLifecycleState.resumed);
    expect(present('app-lock-screen'), isTrue);
    await tester.pumpAndSettle();
    await shot('applock-locked');

    // 点「解锁」，按手指：回到设置页
    await tester.tap(find.byKey(const Key('app-lock-unlock')));
    await waitForPrompt('unlock again');
    await touchFinger(tester);
    expect(present('app-lock-screen'), isFalse);
    expect(present('settings-app-lock-after'), isTrue);

    // ---- 拉下通知栏：盖着；收起：揭开，不用验证
    log('SNSHADE expand');
    await waitFor(() => present('app-lock-cover'), what: 'covered by the shade');
    await Future<void>.delayed(const Duration(seconds: 1));
    await shot('applock-shade');
    log('SNSHADE collapse');
    await waitFor(() => lifecycle == AppLifecycleState.resumed, what: 'shade collapsed');
    await tester.pumpAndSettle();
    expect(present('app-lock-cover'), isFalse);
    expect(present('app-lock-screen'), isFalse);

    // ---- 关掉：要验证
    await scrollTo(tester, 'settings-app-lock');
    await tester.tap(find.byKey(const Key('settings-app-lock')));
    await waitForPrompt('disable prompt');
    await touchFinger(tester);
    await waitFor(() => !present('settings-app-lock-after'), what: 'disabled');

    await tap(tester, find.byKey(const Key('tab-notes')));
    await removeInstance(tester);
  });
}
