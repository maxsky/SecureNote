// 验证码器的导入（M13 阶段 8）：选文件读（摘要、跳过的原因、已有的跳过），加密的输密码（输错再输），自己的加密备份输恢复
// 密钥（App 自带的键盘），Google Authenticator 的导出码连续扫几张；确认后写进本地库、推送。
// OTPWard 是假的（test/support/fake_otp.dart 的 FakeImportFile）：真的解析在 OTPWard 自己的测试和设备上的集成测试里。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/otp/otp_items.dart';
import 'package:securenote/domain/otp/otp_ward.dart';

import 'support/app_harness.dart';
import 'support/fake_otp.dart';
import 'support/otp_helpers.dart';

const _gitlab = (issuer: 'GitLab', name: 'carol', seed: 'GEZDGNBVGY3TQOJQ');
const _github = (issuer: 'GitHub', name: 'dave', seed: 'JBSWY3DPEHPK3PXP');

void main() {
  Future<void> openImport(WidgetTester tester) async {
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-import');
    expect(find.byKey(const Key('otp-import-idle')), findsOneWidget);
  }

  Future<void> typeKey(WidgetTester tester, String key) async {
    for (final char in key.split('')) {
      await tester.tap(find.byKey(Key('otp-key-$char')));
      await tester.pump();
    }
    await tester.pumpAndSettle();
  }

  testWidgets('选文件：摘要列出要导入的和跳过的（已经有的、HOTP）；导入后在列表里、推上服务端', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    // 已经有 GitLab 这个种子
    for (final unit in _gitlab.seed.codeUnits) {
      h.otpWard.inputPush(unit);
    }
    await h.container
        .read(otpEditorProvider)
        .addFromInput(issuer: 'GitLab', accountName: 'old', settings: const OtpWardSettings());
    await tester.pumpAndSettle();

    await openImport(tester);
    // 取消了文件选择器：什么都不变
    h.otp.nextOpen = null;
    await tapKey(tester, 'otp-import-file');
    expect(find.byKey(const Key('otp-import-idle')), findsOneWidget);

    h.otpWard.files[51] = const FakeImportFile(
      accounts: [_gitlab, _github],
      skipped: [OtpWardSkipped(reason: OtpWardSkipReason.hotp, issuer: 'Bank', name: '')],
    );
    h.otp.nextOpen = 51;
    await tapKey(tester, 'otp-import-file');
    expect(find.byKey(const Key('otp-import-review')), findsOneWidget);
    expect(find.text('来自 Aegis'), findsOneWidget);
    expect(find.text('将导入 1 个账号'), findsOneWidget);
    expect(find.text('跳过 2 个'), findsOneWidget);
    expect(find.text('已经有了'), findsOneWidget);
    expect(find.text('计数器型（HOTP），不支持'), findsOneWidget);
    expect(find.text('Bank'), findsOneWidget);

    await tapKey(tester, 'otp-import-submit');
    expect(find.byKey(const Key('otp-import-page')), findsNothing);
    expect(find.text('已导入 1 个账号'), findsOneWidget);
    expect(h.container.read(otpListingProvider).accountCount, 2);
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect(otp.pushed.where((m) => m['type'] == 'item.put'), hasLength(2));
  });

  testWidgets('加密的文件：先要密码，输错了再输；不认识的文件说明一下', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await openImport(tester);

    h.otp.nextOpen = 52;
    await tapKey(tester, 'otp-import-file');
    expect(find.text('这个文件不能导入。'), findsOneWidget);

    h.otpWard.files[53] = const FakeImportFile(format: OtpWardImportFormat.twoFas, accounts: [_github], password: 'pw');
    h.otp.nextOpen = 53;
    await tapKey(tester, 'otp-import-file');
    expect(find.byKey(const Key('otp-import-password-step')), findsOneWidget);
    final field = tester.widget<CupertinoTextField>(find.byKey(const Key('otp-import-password')));
    expect((field.obscureText, field.enableIMEPersonalizedLearning, field.autocorrect), (true, false, false));
    // 不参与自动填充：密码管理器不会把存着的登录密码填进来
    expect(field.autofillHints, isNull);
    await tester.enterText(find.byKey(const Key('otp-import-password')), 'wrong');
    await tapKey(tester, 'otp-import-open');
    expect(find.text('密码不对。'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('otp-import-password')), 'pw');
    await tapKey(tester, 'otp-import-open');
    expect(find.text('来自 2FAS'), findsOneWidget);
    expect(find.text('将导入 1 个账号'), findsOneWidget);
  });

  testWidgets('链接列表：标题写「来自链接列表」，不拼成「来自 链接列表」', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await openImport(tester);
    h.otpWard.files[53] = const FakeImportFile(format: OtpWardImportFormat.uriList, accounts: [_github]);
    h.otp.nextOpen = 53;
    await tapKey(tester, 'otp-import-file');
    expect(find.byKey(const Key('otp-import-review')), findsOneWidget);
    expect(find.text('来自链接列表'), findsOneWidget);
  });

  testWidgets('自己的加密备份：用 App 自带的键盘输恢复密钥', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await openImport(tester);
    h.otpWard.files[54] = const FakeImportFile(
      format: OtpWardImportFormat.backup,
      accounts: [_gitlab, _github],
      backup: true,
    );
    h.otp.nextOpen = 54;
    await tapKey(tester, 'otp-import-file');
    expect(find.byKey(const Key('otp-import-recovery-step')), findsOneWidget);
    await typeKey(tester, '0' * 55);
    await tapKey(tester, 'otp-import-open');
    expect(find.text('恢复密钥不对。'), findsOneWidget);
    await tapKey(tester, 'otp-import-skip');
    expect(find.byKey(const Key('otp-import-idle')), findsOneWidget);

    await tapKey(tester, 'otp-import-file');
    await typeKey(tester, fakeRecoveryKey);
    await tapKey(tester, 'otp-import-open');
    expect(find.text('来自 SecureNote 备份'), findsOneWidget);
    expect(find.text('将导入 2 个账号'), findsOneWidget);
    expect(h.otpWard.input, isEmpty);
  });

  testWidgets('Google Authenticator 的导出码：添加时扫到第一张去导入页，再扫下一张，都扫完再导入', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-scan');
    h.otpWard.scannedMigration = const FakeImportFile(
      format: OtpWardImportFormat.googleAuthenticator,
      accounts: [_gitlab],
      batch: OtpWardBatch(id: 7, index: 0, size: 2),
    );
    h.otp.scanner!.foundKind(OtpWardScanKind.migration);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-import-review')), findsOneWidget);
    expect(find.byKey(const Key('otp-scan-camera')), findsNothing);
    expect(find.text('这次导出有 2 张二维码，已扫 1 张。'), findsOneWidget);

    await tapKey(tester, 'otp-import-scan-next');
    expect(find.text('扫 Google Authenticator 的导出码'), findsOneWidget);
    // 扫到换手机的码：这里不认，接着扫
    h.otp.scanner!.foundKind(OtpWardScanKind.transfer);
    await tester.pump();
    expect(find.text('这不是 Google Authenticator 的导出码。'), findsOneWidget);
    h.otpWard.scannedMigration = const FakeImportFile(
      format: OtpWardImportFormat.googleAuthenticator,
      accounts: [_github],
      batch: OtpWardBatch(id: 7, index: 1, size: 2),
    );
    h.otp.scanner!.foundKind(OtpWardScanKind.migration);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-scan-camera')), findsNothing);
    expect(find.text('这次导出有 2 张二维码，已扫 2 张。'), findsOneWidget);
    expect(find.text('将导入 2 个账号'), findsOneWidget);
    await tapKey(tester, 'otp-import-submit');
    expect(h.container.read(otpListingProvider).accountCount, 2);
  });

  testWidgets('离开导入页：读到了没导入的丢掉', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await openImport(tester);
    h.otpWard.files[55] = const FakeImportFile(accounts: [_gitlab]);
    h.otp.nextOpen = 55;
    await tapKey(tester, 'otp-import-file');
    expect(h.otpWard.importCounts().items, 1);
    await tapKey(tester, 'otp-import-cancel');
    expect(h.otpWard.importCounts().items, 0);
    expect(h.container.read(otpListingProvider).accountCount, 0);
    // 原生那边记着的「最近选的文件」也忘掉
    await tester.pump();
    expect(h.otp.forgotDocuments, 1);
  });
}
