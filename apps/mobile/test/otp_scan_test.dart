// 验证码器的相机扫码（M13 阶段 7）：扫到账号后确认页替换掉扫码页；不是验证码的二维码说明一下再接着扫
// （导出码、换手机的码去哪儿在 otp_transfer_test.dart、otp_import_test.dart）；
// 手电筒；相机权限（拒绝、永久拒绝、打不开）；离开扫码页时清掉扫到却没用上的。
// 相机和 OTPWard 是假的（test/support/fake_otp.dart 的 FakeScanner）：测试直接说「扫到了」。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/otp_platform.dart';
import 'package:securenote/domain/otp/otp_items.dart';
import 'package:securenote/domain/otp/otp_session.dart';
import 'package:securenote/domain/otp/otp_ward.dart';

import 'support/app_harness.dart';
import 'support/fake_otp.dart';
import 'support/otp_helpers.dart';

void main() {
  FakeOtpWard wardOf(Harness h) => h.container.read(otpWardProvider) as FakeOtpWard;
  FakeOtpPlatform platformOf(Harness h) => h.container.read(otpPlatformProvider) as FakeOtpPlatform;

  Future<void> openScanner(WidgetTester tester) async {
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-scan');
  }

  String hint(WidgetTester tester) => tester.widget<Text>(find.byKey(const Key('otp-scan-hint'))).data!;

  testWidgets('扫到账号：确认页替换掉扫码页；不是验证码的说明一下再接着扫；手电筒', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final platform = platformOf(h);

    await openScanner(tester);
    expect(find.byKey(const Key('otp-scan-camera')), findsOneWidget);
    expect(hint(tester), '把二维码放进框里');
    final scanner = platform.scanner!;

    // 手电筒
    await tapKey(tester, 'otp-scan-torch');
    expect(scanner.torchOn, isTrue);
    await tapKey(tester, 'otp-scan-torch');
    expect(scanner.torchOn, isFalse);

    // 不是验证码的二维码：提示 3 秒后换回来，一直在扫
    scanner.events.rejected(41);
    await tester.pump();
    expect(hint(tester), '这个二维码不是验证码的链接（otpauth://）');
    scanner.events.rejected(26);
    await tester.pump();
    expect(hint(tester), '这个账号的验证码存不了（比如 HOTP、Steam、超过 8 位）');
    await tester.pump(const Duration(seconds: 3));
    expect(hint(tester), '把二维码放进框里');
    expect(scanner.resumes, 0);

    // 一个账号：确认页替换掉扫码页，加完回到列表
    scanner.found((issuer: 'GitLab', name: 'carol', seed: 'GEZDGNBVGY3TQOJQ', digits: 6));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-scanned')), findsOneWidget);
    expect(find.byKey(const Key('otp-scan-camera')), findsNothing);
    expect(find.text('GitLab'), findsOneWidget);
    await tapKey(tester, 'otp-add-submit');
    expect(find.byKey(const Key('otp-scanned')), findsNothing);
    expect(find.byKey(const Key('otp-scan-camera')), findsNothing);
    expect(h.container.read(otpListingProvider).accountCount, 1);
    expect(find.text('carol'), findsOneWidget);
  });

  testWidgets('离开扫码页：扫到却没用上的清掉；扫码页上也能从图片识别', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final platform = platformOf(h);

    await openScanner(tester);
    // 刚扫到就关掉（还没来得及处理）
    wardOf(h).hold((issuer: 'Example', name: 'x', seed: 'GEZDGNBVGY3TQOJQ', digits: 6));
    await tapKey(tester, 'otp-scan-close');
    expect(find.byKey(const Key('otp-scan-camera')), findsNothing);
    expect(wardOf(h).scanKind, OtpWardScanKind.none);

    // 从图片识别：确认页同样替换掉扫码页
    wardOf(h).images[7] = (issuer: 'Example', name: 'bob', seed: 'MFRGGZDFMZTWQ2LK', digits: 8);
    platform.nextImage = 7;
    await openScanner(tester);
    await tapKey(tester, 'otp-scan-image');
    expect(find.byKey(const Key('otp-scanned')), findsOneWidget);
    expect(find.byKey(const Key('otp-scan-camera')), findsNothing);
    await tapKey(tester, 'otp-add-cancel');
    expect(find.byKey(const Key('otp-scan-camera')), findsNothing);
    expect(wardOf(h).scanKind, OtpWardScanKind.none);
  });

  testWidgets('相机权限：拒绝了说明、可以再问；永久拒绝了去系统设置（1 分钟内回来不锁）；打不开相机时说明', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final platform = platformOf(h)..camera = OtpCameraPermission.denied;

    await openScanner(tester);
    expect(find.byKey(const Key('otp-scan-camera')), findsNothing);
    expect(find.textContaining('扫码要用相机'), findsOneWidget);
    platform.camera = OtpCameraPermission.granted;
    await tapKey(tester, 'otp-scan-allow');
    expect(platform.cameraRequests, 2);
    expect(find.byKey(const Key('otp-scan-camera')), findsOneWidget);
    await tapKey(tester, 'otp-scan-close');

    // 永久拒绝了：去系统设置。1 分钟内回来不上锁、再查一次权限
    platform.camera = OtpCameraPermission.blocked;
    await openScanner(tester);
    expect(find.textContaining('相机权限关着'), findsOneWidget);
    await tapKey(tester, 'otp-scan-allow');
    expect(platform.settingsOpened, 1);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump(const Duration(seconds: 50));
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.unlocked);
    platform.camera = OtpCameraPermission.granted;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-scan-camera')), findsOneWidget);
    await tapKey(tester, 'otp-scan-close');

    // 超过 1 分钟：上锁，扫码页退出
    platform.camera = OtpCameraPermission.blocked;
    await openScanner(tester);
    await tapKey(tester, 'otp-scan-allow');
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump(const Duration(seconds: 61));
    expect(h.container.read(otpSessionProvider).phase, isNot(OtpPhase.unlocked));
    expect(wardOf(h).rootLoaded, isFalse);
    platform.camera = OtpCameraPermission.granted;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-scan-problem')), findsNothing);
    if (find.byKey(const Key('otp-unlock-submit')).evaluate().isNotEmpty) await tapKey(tester, 'otp-unlock-submit');
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.unlocked);

    // 宽限只给紧接着的那一次：之后再离开照常立即锁
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump();
    expect(h.container.read(otpSessionProvider).phase, isNot(OtpPhase.unlocked));
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    if (find.byKey(const Key('otp-unlock-submit')).evaluate().isNotEmpty) await tapKey(tester, 'otp-unlock-submit');
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.unlocked);

    platform.cameraFails = true;
    await openScanner(tester);
    expect(find.byKey(const Key('otp-scan-camera')), findsNothing);
    expect(find.textContaining('打不开相机'), findsOneWidget);
    expect(find.byKey(const Key('otp-scan-allow')), findsNothing);
  });
}
