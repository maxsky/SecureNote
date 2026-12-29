// 换恢复密钥（M13 阶段 8，docs/06-crypto-spec.md 第 9.10 节）：两个选项，显示新的恢复密钥、核对 3 组，在服务端一次换上
// （全部条目版本加 1、标成建议重新绑定），本机换上新的根密钥、用验证框存好，删掉实例备份（再次验证主密码）。
// 别的手机正好改了（409 items_changed）就用同一套新密钥再来；还没在服务端换之前离开就放弃。
import 'dart:convert';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/otp_platform.dart';
import 'package:securenote/domain/otp/otp_items.dart';
import 'package:securenote/domain/otp/otp_session.dart';
import 'package:securenote/domain/otp/otp_ward.dart';
import 'package:sn_store/sn_store.dart' show OtpStore;

import 'support/app_harness.dart';
import 'support/fake_instance.dart';
import 'support/fake_otp.dart';
import 'support/library_helpers.dart';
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

  /// 「更多」→ 换恢复密钥，按选项开始，看完新的恢复密钥、核对 3 组，停在最后一步
  Future<void> throughKey(WidgetTester tester, {bool deleteBackups = false, bool markRebind = false}) async {
    await tapKey(tester, 'otp-more');
    await tapKey(tester, 'otp-rekey');
    expect(find.byKey(const Key('otp-rekey-options')), findsOneWidget);
    // 先换密钥、再重新绑定（选项页和完成页都写）
    expect(find.byKey(const Key('otp-rekey-order')), findsOneWidget);
    if (deleteBackups) await tapKey(tester, 'otp-rekey-delete-backups');
    if (markRebind) await tapKey(tester, 'otp-rekey-mark-rebind');
    await tapKey(tester, 'otp-rekey-start');
    expect(find.byKey(const Key('otp-rekey-show')), findsOneWidget);
    expect(find.byKey(const Key('otp-recovery-key')), findsOneWidget);
    await tapKey(tester, 'otp-rekey-next');
    for (var i = 0; i < 3; i++) {
      final label = find.byWidgetPredicate(
        (w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('otp-confirm-group-'),
      );
      final group = int.parse((tester.widget(label).key! as ValueKey<String>).value.split('-').last);
      await typeGroup(tester, fakeGroup(group));
    }
    expect(find.byKey(const Key('otp-rekey-finish')), findsOneWidget);
  }

  testWidgets('换恢复密钥：全部条目在服务端一次换上、标成建议重新绑定；本机换上新钥匙、存好；删掉实例备份', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    final account = await addAccount(h, 'GitLab', 'GEZDGNBVGY3TQOJQ');
    final group = await h.container.read(otpEditorProvider).addGroup('Work');
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    final oldRoot = h.otpWard.root;
    otp.backups = 3;
    otp.reauthRequired = true;

    await throughKey(tester, deleteBackups: true, markRebind: true);
    // 换好之后删备份要再次验证主密码：验证框弹出来时下面还在转圈，不能等「静止」
    await tester.tap(find.byKey(const Key('otp-rekey-commit')));
    for (var i = 0; i < 50 && find.byKey(const Key('reauth-password')).evaluate().isEmpty; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    await tester.enterText(find.byKey(const Key('reauth-password')), 'correct horse');
    await tapKey(tester, 'reauth-submit');
    expect(find.byKey(const Key('otp-rekey-done')), findsOneWidget);
    expect(find.byKey(const Key('otp-rekey-done-order')), findsOneWidget);
    expect(find.byKey(const Key('otp-rekey-rebind')), findsOneWidget);
    expect(find.text('删除了 3 份实例备份。'), findsOneWidget);
    expect(otp.backups, 0);

    final commit = otp.rekeyCommits.single;
    // 新的根密钥给新的恢复密钥槽的签名
    final newSlot = base64Url.decode(base64Url.normalize(commit['recovery_slot']! as String));
    final otpId = h.container.read(otpSessionProvider).otpId!;
    expect(
      commit['recovery_slot_signature'],
      base64Url
          .encode(FakeOtpWard.slotSignature(FakeOtpWard.publicOf(h.otpWard.root!), otpId, newSlot))
          .replaceAll('=', ''),
    );
    final items = {for (final item in (commit['items']! as List).cast<Map<String, Object?>>()) item['id']: item};
    expect(items.keys, unorderedEquals([account, group]));
    expect(items[account]!['version'], 2);
    // 本机：新的根密钥，设备槽里换上新的恢复密钥槽
    expect(h.otpWard.root, isNot(oldRoot));
    final slot = jsonDecode(h.secrets.values['instance.$instanceId.otp_device']!) as Map<String, Object?>;
    expect(slot['recovery_slot'], otp.recoverySlot);
    expect(h.otp.keys.values.single, h.otpWard.root);
    expect(h.otpWard.holdingRecovery, isFalse);

    // 列表（盖着的时候不刷新）：新的密文，标着建议重新绑定
    await tapKey(tester, 'otp-rekey-close');
    expect(h.container.read(otpListingProvider).byId[account]!.version, 2);
    expect(find.byKey(Key('otp-rebind-$account')), findsOneWidget);
  });

  testWidgets('别的手机正好改了：拉回变化、用同一套新密钥再来，不用换恢复密钥', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    await addAccount(h, 'GitLab', 'GEZDGNBVGY3TQOJQ');
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    otp.rekeyConflicts = 1;
    await throughKey(tester);
    await tapKey(tester, 'otp-rekey-commit');
    expect(find.byKey(const Key('otp-rekey-done')), findsOneWidget);
    expect(h.otpWard.rekeyResets, 1);
    expect(otp.rekeysCanceled, 1);
    expect(otp.rekeyCommits, hasLength(1));
    // 没选删备份、没选标记：顺序照样写
    expect(find.byKey(const Key('otp-rekey-rebind')), findsNothing);
    expect(find.byKey(const Key('otp-rekey-done-order')), findsOneWidget);
  });

  testWidgets('一直对不上：回到最后一步说明，新的恢复密钥还是这一个', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    otp.rekeyConflicts = 9;
    await throughKey(tester);
    await tapKey(tester, 'otp-rekey-commit');
    expect(find.text('别的手机正在改动，稍后再试。'), findsOneWidget);
    expect(find.byKey(const Key('otp-rekey-finish')), findsOneWidget);
    expect(h.otpWard.holdingRecovery, isTrue);
    otp.rekeyConflicts = 0;
    await tapKey(tester, 'otp-rekey-commit');
    expect(find.byKey(const Key('otp-rekey-done')), findsOneWidget);
  });

  testWidgets('提交后响应丢了：问服务端登记的公钥，已经是新的就当作换好了，本机换上那一次暂存的', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    final account = await addAccount(h, 'GitLab', 'GEZDGNBVGY3TQOJQ');
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    await throughKey(tester);
    otp.rekeyResponseLost = true;
    await tapKey(tester, 'otp-rekey-commit');
    expect(find.byKey(const Key('otp-rekey-done')), findsOneWidget);
    expect(otp.rekeyCommits, hasLength(1));
    final staged = (otp.rekeyCommits.single['items']! as List).cast<Map<String, Object?>>().single;
    final row = (await storeOf(h).otpItem(account))!;
    expect((row.version, row.base, row.dirty), (2, 2, false));
    expect(base64Url.encode(row.envelope).replaceAll('=', ''), staged['data']);
    expect(h.otp.keys.values.single, h.otpWard.root);
  });

  testWidgets('提交后响应丢了、当时也问不到：回到最后一步；再点提交时先问，换好了就不再提交', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    await addAccount(h, 'GitLab', 'GEZDGNBVGY3TQOJQ');
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    await throughKey(tester);
    otp.rekeyResponseLost = true;
    final status = h.server.routes.remove('GET $origin/api/v1/otp')!;
    await tapKey(tester, 'otp-rekey-commit');
    expect(find.byKey(const Key('otp-rekey-finish')), findsOneWidget);
    expect(find.textContaining('连接服务器失败'), findsOneWidget);
    h.server.routes['GET $origin/api/v1/otp'] = status;
    await tapKey(tester, 'otp-rekey-commit');
    expect(find.byKey(const Key('otp-rekey-done')), findsOneWidget);
    expect(otp.rekeyCommits, hasLength(1));
    expect(h.otp.keys.values.single, h.otpWard.root);
  });

  testWidgets('还没提交就连不上：回到最后一步，再点提交重新加密一遍再来', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    await addAccount(h, 'GitLab', 'GEZDGNBVGY3TQOJQ');
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    await throughKey(tester);
    final challenge = h.server.routes.remove('GET $origin/api/v1/otp/challenge')!;
    await tapKey(tester, 'otp-rekey-commit');
    expect(find.byKey(const Key('otp-rekey-finish')), findsOneWidget);
    h.server.routes['GET $origin/api/v1/otp/challenge'] = challenge;
    await tapKey(tester, 'otp-rekey-commit');
    expect(find.byKey(const Key('otp-rekey-done')), findsOneWidget);
    expect(otp.rekeyCommits, hasLength(1));
    expect(h.otpWard.rekeyResets, 1);
  });

  testWidgets('暂存时条目超过实例的上限、库满了：停下说明，不重试，暂存的取消掉', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    await addAccount(h, 'GitLab', 'GEZDGNBVGY3TQOJQ');
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    await throughKey(tester);
    for (final (status, code, text) in [
      (409, 'too_many_items', '条目超过了实例的上限，没有换。'),
      (507, 'database_full', '实例的数据库满了，没有换。'),
    ]) {
      // 下一次开始的换密钥，暂存时服务端拒绝
      final begin = h.server.routes['POST $origin/api/v1/otp/rekeys']!;
      h.server.routes['POST $origin/api/v1/otp/rekeys'] = (request, body) {
        final response = begin(request, body);
        final id = 'eeee0000-0000-4000-8000-${otp.rekeyCount.toString().padLeft(12, '0')}';
        h.server.routes['POST $origin/api/v1/otp/rekeys/$id/items'] = (_, _) => apiError(status, code);
        return response;
      };
      final canceled = otp.rekeysCanceled;
      await tapKey(tester, 'otp-rekey-commit');
      expect(find.text(text), findsOneWidget);
      expect(find.byKey(const Key('otp-rekey-finish')), findsOneWidget);
      expect(otp.rekeyCommits, isEmpty);
      await tester.pump(const Duration(milliseconds: 100));
      expect(otp.rekeysCanceled, canceled + 1);
      h.server.routes['POST $origin/api/v1/otp/rekeys'] = begin;
    }
    // 之后照常能换
    await tapKey(tester, 'otp-rekey-commit');
    expect(find.byKey(const Key('otp-rekey-done')), findsOneWidget);
  });

  testWidgets('验证框取消了：服务端已经换好，点「保存到这台手机」再来', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    await throughKey(tester);
    h.otp.outcomes.add(OtpKeyError.canceled);
    await tapKey(tester, 'otp-rekey-commit');
    expect(find.byKey(const Key('otp-rekey-unsaved')), findsOneWidget);
    await tapKey(tester, 'otp-rekey-seal');
    expect(find.byKey(const Key('otp-rekey-done')), findsOneWidget);
    expect(h.otp.keys.values.single, h.otpWard.root);
  });

  testWidgets('还没在服务端换就离开：确认后放弃，旧钥匙照旧', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    final oldRoot = h.otpWard.root;
    await throughKey(tester);
    await tapKey(tester, 'otp-rekey-cancel');
    expect(find.text('放弃更换？'), findsOneWidget);
    await tapKey(tester, 'otp-rekey-abandon');
    expect(find.byKey(const Key('otp-rekey-page')), findsNothing);
    expect(otp.rekeyCommits, isEmpty);
    expect(h.otpWard.root, oldRoot);
    expect(h.otpWard.holdingRecovery, isFalse);
    expect(h.container.read(otpSessionProvider).phase, OtpPhase.unlocked);
  });

  testWidgets('标了建议重新绑定：编辑页提示，「更换密钥」手动输入新的种子，确认后换上，标记去掉', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final account = await addAccount(h, 'GitLab', 'GEZDGNBVGY3TQOJQ');
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    await throughKey(tester, markRebind: true);
    await tapKey(tester, 'otp-rekey-commit');
    await tapKey(tester, 'otp-rekey-close');
    expect(find.byKey(Key('otp-rebind-$account')), findsOneWidget);

    await tester.longPress(find.text('GitLab'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-item-rebind')), findsOneWidget);
    await tapKey(tester, 'otp-item-replace');
    await tapKey(tester, 'otp-replace-manual');
    expect(find.text('输入网站给的新密钥。名字和分组不变，「建议重新绑定」的标记会去掉。'), findsOneWidget);
    // 换种子时没有名字、分组那几行
    expect(find.byKey(const Key('otp-field-issuer')), findsNothing);
    for (final key in 'JBSWY3DPEHPK3PXP'.split('')) {
      await tester.tap(find.byKey(Key('otp-key-$key')));
      await tester.pump();
    }
    await tapKey(tester, 'otp-add-submit');
    expect(find.text('更换密钥？'), findsOneWidget);
    await tapKey(tester, 'otp-replace-confirm');
    expect(find.text('密钥已更换'), findsOneWidget);
    expect(h.otpWard.seeds[account], 'JBSWY3DPEHPK3PXP');
    expect(find.byKey(const Key('otp-item-rebind')), findsNothing);
    final details = h.container.read(otpDetailsProvider(account))!;
    expect((details.issuer, details.needsRebind), ('GitLab', false));
  });

  testWidgets('「更换密钥」扫码：只认一个账号的链接，确认时写出二维码里是谁', (tester) async {
    final (h, _) = await pumpOtp(tester);
    await enable(tester, h);
    final account = await addAccount(h, 'GitLab', 'GEZDGNBVGY3TQOJQ');
    await tester.pumpAndSettle();
    await tester.longPress(find.text('GitLab'));
    await tester.pumpAndSettle();
    await tapKey(tester, 'otp-item-replace');
    await tapKey(tester, 'otp-replace-scan');
    expect(find.text('扫网站给的新二维码'), findsOneWidget);
    h.otp.scanner!.foundKind(OtpWardScanKind.migration);
    await tester.pump();
    expect(find.text('这不是一个账号的二维码。'), findsOneWidget);
    expect(h.otpWard.scanKind, OtpWardScanKind.none);
    h.otp.scanner!.found((issuer: 'GitLab', name: 'carol@new', seed: 'MFRGGZDFMZTWQ2LK', digits: 6));
    await tester.pumpAndSettle();
    expect(find.text('二维码里是：GitLab · carol@new\n换好后旧的密钥不能再用。先确认网站上已经换成了新的。'), findsOneWidget);
    await tapKey(tester, 'otp-replace-confirm');
    expect(h.otpWard.seeds[account], 'MFRGGZDFMZTWQ2LK');
    // 名字不跟着二维码改
    expect(h.container.read(otpDetailsProvider(account))?.accountName, 'GitLab@example.com');

    // 取消确认：扫到的清掉，种子不变
    await tapKey(tester, 'otp-item-replace');
    h.otp.clipboardLink = (issuer: 'GitLab', name: 'x', seed: 'JBSWY3DPEHPK3PXP', digits: 6);
    await tapKey(tester, 'otp-replace-paste');
    await tester.tap(find.text('取消').last);
    await tester.pumpAndSettle();
    expect(h.otpWard.scanKind, OtpWardScanKind.none);
    expect(h.otpWard.seeds[account], 'MFRGGZDFMZTWQ2LK');
  });

  testWidgets('别的手机换过恢复密钥：设备槽记着的公钥对不上，不弹验证框就说明', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    await tapKey(tester, 'otp-lock');
    // 另一台手机换上了新的根密钥
    otp.info = {...otp.info!, 'root_public_key': base64Url.encode(List.filled(32, 5)).replaceAll('=', '')};
    final prompts = h.otp.prompts.length;
    h.container.invalidate(otpSessionProvider);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('otp-no-device')), findsOneWidget);
    expect(find.textContaining('验证码器在别的手机上换过恢复密钥'), findsOneWidget);
    expect(h.otp.prompts.length, prompts);
  });

  testWidgets('别的手机换过恢复密钥（旧的设备槽没记公钥）：解开之后对不上，同样说明', (tester) async {
    final (h, otp) = await pumpOtp(tester);
    await enable(tester, h);
    await tapKey(tester, 'otp-lock');
    final key = 'instance.$instanceId.otp_device';
    final slot = jsonDecode(h.secrets.values[key]!) as Map<String, Object?>..remove('root_public_key');
    h.secrets.values[key] = jsonEncode(slot);
    otp.info = {...otp.info!, 'root_public_key': base64Url.encode(List.filled(32, 5)).replaceAll('=', '')};
    h.container.invalidate(otpSessionProvider);
    await tester.pumpAndSettle();
    if (find.byKey(const Key('otp-unlock')).evaluate().isNotEmpty) await tapKey(tester, 'otp-unlock-submit');
    expect(find.byKey(const Key('otp-no-device')), findsOneWidget);
    expect(find.textContaining('验证码器在别的手机上换过恢复密钥'), findsOneWidget);
    expect(find.textContaining('停用后又重新启用'), findsNothing);
  });
}
