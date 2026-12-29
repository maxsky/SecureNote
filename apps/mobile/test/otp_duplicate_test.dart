// 验证码器单个添加查重（D55）：扫码、从图片识别、粘贴、手动输入，加之前按种子比对（和导入同一套，在 OTPWard 里比，
// 不看发行方和账号名）。同一个种子已经有了：不加，提示「已经有了」，按钮打开那一条；不同的种子照常加；
// 删到「最近删除」的不算。OTPWard 和平台是假的（test/support/fake_otp.dart）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/otp_platform.dart';
import 'package:securenote/domain/otp/otp_items.dart';
import 'package:securenote/domain/otp/otp_ward.dart';

import 'support/app_harness.dart';
import 'support/fake_otp.dart';
import 'support/otp_helpers.dart';

void main() {
  FakeOtpWard wardOf(Harness h) => h.container.read(otpWardProvider) as FakeOtpWard;
  FakeOtpPlatform platformOf(Harness h) => h.container.read(otpPlatformProvider) as FakeOtpPlatform;
  int accounts(Harness h) => h.container.read(otpListingProvider).accountCount;

  const seed = 'JBSWY3DPEHPK3PXP';

  /// 已经有的账号（种子经假 OTPWard 的输入缓冲区）
  Future<String> addExisting(WidgetTester tester, Harness h, {String issuer = 'GitHub'}) async {
    final ward = wardOf(h);
    for (final unit in seed.codeUnits) {
      ward.inputPush(unit);
    }
    final id = await h.container
        .read(otpEditorProvider)
        .addFromInput(issuer: issuer, accountName: 'alice', settings: const OtpWardSettings());
    await tester.pumpAndSettle();
    return id;
  }

  bool addEnabled(WidgetTester tester) =>
      tester.widget<CupertinoButton>(find.byKey(const Key('otp-add-submit'))).onPressed != null;

  testWidgets('扫码：同一个种子（名字、位数不同）提示「已经有了」、不能加，按钮打开那一条；扫到的清掉', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final id = await addExisting(tester, h);

    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-scan');
    platformOf(h).scanner!.found((issuer: 'Other', name: 'bob', seed: seed, digits: 8));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-scanned')), findsOneWidget);
    expect(find.text('已经有了：下面这一条用的是同一个密钥，不会重复添加。'), findsOneWidget);
    final item = find.byKey(const Key('otp-duplicate-item'));
    expect(find.descendant(of: item, matching: find.text('GitHub')), findsOneWidget);
    expect(find.descendant(of: item, matching: find.text('alice')), findsOneWidget);
    expect(find.byKey(const Key('otp-field-issuer')), findsNothing);
    expect(addEnabled(tester), isFalse);
    expect(wardOf(h).finds, 1);

    await tapKey(tester, 'otp-duplicate-open');
    expect(find.byKey(const Key('otp-scanned')), findsNothing);
    expect(find.byKey(const Key('otp-item')), findsOneWidget);
    expect(find.text('GitHub'), findsWidgets);
    expect(accounts(h), 1);
    expect(wardOf(h).scanKind, OtpWardScanKind.none, reason: '没加的扫到内容清掉');
    expect(h.container.read(otpListingProvider).byId.keys, contains(id));
  });

  testWidgets('粘贴、从图片识别：同一个种子提示「已经有了」；不同的种子照常确认、添加', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await addExisting(tester, h);
    final platform = platformOf(h);

    // 粘贴同一个种子
    platform.clipboardLink = (issuer: 'GitHub', name: 'alice', seed: seed, digits: 6);
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-paste');
    expect(find.byKey(const Key('otp-duplicate')), findsOneWidget);
    expect(addEnabled(tester), isFalse);
    await tapKey(tester, 'otp-add-cancel');
    expect(wardOf(h).scanKind, OtpWardScanKind.none);

    // 图片里是同一个种子
    wardOf(h).images[7] = (issuer: 'Example', name: 'x', seed: seed, digits: 6);
    platform.nextImage = 7;
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-image');
    expect(find.byKey(const Key('otp-duplicate')), findsOneWidget);
    await tapKey(tester, 'otp-add-cancel');

    // 不同的种子：照常确认、添加
    platform.clipboardLink = (issuer: 'GitLab', name: 'carol', seed: 'GEZDGNBVGY3TQOJQ', digits: 6);
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-paste');
    expect(find.byKey(const Key('otp-duplicate')), findsNothing);
    expect(find.byKey(const Key('otp-field-issuer')), findsOneWidget);
    expect(addEnabled(tester), isTrue);
    await tapKey(tester, 'otp-add-submit');
    expect(find.byKey(const Key('otp-scanned')), findsNothing);
    expect(accounts(h), 2);
    expect(find.text('GitLab'), findsOneWidget);
  });

  testWidgets('手动输入：同一个密钥点「添加」时提示「已经有了」，关掉留在这一页可以改，打开那一条；不同的照常加', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await addExisting(tester, h);

    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-manual');
    await tester.enterText(find.byKey(const Key('otp-field-issuer')), 'GitHub 2');
    await tester.pump();
    await tapKey(tester, 'otp-field-secret');
    for (final char in seed.split('')) {
      await tester.tap(find.byKey(Key('otp-key-$char')));
      await tester.pump();
    }
    await tapKey(tester, 'otp-add-submit');
    expect(find.text('已经有了'), findsOneWidget);
    expect(find.text('「GitHub」用的是同一个密钥，不会重复添加。'), findsOneWidget);
    // 关掉：还在这一页，输入的密钥留着
    await tester.tap(find.text('好'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-manual')), findsOneWidget);
    expect(String.fromCharCodes(wardOf(h).input), seed);
    expect(accounts(h), 1);

    // 再点一次，这次打开那一条：输入的密钥清掉
    await tapKey(tester, 'otp-add-submit');
    await tapKey(tester, 'otp-duplicate-open');
    expect(find.byKey(const Key('otp-manual')), findsNothing);
    expect(find.byKey(const Key('otp-item')), findsOneWidget);
    expect(wardOf(h).input, isEmpty);
    expect(accounts(h), 1);

    // 不同的密钥：照常加
    // App 用的是 cupertino_ui 的返回按钮，tester.pageBack 找不到
    await tester.tap(find.byType(CupertinoNavigationBarBackButton));
    await tester.pumpAndSettle();
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-manual');
    for (final char in 'GEZDGNBVGY3TQOJQ'.split('')) {
      await tester.tap(find.byKey(Key('otp-key-$char')));
      await tester.pump();
    }
    await tapKey(tester, 'otp-add-submit');
    expect(find.text('已经有了'), findsNothing);
    expect(find.byKey(const Key('otp-manual')), findsNothing);
    expect(accounts(h), 2);
  });

  testWidgets('删到「最近删除」的不算重复：同一个种子照常加', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final id = await addExisting(tester, h);
    await h.container.read(otpEditorProvider).delete(id);
    await tester.pumpAndSettle();
    expect(accounts(h), 0);

    platformOf(h).clipboardLink = (issuer: 'GitHub', name: 'alice', seed: seed, digits: 6);
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-paste');
    expect(find.byKey(const Key('otp-duplicate')), findsNothing);
    await tapKey(tester, 'otp-add-submit');
    expect(accounts(h), 1);
  });
}
