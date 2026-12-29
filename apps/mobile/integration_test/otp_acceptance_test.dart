// 验证码器的验收（M13 阶段 9，docs/17-testing.md 第 9 节「验证码器的验收」）。经 tool/otp_acceptance.py 跑，不单独跑：它起本机的测试实例
// （带 R2，数据放在一个目录里，结束后扫一遍）、夹在中间的恶意服务端（tool/evil_proxy.py）、生成要找的标记
// （tool/otp_markers.py），让 adb 以 root 运行（读 App 进程的内存）。
//
// 走一遍：
// - 启用：恢复密钥的字形序号报给电脑（markers-recovery），核对 3 组；
// - 手动添加一个账号：发行方、账号名由电脑用 adb 打进输入框，种子由测试按字母表序号逐个点 App 自带的键盘，
//   测试自己从不拿着这几样的文字（集成测试和 App 是同一个进程）；再加两个账号 A、B 用来篡改，B 改一次（版本 2）；
//   做一份实例备份（里面有验证码器的密文）；
// - 解锁着读一次进程内存；
// - 恶意服务端：B 换成 A 的密文、塞进一条 A 的密文冒充新条目、B 回滚到版本 1、伪造 A 的彻底删除：App 都不收，
//   各出一条通知，本地的密文、版本不变；
// - 上锁后再读一次进程内存；扫 App 的全部文件和 logcat；
// - 当成新手机（删掉设备槽）用旧手机换：恶意服务端给的中转内容是随机字节、是另一次中转的真内容（重放）：都收不下；
// - 重置验证码器，移除实例。
// 结果：内存、文件、日志里命中了哪个标记、在哪里，打印成 SNINFO；种子、恢复密钥在哪里都不许出现，App 的文件和日志里
// 发行方、账号名也不许出现；内存里的发行方、账号名如实记下（显示时解开的字段在 Dart 的堆里，05 第 8.5 节）。
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:drift/drift.dart' show BooleanExpressionOperators;
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:otpward/otpward.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/core/platform/otp_platform.dart';
import 'package:securenote/domain/instances/instance_api.dart';
import 'package:securenote/domain/instances/instances_controller.dart';
import 'package:securenote/domain/otp/otp_device.dart';
import 'package:securenote/domain/otp/otp_items.dart';
import 'package:securenote/domain/otp/otp_session.dart';
import 'package:securenote/domain/otp/otp_transfer.dart';
import 'package:securenote/domain/otp/otp_ward.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_api/sn_api.dart' show BackupStatus;
import 'package:sn_crypto/sn_crypto.dart' show toBase64Url;
import 'package:sn_store/sn_store.dart';

import 'editor_test.dart' show password, removeInstance, tap;
import 'otp_test.dart' show baseUrl, credential, log, package, present, shot, waitFor, waitForPrompt;
import 'support/otp_qr.dart';

/// Base32 的字母表（RFC 4648）：电脑给的是种子在这里面的序号
const _base32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/// 不许在哪里出现的标记（tool/otp_markers.py 的标签前缀）
bool _secret(String marker) => marker.startsWith('seed') || marker.startsWith('recovery');
bool _named(String marker) => marker == 'issuer' || marker == 'account';
bool _control(String marker) => marker.startsWith('control:');

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy =
      LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('验证码器的验收：明文、内存、恶意服务端', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'run through tool/otp_acceptance.py');
    final temp = await getTemporaryDirectory();
    var queries = 0;

    /// 让电脑做一件事（tool/screens.py 的 SNHOST），等它写回结果。读内存要一两分钟
    Future<Map<String, Object?>> host(String query, [List<String> args = const []]) async {
      final name = 'a${++queries}';
      final file = File('${temp.path}/host/$name.json');
      log('SNHOST $package $name $query ${args.join(' ')}'.trimRight());
      await waitFor(file.existsSync, what: 'host $query', timeout: const Duration(minutes: 6));
      final result = (jsonDecode(file.readAsStringSync()) as Map).cast<String, Object?>();
      file.deleteSync();
      if (result['error'] case final error?) fail('host $query: $error');
      return result;
    }

    /// 让恶意服务端在下一次的响应里动手脚（tool/evil_proxy.py）
    Future<void> evil(String command, Map<String, Object?> body) async {
      final client = HttpClient();
      try {
        final request = await client.postUrl(Uri.parse('$baseUrl/__evil/$command'));
        request.headers.contentType = ContentType.json;
        request.write(jsonEncode(body));
        final response = await request.close();
        await response.drain<void>();
        expect(response.statusCode, 200, reason: 'evil $command (is tool/evil_proxy.py in between?)');
      } finally {
        client.close();
      }
    }

    Future<void> snap(String name) async {
      await tester.pumpAndSettle();
      await Future<void>.delayed(const Duration(milliseconds: 800));
      await shot(name);
    }

    List<Map<String, Object?>> hitsOf(Map<String, Object?> result) => [
      for (final hit in result['hits']! as List<Object?>) (hit! as Map).cast<String, Object?>(),
    ];

    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await waitFor(() => present('login-password'), what: 'login');
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tester.tap(find.byKey(const Key('login-submit')));
    await waitFor(() => present('tab-otp'), what: 'otp tab');
    await tester.pumpAndSettle();
    final container = ProviderScope.containerOf(tester.element(find.byKey(const Key('tabbar'))));
    final api = container.read(instanceApiProvider);
    final ward = container.read(otpWardProvider);
    final db = (await container.read(currentStoreProvider.future))!;

    // ---- 启用。恢复密钥只以字形序号报给电脑，核对时逐个点键
    await tap(tester, find.byKey(const Key('tab-otp')));
    await waitFor(() => present('otp-intro'), what: 'intro (a fresh instance)');
    await tap(tester, find.byKey(const Key('otp-enable')));
    await waitFor(() => present('otp-recovery-key'), what: 'recovery key');
    await tester.pumpAndSettle();
    final glyphs = ward.recoveryGlyphs();
    final indices = [for (var i = 0; i < RecoveryGlyphs.length; i++) glyphs[i]];
    glyphs.dispose();
    await host('markers-recovery', [for (final g in indices) '$g']);
    await tap(tester, find.byKey(const Key('otp-enable-next')));
    for (var round = 0; round < 3; round++) {
      final label = find.byWidgetPredicate(
        (w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('otp-confirm-group-'),
      );
      final group = int.parse((tester.widget(label).key! as ValueKey<String>).value.split('-').last);
      for (var i = 0; i < RecoveryGlyphs.groupLength; i++) {
        await tap(tester, find.byKey(Key('otp-key-${RecoveryGlyphs.alphabet[indices[group * 5 + i]]}')));
      }
    }
    indices.fillRange(0, indices.length, 0);
    await waitFor(() => present('otp-enable-finish'), what: 'finish step');
    await tester.tap(find.byKey(const Key('otp-enable-finish-submit')));
    await waitForPrompt('otp-acc-00-enable-prompt');
    await credential(tester);
    await waitFor(() => present('otp-home'), what: 'home', timeout: const Duration(seconds: 30));
    await tester.pumpAndSettle();
    final otpId = container.read(otpSessionProvider).otpId!;
    final instanceId = container.read(instancesProvider).current!.id;

    // ---- 手动添加标记账号：发行方、账号名由电脑打字，种子逐个点自带键盘
    final seed = [for (final g in (await host('markers'))['seed']! as List<Object?>) g! as int];
    await tap(tester, find.byKey(const Key('otp-add')));
    await tap(tester, find.byKey(const Key('otp-add-manual')));
    for (final (field, marker) in [('otp-field-issuer', 'issuer'), ('otp-field-account', 'account')]) {
      await tester.tap(find.byKey(Key(field)));
      await tester.pumpAndSettle();
      await host('markers-type', [marker]);
      await waitFor(
        () => (tester.widget<EditableText>(
          find.descendant(of: find.byKey(Key(field)), matching: find.byType(EditableText)),
        )).controller.text.isNotEmpty,
        what: 'typed $marker',
      );
    }
    await Future<void>.delayed(const Duration(seconds: 1));
    await tester.pumpAndSettle();
    await tap(tester, find.byKey(const Key('otp-field-secret')));
    if (!present('otp-key-A')) await tap(tester, find.byKey(const Key('otp-field-secret')));
    await waitFor(() => present('otp-key-A'), what: 'in-app keyboard');
    await tester.pumpAndSettle();
    for (final g in seed) {
      await tester.tap(find.byKey(Key('otp-key-${_base32[g]}')));
      await tester.pump();
    }
    seed.fillRange(0, seed.length, 0);
    await tester.pumpAndSettle();
    await tap(tester, find.byKey(const Key('otp-add-submit')));
    await waitFor(() => !present('otp-manual'), what: 'added by hand');
    await tester.pumpAndSettle();
    final markerId = (await db.select(db.otpItems).get()).single.id;
    await host('markers-control', [markerId]);

    // ---- 两个用来篡改的账号（种子写在源码里也无妨，不是标记），B 改一次
    final editor = container.read(otpEditorProvider);
    Future<String> add(String issuer, String name, String secret) {
      for (final unit in secret.codeUnits) {
        OtpWardInput.push(unit);
      }
      return editor.addFromInput(issuer: issuer, accountName: name, settings: const OtpWardSettings(), groupId: '');
    }

    Future<void> synced() async {
      await container.read(syncControllerProvider.notifier).syncNow();
      for (var i = 0; i < 100; i++) {
        final rows = await db.select(db.otpItems).get();
        if (rows.every((row) => !row.dirty)) return;
        await Future<void>.delayed(const Duration(milliseconds: 200));
      }
      fail('items still dirty after sync');
    }

    final a = await add('Tamper A', 'a@example.test', 'JBSWY3DPEHPK3PXP');
    final b = await add('Tamper B', 'b@example.test', 'MFRGGZDFMZTWQ2LK');
    await synced();
    final bFirst = (await db.otpItem(b))!;
    expect(bFirst.version, 1);
    await editor.update(b, const OtpEdit(issuer: 'Tamper B2'));
    await synced();
    final aRow = (await db.otpItem(a))!;
    final bRow = (await db.otpItem(b))!;
    expect(bRow.version, 2);

    // ---- 一份实例备份（备份文件里有验证码器的密文；服务端的扫描要在 R2 里找到条目 id）
    await api((api) => api.backups.startBackup());
    for (var i = 0; ; i++) {
      final list = await api((api) => api.backups.listBackups());
      if (list.backups.isNotEmpty && list.backups.every((backup) => backup.status == BackupStatus.complete)) break;
      if (i > 120) fail('backup did not complete');
      await Future<void>.delayed(const Duration(milliseconds: 500));
    }
    log('SNINFO backup done');

    // ---- 一份真的换手机中转内容（给新手机的另一把临时密钥）：之后让恶意服务端拿它冒充
    OtpWardTransfer.start(instanceId, '0193a4b5-c6d7-7e8f-9a0b-1c2d3e4f5a6d');
    final code = WardQr(OtpWardTransfer.qr());
    expect(scanQrAsFrame(code), scanTransfer);
    code.dispose();
    expect(OtpWardTransfer.scan().instanceId, instanceId);
    final replayed = OtpWardTransfer.send(otpId);

    // ---- 解锁着读一次内存
    await snap('otp-acc-01-unlocked');
    final unlockedMemory = await host('memscan');
    log('SNINFO memscan unlocked: ${jsonEncode(unlockedMemory)}');

    // ---- 恶意服务端
    Future<List<SyncNoticeRow>> notices() =>
        (db.select(db.syncNotices)..where((t) => t.scope.equals(otpScope) & t.seen.equals(false))).get();
    Future<void> expectNotice(String kind, String id) async {
      for (var i = 0; i < 50; i++) {
        if ((await notices()).any((n) => n.kind == kind && n.entityId == id)) return;
        await Future<void>.delayed(const Duration(milliseconds: 200));
      }
      fail('no $kind notice for $id');
    }

    final intruder = '0193a4b5-c6d7-7e8f-9a0b-1c2d3e4f5a6e';
    // 换密文：A 的密文当成 B 的新版本；塞进一条：A 的密文冒充一条新条目
    await evil('changes', {
      'items': [
        {'id': b, 'version': bRow.version + 1, 'data': toBase64Url(aRow.envelope)},
        {'id': intruder, 'version': 1, 'data': toBase64Url(aRow.envelope)},
      ],
    });
    await container.read(syncControllerProvider.notifier).syncNow();
    await expectNotice(OtpNoticeKind.invalid, b);
    await expectNotice(OtpNoticeKind.invalid, intruder);
    expect(await db.otpItem(intruder), isNull);
    // 回滚：B 的版本 1
    await evil('changes', {
      'items': [
        {'id': b, 'version': 1, 'data': toBase64Url(bFirst.envelope)},
      ],
    });
    await container.read(syncControllerProvider.notifier).syncNow();
    await expectNotice(OtpNoticeKind.rollback, b);
    // 伪造删除：A 的墓碑
    await evil('changes', {
      'deleted': [
        {'id': a},
      ],
    });
    await container.read(syncControllerProvider.notifier).syncNow();
    await expectNotice(OtpNoticeKind.serverDeleted, a);
    // 本地的不变，验证码照算
    for (final before in [aRow, bRow]) {
      final now = (await db.otpItem(before.id))!;
      expect(now.version, before.version, reason: before.id);
      expect(now.envelope, orderedEquals(before.envelope), reason: before.id);
      expect(OtpWardItems.code(otpId, now.id, now.version, now.envelope, 59).text, hasLength(6));
    }
    await snap('otp-acc-02-notices');
    log('SNINFO tamper: swap, inject, rollback, forged delete all refused');

    // ---- 上锁后再读一次内存；App 的文件、日志
    await tap(tester, find.byKey(const Key('otp-lock')));
    await waitFor(() => present('otp-unlock'), what: 'locked');
    await tester.pumpAndSettle();
    expect(OtpWard.status().rootLoaded, isFalse);
    final lockedMemory = await host('memscan');
    log('SNINFO memscan locked: ${jsonEncode(lockedMemory)}');
    final files = await host('scan', ['@']);
    log('SNINFO files: ${jsonEncode(files)}');
    final logcat = await host('logcat', ['@']);
    log('SNINFO logcat: ${jsonEncode(logcat)}');

    // ---- 当成新手机，用旧手机换：恶意服务端给的中转内容收不下
    await dropOtpDevice(container.read(instanceSecretsProvider), container.read(otpPlatformProvider), instanceId);
    container.invalidate(otpSessionProvider);
    await waitFor(() => present('otp-no-device'), what: 'no device');
    await tester.pumpAndSettle();
    final random = Random.secure();
    for (final (name, content) in [
      ('random', Uint8List.fromList([for (var i = 0; i < OtpWardTransfer.contentLength; i++) random.nextInt(256)])),
      ('replayed', replayed),
    ]) {
      if (present('otp-transfer-retry')) {
        await tap(tester, find.byKey(const Key('otp-transfer-retry')));
      } else {
        await tap(tester, find.byKey(const Key('otp-no-device-transfer')));
      }
      await waitFor(() => present('otp-transfer-qr'), what: 'transfer code');
      await evil('take', {'content': toBase64Url(content)});
      await container.read(otpTransferReceiveProvider.notifier).checkNow();
      await waitFor(() => present('otp-transfer-error'), what: 'forged transfer refused ($name)');
      expect(container.read(otpTransferReceiveProvider).error, OtpReceiveError.mismatch);
      expect(OtpWard.status().rootLoaded, isFalse);
      await snap('otp-acc-03-transfer-$name');
    }
    log('SNINFO tamper: forged transfer (random, replayed) refused');
    await tap(tester, find.byKey(const Key('otp-transfer-cancel')));
    await waitFor(() => present('otp-no-device'), what: 'back to no device');

    // ---- 判定
    for (final (label, result) in [('unlocked', unlockedMemory), ('locked', lockedMemory)]) {
      final hits = hitsOf(result);
      expect(hits.where((h) => _secret(h['marker']! as String)), isEmpty, reason: 'memory ($label): $hits');
      expect(hits.any((h) => _control(h['marker']! as String)), isTrue, reason: 'memory ($label) read nothing');
    }
    final fileHits = hitsOf(files);
    expect(
      fileHits.where((h) => _secret(h['marker']! as String) || _named(h['marker']! as String)),
      isEmpty,
      reason: 'files: $fileHits',
    );
    // 本地库是加密的（D44），条目 id 也找不到：对照改成确实读到了文件
    expect(files['files']! as int, greaterThan(10), reason: 'files read nothing');
    final logHits = hitsOf(logcat);
    expect(
      logHits.where((h) => _secret(h['marker']! as String) || _named(h['marker']! as String)),
      isEmpty,
      reason: 'logcat: $logHits',
    );

    // ---- 重置验证码器，移除实例
    await tap(tester, find.byKey(const Key('otp-reset')));
    await tap(tester, find.byKey(const Key('otp-reset-confirm')));
    await waitFor(() => present('reauth-dialog') || present('otp-intro'), what: 'reset');
    if (present('reauth-dialog')) {
      await tester.enterText(find.byKey(const Key('reauth-password')), password);
      await tap(tester, find.byKey(const Key('reauth-submit')));
    }
    await waitFor(() => present('otp-intro'), what: 'reset done');
    await tester.pumpAndSettle();
    await tap(tester, find.byKey(const Key('tab-notes')));
    await removeInstance(tester);
  });
}
