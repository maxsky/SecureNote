// 验证码器在新手机上的设置（M13 阶段 8）：用恢复密钥找回（App 自带的键盘、认出私密笔记本的恢复密钥、恢复密钥不对），
// 用旧手机扫码（新手机显示码、收到后存好；过期了重新生成；旧手机确认发起的设备再授权、别的实例的码不认）。
// OTPWard、平台和实例是假的（test/support/fake_otp.dart）：恢复密钥槽、中转的内容前 32 个字节就是根密钥。
import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/device_auth.dart';
import 'package:securenote/core/platform/otp_platform.dart';
import 'package:securenote/domain/otp/otp_session.dart';
import 'package:securenote/domain/otp/otp_ward.dart';

import 'support/app_harness.dart';
import 'support/fake_instance.dart';
import 'support/fake_otp.dart';
import 'support/otp_helpers.dart';

const _otpId = '0192f3a4-0000-4000-8000-0000000c0001';

/// 别处启用的验证码器的根密钥
final _root = Uint8List.fromList(List.generate(32, (i) => 200 - i));

void main() {
  Map<String, Object?>? slotOf(Harness h) {
    final text = h.secrets.values['instance.$instanceId.otp_device'];
    return text == null ? null : jsonDecode(text) as Map<String, Object?>;
  }

  Future<(Harness, OtpServer)> pumpElsewhere(WidgetTester tester) =>
      pumpOtp(tester, prepare: (h, otp) => otp.enabledElsewhere(_otpId, FakeOtpWard.publicOf(_root), root: _root));

  Future<void> typeKey(WidgetTester tester, String key) async {
    for (final char in key.split('')) {
      await tester.tap(find.byKey(Key('otp-key-$char')));
      await tester.pump();
    }
    await tester.pumpAndSettle();
  }

  testWidgets('恢复密钥：认出私密笔记本的、不对的；对了就在这台手机上存好、解锁', (tester) async {
    final (h, otp) = await pumpElsewhere(tester);
    await tapKey(tester, 'tab-otp');
    expect(find.byKey(const Key('otp-no-device')), findsOneWidget);
    await tapKey(tester, 'otp-no-device-recover');
    expect(find.byKey(const Key('otp-recover-page')), findsOneWidget);
    // 没输满之前不能点
    await typeKey(tester, 'ABCDE');
    expect(
      tester
          .widget<CupertinoButton>(
            find.descendant(of: find.byKey(const Key('otp-recover-submit')), matching: find.byType(CupertinoButton)),
          )
          .onPressed,
      isNull,
    );
    await tapKey(tester, 'otp-recover-clear');

    // 私密笔记本的恢复密钥：本地就认出来，不问服务端
    await typeKey(tester, fakeVaultRecoveryKey);
    await tapKey(tester, 'otp-recover-submit');
    expect(find.text('这是私密笔记本的恢复密钥，要输入验证码器的。'), findsOneWidget);
    expect(otp.recoveries, 0);
    await tapKey(tester, 'otp-recover-clear');

    // 格式对、但不是这个验证码器的：服务端验签不过
    await typeKey(tester, '0' * 55);
    await tapKey(tester, 'otp-recover-submit');
    expect(find.text('恢复密钥不对。'), findsOneWidget);

    await typeKey(tester, fakeRecoveryKey);
    await tapKey(tester, 'otp-recover-submit');
    expect(otp.recoveries, 1);
    expect(find.byKey(const Key('otp-recover-page')), findsNothing);
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.unlocked);
    expect(h.otpWard.root, _root);
    // 设备槽：这台手机包好的根密钥，和核对过的恢复密钥槽（写加密备份用）
    final slot = slotOf(h)!;
    expect(slot['otp_id'], _otpId);
    expect(slot['recovery_slot'], otp.recoverySlot);
    expect(h.otp.keys.values.single, _root);
  });

  testWidgets('恢复密钥对了、验证框取消了：留着根密钥，点「保存到这台手机」再来', (tester) async {
    final (h, _) = await pumpElsewhere(tester);
    await tapKey(tester, 'tab-otp');
    await tapKey(tester, 'otp-no-device-recover');
    await typeKey(tester, fakeRecoveryKey);
    h.otp.outcomes.add(OtpKeyError.canceled);
    await tapKey(tester, 'otp-recover-submit');
    expect(find.byKey(const Key('otp-recover-unsaved')), findsOneWidget);
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.noDevice);
    await tapKey(tester, 'otp-recover-submit');
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.unlocked);
    expect(slotOf(h)!['recovery_slot'], isNotNull);
  });

  testWidgets('恢复密钥读进 OTPWard 之后连不上服务端：恢复密钥不留，回显清掉，联网后重新输', (tester) async {
    final (h, otp) = await pumpElsewhere(tester);
    await tapKey(tester, 'tab-otp');
    await tapKey(tester, 'otp-no-device-recover');
    final route = h.server.routes.remove('POST $origin/api/v1/otp/recovery')!;
    await typeKey(tester, fakeRecoveryKey);
    await tapKey(tester, 'otp-recover-submit');
    expect(find.byKey(const Key('otp-recover-error')), findsOneWidget);
    expect(h.otpWard.enteredRecovery, isNull);
    expect(h.otpWard.input, isEmpty);
    // 回显也清掉了：没输满不能点
    expect(
      tester
          .widget<CupertinoButton>(
            find.descendant(of: find.byKey(const Key('otp-recover-submit')), matching: find.byType(CupertinoButton)),
          )
          .onPressed,
      isNull,
    );
    h.server.routes['POST $origin/api/v1/otp/recovery'] = route;
    await typeKey(tester, fakeRecoveryKey);
    await tapKey(tester, 'otp-recover-submit');
    expect(otp.recoveries, 1);
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.unlocked);
  });

  testWidgets('恢复密钥对了、存到这台手机的验证框开着时离开 App，验证框随即被取消：解开的根密钥不留', (tester) async {
    final (h, _) = await pumpElsewhere(tester);
    await tapKey(tester, 'tab-otp');
    await tapKey(tester, 'otp-no-device-recover');
    await typeKey(tester, fakeRecoveryKey);
    h.otp.hold = Completer<void>();
    h.otp.outcomes.add(OtpKeyError.canceled);
    await tester.tap(find.byKey(const Key('otp-recover-submit')));
    // 等到验证框弹出来（取回恢复密钥槽要问服务端）
    for (var i = 0; i < 50 && h.otp.prompts.isEmpty; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    expect(h.otp.prompts, hasLength(1));
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump();
    // 验证框开着时离开不清
    expect(h.otpWard.root, _root);
    h.otp.hold!.complete();
    h.otp.hold = null;
    await tester.pump();
    expect(h.otpWard.root, isNull);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-recover-unsaved')), findsNothing);
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.noDevice);
  });

  testWidgets('离开找回页：输了一半的、解开了没存的都清掉', (tester) async {
    final (h, _) = await pumpElsewhere(tester);
    await tapKey(tester, 'tab-otp');
    await tapKey(tester, 'otp-no-device-recover');
    await typeKey(tester, fakeRecoveryKey);
    h.otp.outcomes.add(OtpKeyError.canceled);
    await tapKey(tester, 'otp-recover-submit');
    expect(h.otpWard.root, isNotNull);
    await tapKey(tester, 'otp-recover-cancel');
    expect(h.otpWard.root, isNull);
    expect(h.otpWard.input, isEmpty);
  });

  testWidgets('新手机：显示换手机的码，旧手机放进来之后存好、解锁；过期了重新生成', (tester) async {
    final (h, otp) = await pumpElsewhere(tester);
    await tapKey(tester, 'tab-otp');
    await tapKey(tester, 'otp-no-device-transfer');
    expect(find.byKey(const Key('otp-transfer-qr')), findsOneWidget);
    expect(find.textContaining('后过期'), findsOneWidget);
    final first = otp.transfers.keys.single;
    expect(h.otpWard.receiving?.instanceId, instanceId);

    // 服务端那边过期了：重新生成
    otp.transfers[first]!.canceled = true;
    await tester.pump(const Duration(seconds: 2));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-transfer-error')), findsOneWidget);
    await tapKey(tester, 'otp-transfer-retry');
    expect(find.byKey(const Key('otp-transfer-qr')), findsOneWidget);
    final second = otp.transfers.keys.last;
    expect(second, isNot(first));

    // 旧手机放进来（假的内容：根密钥加 76 个字节）
    otp.transfers[second]!.content = base64Url.encode([..._root, ...List.filled(76, 0)]).replaceAll('=', '');
    await tester.pump(const Duration(seconds: 2));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-transfer-receive')), findsNothing);
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.unlocked);
    expect(h.otpWard.root, _root);
    expect(otp.transfers[second]!.taken, isTrue);
    // 扫码换过来的没有核对过的恢复密钥槽：写备份时再向服务端要
    expect(slotOf(h)!['recovery_slot'], isNull);
  });

  testWidgets('新手机：App 在后台时不问服务端（根密钥不在后台载入），回来接着问', (tester) async {
    final (h, otp) = await pumpElsewhere(tester);
    await tapKey(tester, 'tab-otp');
    await tapKey(tester, 'otp-no-device-transfer');
    final id = otp.transfers.keys.single;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump();
    otp.transfers[id]!.content = base64Url.encode([..._root, ...List.filled(76, 0)]).replaceAll('=', '');
    await tester.pump(const Duration(seconds: 10));
    expect(otp.transfers[id]!.taken, isFalse);
    expect(h.otpWard.root, isNull);
    // 临时密钥还在：回来接着问，取到就存好、解锁
    expect(h.otpWard.receiving, isNotNull);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(otp.transfers[id]!.taken, isTrue);
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.unlocked);
    expect(h.otpWard.root, _root);
  });

  testWidgets('新手机：收到的根密钥和服务端登记的不一样就不收；离开时取消中转', (tester) async {
    final (h, otp) = await pumpElsewhere(tester);
    await tapKey(tester, 'tab-otp');
    await tapKey(tester, 'otp-no-device-transfer');
    final id = otp.transfers.keys.single;
    otp.transfers[id]!.content = base64Url.encode(List.filled(108, 3)).replaceAll('=', '');
    await tester.pump(const Duration(seconds: 2));
    await tester.pumpAndSettle();
    expect(find.text('收到的内容和实例上的验证码器对不上，没有保存。'), findsOneWidget);
    expect(h.otpWard.root, isNull);

    await tapKey(tester, 'otp-transfer-retry');
    final next = otp.transfers.keys.last;
    await tapKey(tester, 'otp-transfer-cancel');
    // 页面拆掉之后才取消（下一个微任务里发请求）
    await tester.pump(const Duration(milliseconds: 100));
    expect(otp.transfers[next]!.canceled, isTrue);
    expect(h.otpWard.receiving, isNull);
  });

  testWidgets('旧手机：扫新手机的码，看发起的设备再授权；别的实例、别的码不认', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    final ward = h.otpWard;

    Future<void> scanTransfer(String transferId, {String instance = instanceId}) async {
      await tapKey(tester, 'otp-more');
      await tapKey(tester, 'otp-authorize');
      ward.scannedTransfer = OtpWardTransferIds(instanceId: instance, transferId: transferId);
      h.otp.scanner!.foundKind(OtpWardScanKind.transfer);
      await tester.pumpAndSettle();
    }

    // 扫到的是一个账号的码：不认，接着扫
    await tapKey(tester, 'otp-more');
    await tapKey(tester, 'otp-authorize');
    h.otp.scanner!.found((issuer: 'GitLab', name: 'carol', seed: 'GEZDGNBVGY3TQOJQ', digits: 6));
    await tester.pump();
    expect(find.text('这不是换手机的二维码。'), findsOneWidget);
    expect(ward.scanKind, OtpWardScanKind.none);
    await tapKey(tester, 'otp-scan-close');

    // 别的实例上的手机
    await scanTransfer(otp.startTransfer(), instance: '1b4e28ba-0000-4000-8000-000000000000');
    expect(find.text('新手机登录的不是这个实例。'), findsOneWidget);
    await tapKey(tester, 'otp-send-cancel');

    final id = otp.startTransfer();
    await scanTransfer(id);
    expect(find.byKey(const Key('otp-transfer-send')), findsOneWidget);
    expect(find.text('Pixel 9'), findsOneWidget);
    // 授权前先验证是本人：没过就不放
    h.auth.outcomes.add(AuthOutcome.canceled);
    await tapKey(tester, 'otp-send-confirm');
    expect(h.auth.prompts.last, '授权新手机');
    expect(find.text('没有通过验证'), findsOneWidget);
    expect(otp.transfers[id]!.content, isNull);
    expect(find.byKey(const Key('otp-transfer-send')), findsOneWidget);
    await tester.pump(const Duration(seconds: 3));
    await tapKey(tester, 'otp-send-confirm');
    expect(find.byKey(const Key('otp-transfer-send')), findsNothing);
    final content = base64Url.decode(base64Url.normalize(otp.transfers[id]!.content!));
    expect(content.sublist(0, 32), ward.root);

    // 同一个码再扫：已经放进去了，算过期
    await scanTransfer(id);
    expect(find.text('二维码过期了，在新手机上重新生成。'), findsOneWidget);
  });

  testWidgets('旧手机：中转是这台手机自己的会话发起的（own，或者放入时 403）：不让授权，说明原因', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    await tapKey(tester, 'otp-more');
    await tapKey(tester, 'otp-authorize');
    h.otpWard.scannedTransfer = OtpWardTransferIds(instanceId: instanceId, transferId: otp.startTransfer(own: true));
    h.otp.scanner!.foundKind(OtpWardScanKind.transfer);
    await tester.pumpAndSettle();
    expect(find.text('这个码是用这台手机自己的登录发起的，不是新手机的，不能授权。'), findsOneWidget);
    expect(find.byKey(const Key('otp-send-confirm')), findsNothing);

    // 详情里没说（旧的实例），放入时服务端拒绝：同样说明
    await tapKey(tester, 'otp-send-cancel');
    final id = otp.startTransfer(own: true);
    h.server.routes['GET $origin/api/v1/otp/transfers/$id'] = (_, _) => json(200, {
      'id': id,
      'signed_in_at': 1796688000000,
      'created_at': 1796688000000,
      'expires_at': otp.transfers[id]!.expiresAt,
      'ready': false,
    });
    await tapKey(tester, 'otp-more');
    await tapKey(tester, 'otp-authorize');
    h.otpWard.scannedTransfer = OtpWardTransferIds(instanceId: instanceId, transferId: id);
    h.otp.scanner!.foundKind(OtpWardScanKind.transfer);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-send-confirm')), findsOneWidget);
    await tapKey(tester, 'otp-send-confirm');
    expect(find.text('这个码是用这台手机自己的登录发起的，不是新手机的，不能授权。'), findsOneWidget);
    expect(otp.transfers[id]!.content, isNull);
  });

  testWidgets('换手机的码只认相机扫到的：粘贴、从图片认出的说明一下、清掉，不进授权页', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    h.otpWard.scannedTransfer = OtpWardTransferIds(instanceId: instanceId, transferId: otp.startTransfer());
    h.otp.clipboardKind = OtpWardScanKind.transfer;
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-paste');
    expect(find.text('换手机的码要用相机扫。'), findsOneWidget);
    expect(find.byKey(const Key('otp-transfer-send')), findsNothing);
    expect(h.otpWard.scanKind, OtpWardScanKind.none);
    await tester.pump(const Duration(seconds: 3));

    // 从图片认出的也一样
    h.otpWard.imageKinds[9] = OtpWardScanKind.transfer;
    h.otp.nextImage = 9;
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-image');
    expect(find.text('换手机的码要用相机扫。'), findsOneWidget);
    expect(find.byKey(const Key('otp-transfer-send')), findsNothing);
    expect(h.otpWard.scanKind, OtpWardScanKind.none);
  });

  testWidgets('添加账号时扫到换手机的码：去授权页', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    await tapKey(tester, 'otp-add');
    await tapKey(tester, 'otp-add-scan');
    h.otpWard.scannedTransfer = OtpWardTransferIds(instanceId: instanceId, transferId: otp.startTransfer());
    h.otp.scanner!.foundKind(OtpWardScanKind.transfer);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-transfer-send')), findsOneWidget);
    expect(find.byKey(const Key('otp-scan-camera')), findsNothing);
  });
}
