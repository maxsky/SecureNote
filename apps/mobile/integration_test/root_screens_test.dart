// root 提示的截图（M13 阶段 1，docs/05-threat-model.md 第 8.6 节）：root 的信号换成假的，登录后看提醒框
// （强信号「可能已被 root」、只有中等信号「发现了 root 工具的痕迹」）和设置里「root 检测」一节（有发现、什么都没有）。
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --out build/screens/root -- \
//     flutter test integration_test/root_screens_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:securenote/core/router/router.dart';
import 'package:securenote/domain/device/root_check.dart';
import 'package:securenote/features/device/root_warning.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_device/root_signals.dart';

import 'support/settings_nav.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');

/// 和 tool/test-instance.ts 的 TEST_PASSWORD 一致
const password = 'correct horse battery staple 中文口令';

const _locked = AttestationFacts(
  chainLength: 3,
  signaturesValid: true,
  googleRoot: true,
  challengeMatches: true,
  attestationVersion: 400,
  securityLevel: 1,
  keymasterVersion: 400,
  deviceLocked: true,
  verifiedBootState: 0,
);

/// 解锁了 bootloader、装着 Magisk 的手机
const _rooted = RootSignals(
  su: [SuBinary('/debug_ramdisk/su', executable: true)],
  managers: [InstalledApp('com.topjohnwu.magisk', 'Magisk')],
  hooks: ['zygisk', 'adb'],
  attestation: AttestationFacts(
    chainLength: 4,
    signaturesValid: true,
    googleRoot: true,
    challengeMatches: true,
    attestationVersion: 400,
    securityLevel: 1,
    keymasterVersion: 400,
    deviceLocked: false,
    verifiedBootState: 2,
  ),
);

/// 藏起了 root、但本进程里还有注入痕迹的手机
const _tools = RootSignals(
  hooks: ['lsposed', 'kernelsu'],
  hiders: [InstalledApp('org.frknkrc44.hma_oss', 'HMA-OSS')],
  attestation: _locked,
);

/// 第一次取信号要等测试放行（登录、首页出来之后），提醒框才弹在首页上
class _GatedSignals implements RootSignalSource {
  final gate = Completer<void>();
  RootSignals signals = _rooted;

  @override
  Future<RootSignals?> collect() async {
    await gate.future;
    return signals;
  }
}

Future<void> pumpUntil(WidgetTester tester, bool Function() done) async {
  final deadline = DateTime.now().add(const Duration(seconds: 90));
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 200));
    if (done()) return;
  }
  fail('timed out');
}

Future<void> shot(WidgetTester tester, String name) async {
  await tester.pumpAndSettle();
  // ignore: avoid_print
  print('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('root 提示的提醒框和设置', (tester) async {
    expect(baseUrl, isNotEmpty, reason: '要 --dart-define=SN_BASE_URL=…');
    final source = _GatedSignals();
    await app.runSecureNote(overrides: [rootSignalSourceProvider.overrideWithValue(source)]);
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await pumpUntil(tester, () => find.byKey(const Key('login-password')).evaluate().isNotEmpty);
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tester.tap(find.byKey(const Key('login-submit')));
    await pumpUntil(tester, () => find.byKey(const Key('tab-settings')).evaluate().isNotEmpty);
    await Future<void>.delayed(const Duration(seconds: 2));

    // 强信号：检查有了结果就弹
    source.gate.complete();
    await pumpUntil(tester, () => find.byKey(const Key('root-warning')).evaluate().isNotEmpty);
    await shot(tester, '01-rooted');
    await tester.tap(find.byKey(const Key('root-warning-ok')));
    await tester.pumpAndSettle();

    // 只有中等信号的说法（一次启动只弹一次，这里直接叫出来看样子）
    final listener = tester.element(find.byType(RootWarningListener));
    unawaited(showRootWarning(rootNavigatorKey.currentContext!, listener as WidgetRef, assessRoot(_tools)));
    await pumpUntil(tester, () => find.byKey(const Key('root-warning')).evaluate().isNotEmpty);
    await shot(tester, '02-tools');
    await tester.tap(find.byKey(const Key('root-warning-ok')));
    await tester.pumpAndSettle();

    // 设置 · 安全里的一节：这次的结果
    await openSettings(tester, 'security');
    final toggle = find.byKey(const Key('settings-root-warning'));
    await tester.scrollUntilVisible(toggle, 300, scrollable: find.byType(Scrollable).last);
    // 这一节放在屏幕中间偏上
    await Scrollable.ensureVisible(tester.element(toggle), alignment: 0.35);
    await shot(tester, '03-settings-rooted');

    // 换成锁着 bootloader、什么都没找到的手机，重新检查
    source.signals = const RootSignals(buildType: 'user', buildTags: 'release-keys', attestation: _locked);
    ProviderScope.containerOf(listener).invalidate(rootAssessmentProvider);
    await pumpUntil(tester, () => !ProviderScope.containerOf(listener).read(rootAssessmentProvider).isLoading);
    await shot(tester, '04-settings-clean');
    expect(find.byKey(const Key('root-warning')), findsNothing);
  });
}
