// 验证码器的导出（M13 阶段 8）：加密备份（恢复密钥槽用设备槽里核对过的那份；扫码换过来的手机向服务端要）、明文链接
// （先确认）、写到一半失败删掉文件；二维码（先确认；逐个看全部、条目页看一个；离开就清掉）。导出、显示二维码之前都
// 先验证是本人（安全审查 A-4）。
// OTPWard 是假的（test/support/fake_otp.dart）：导出记下写了哪些条目，二维码是固定的方块。
import 'dart:convert';
import 'dart:typed_data';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/device_auth.dart';
import 'package:securenote/domain/otp/otp_items.dart';
import 'package:securenote/domain/otp/otp_session.dart';
import 'package:securenote/domain/otp/otp_ward.dart';

import 'support/app_harness.dart';
import 'support/fake_instance.dart';
import 'support/fake_otp.dart';
import 'support/otp_helpers.dart';

void main() {
  Future<String> addAccount(Harness h, String issuer, String seed) async {
    for (final unit in seed.codeUnits) {
      h.otpWard.inputPush(unit);
    }
    return h.container
        .read(otpEditorProvider)
        .addFromInput(issuer: issuer, accountName: '$issuer@example.com', settings: const OtpWardSettings());
  }

  Future<void> openExport(WidgetTester tester) async {
    await tapKey(tester, 'otp-more');
    await tapKey(tester, 'otp-export');
    expect(find.byKey(const Key('otp-export-page')), findsOneWidget);
  }

  testWidgets('加密备份：全部账号和分组，带着这台手机核对过的恢复密钥槽；最近删除的不写', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    final first = await addAccount(h, 'GitLab', 'GEZDGNBVGY3TQOJQ');
    final second = await addAccount(h, 'GitHub', 'JBSWY3DPEHPK3PXP');
    final group = await h.container.read(otpEditorProvider).addGroup('Work');
    final gone = await addAccount(h, 'Old', 'MFRGGZDFMZTWQ2LK');
    await h.container.read(otpEditorProvider).delete(gone);
    await tester.pumpAndSettle();

    await openExport(tester);
    // 先验证是本人（备份带着全部种子）：没过不选位置
    h.auth.outcomes.add(AuthOutcome.failed);
    await tapKey(tester, 'otp-export-backup');
    expect(h.auth.prompts.last, '导出加密备份');
    expect(find.text('没有通过验证'), findsOneWidget);
    expect(h.otp.createdNames, isEmpty);
    await tester.pump(const Duration(seconds: 3));

    h.otp.nextDocument = 61;
    await tapKey(tester, 'otp-export-backup');
    expect(h.otp.createdNames.last, matches(RegExp(r'^securenote-authenticator-backup-\d{8}\.json$')));
    // 写好了：原生那边不再记着这个文件（之后出错时不会删到它）
    expect(h.otp.forgotDocuments, 1);
    expect(h.otpWard.exports[61], unorderedEquals([first, second, group]));
    // 启用时生成、这台手机核对过的那一份（假 OTPWard 启用时的恢复密钥槽是 76 个 7）
    expect(h.otpWard.lastExportSlot, List.filled(76, 7));
    expect(find.text('已导出 2 个账号'), findsOneWidget);
    expect(otp.recoverySlot, base64Url.encode(List.filled(76, 7)).replaceAll('=', ''));
  });

  testWidgets('扫码换过来的手机：本机没有恢复密钥槽，向服务端要（解锁时才给），用根密钥的签名核对，没有签名、对不上不写', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    await addAccount(h, 'GitLab', 'GEZDGNBVGY3TQOJQ');
    // 去掉设备槽里的那一份
    final key = 'instance.$instanceId.otp_device';
    final slot = jsonDecode(h.secrets.values[key]!) as Map<String, Object?>..remove('recovery_slot');
    h.secrets.values[key] = jsonEncode(slot);
    // 像重新打开 App 一样读回去掉了那一份的设备槽，再解锁（解锁页一显示就自动弹验证框）
    h.container.invalidate(otpSessionProvider);
    await tester.pumpAndSettle();
    if (h.container.read(otpSessionProvider).phase != OtpPhase.unlocked) await tapKey(tester, 'otp-unlock-submit');
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.unlocked);
    expect(h.container.read(otpSessionProvider).slot?.recoverySlot, isNull);
    final served = Uint8List.fromList(List.filled(76, 9));
    String b64(List<int> bytes) => base64Url.encode(bytes).replaceAll('=', '');
    otp.recoverySlot = b64(served);
    final otpId = h.container.read(otpSessionProvider).otpId!;
    final good = FakeOtpWard.slotSignature(FakeOtpWard.publicOf(h.otpWard.root!), otpId, served);

    await openExport(tester);
    // 没有签名、签名对不上：不选位置，说明
    for (final signature in [null, b64(List.filled(64, 1))]) {
      otp.recoverySlotSignature = signature;
      await tapKey(tester, 'otp-export-backup');
      expect(find.text('没能核对实例上的恢复信息，加密备份没有导出。'), findsOneWidget);
      expect(h.otp.createdNames, isEmpty);
      await tester.pump(const Duration(seconds: 3));
    }

    otp.recoverySlotSignature = b64(good);
    h.otp.nextDocument = 64;
    await tapKey(tester, 'otp-export-backup');
    expect(h.otpWard.lastExportSlot, served);
  });

  testWidgets('明文链接：先确认；写到一半失败就删掉文件', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final first = await addAccount(h, 'GitLab', 'GEZDGNBVGY3TQOJQ');
    await h.container.read(otpEditorProvider).addGroup('Work');
    await tester.pumpAndSettle();
    await openExport(tester);

    // 取消确认：不选位置
    await tapKey(tester, 'otp-export-links');
    expect(find.text('导出明文？'), findsOneWidget);
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();
    expect(h.otp.createdNames, isEmpty);

    // 确认之后再验证是本人
    h.auth.outcomes.add(AuthOutcome.noCredentials);
    await tapKey(tester, 'otp-export-links');
    await tapKey(tester, 'otp-plain-confirm');
    expect(h.auth.prompts.last, '导出明文');
    expect(find.text('这台手机没有设锁屏，验证不了'), findsOneWidget);
    expect(h.otp.createdNames, isEmpty);
    await tester.pump(const Duration(seconds: 3));

    h.otp.nextDocument = 62;
    await tapKey(tester, 'otp-export-links');
    await tapKey(tester, 'otp-plain-confirm');
    expect(h.otp.createdNames.last, matches(RegExp(r'^securenote-authenticator-links-\d{8}\.txt$')));
    expect(h.otpWard.exports[62], [first]);

    h.otpWard.failExportAt = first;
    h.otp.nextDocument = 63;
    await tapKey(tester, 'otp-export-links');
    await tapKey(tester, 'otp-plain-confirm');
    expect(h.otpWard.exportsAborted, 1);
    expect(h.otp.deletedDocuments, 1);
    expect(h.otp.forgotDocuments, 1);
    expect(find.text('导出失败。'), findsOneWidget);
  });

  testWidgets('二维码：先确认，逐个看全部（按列表的顺序），翻过去、离开就清掉', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await addAccount(h, 'GitLab', 'GEZDGNBVGY3TQOJQ');
    await addAccount(h, 'GitHub', 'JBSWY3DPEHPK3PXP');
    await tester.pumpAndSettle();
    await openExport(tester);

    // 确认、验证没过：不显示
    h.auth.outcomes.add(AuthOutcome.canceled);
    await tapKey(tester, 'otp-export-qr');
    expect(find.text('显示二维码？'), findsOneWidget);
    await tapKey(tester, 'otp-plain-confirm');
    expect(h.auth.prompts.last, '显示二维码');
    expect(find.byKey(const Key('otp-qr-page')), findsNothing);
    expect(h.otpWard.qrs, isEmpty);
    await tester.pump(const Duration(seconds: 3));

    await tapKey(tester, 'otp-export-qr');
    await tapKey(tester, 'otp-plain-confirm');
    expect(find.byKey(const Key('otp-qr-page')), findsOneWidget);
    expect(find.text('1/2'), findsOneWidget);
    expect(find.byKey(const Key('otp-qr-0')), findsOneWidget);
    await tapKey(tester, 'otp-qr-next');
    expect(find.text('2/2'), findsOneWidget);
    // 翻过去的那一个已经清掉了
    expect(h.otpWard.qrs.first.disposed, isTrue);
    await tapKey(tester, 'otp-qr-close');
    expect(find.byKey(const Key('otp-qr-page')), findsNothing);
    expect(h.otpWard.qrs.every((qr) => qr.disposed), isTrue);
  });

  testWidgets('条目页：先确认，只看这一个', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final id = await addAccount(h, 'GitLab', 'GEZDGNBVGY3TQOJQ');
    await tester.pumpAndSettle();
    await tester.longPress(find.text('GitLab'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-item')), findsOneWidget);
    await tapKey(tester, 'otp-item-qr');
    await tapKey(tester, 'otp-plain-confirm');
    expect(h.auth.prompts.last, '显示二维码');
    expect(find.byKey(const Key('otp-qr-page')), findsOneWidget);
    expect(find.byKey(const Key('otp-qr-counter')), findsNothing);
    expect(find.text('GitLab'), findsWidgets);
    expect(h.otpWard.qrs.single.disposed, isFalse);
    await tapKey(tester, 'otp-qr-close');
    expect(h.otpWard.qrs.single.disposed, isTrue);
    expect(id, isNotEmpty);
  });
}
