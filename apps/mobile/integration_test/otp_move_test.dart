// 验证码器的导入导出、换手机、恢复、换恢复密钥（M13 阶段 8）在模拟器上对本机起的实例跑，用真的 OTPWard 和 Keystore：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --port 8791 --out build/screens/otp-stage8 -- \
//     flutter test integration_test/otp_move_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// 模拟器的要求、参数和 otp_test.dart 一样。系统的文件选择器换成了直接读写临时目录里的文件（[_FilePlatform]，文件描述符
// 照样交给 OTPWard）；Keystore、剪贴板、OTPWard 都是真的。
//
// 走一遍：
// - 启用，加几个账号（一个分组「工作」），同步上去；
// - 导出：加密备份（文件里是恢复密钥槽和全部密文）、明文链接（先确认）、逐个看二维码；每样都先验证身份（安全审查 A-4）；
// - 换恢复密钥：两个选项都开，显示、核对新的恢复密钥，在服务端换上（全部条目版本加 1、标成建议重新绑定），
//   验证框存好，删实例备份（要的话再次验证主密码）；验证码不变；一个账号「更换密钥」（粘贴新链接），标记去掉；
// - 导入：Aegis 的加密备份（输错密码再输对；重复的、HOTP、Steam 跳过，分组并入「工作」），自己的加密备份要换之前的
//   恢复密钥（除了换过种子的那个都算重复）；
// - 授权新手机（旧手机这一边）：另开一个 App 会话（经接口用主密码登录）扮演新手机在服务端发起中转（同一个会话发起的
//   服务端不让放入，安全审查 A-3），OTPWard 画出换手机的码，当成相机画面扫进去，验证身份、确认后放进中转，新手机那个会话取走；
//   这台手机自己的会话发起的：授权页说明原因，不让授权；
// - 当成新手机（删掉设备槽）：显示换手机的码（扫得出来）；用新的恢复密钥找回，验证框存好，根密钥和服务端登记的一样。
// 两台手机之间真的换（新手机收下旧手机放进来的）留到阶段 9 真机走查；这里的收下由部件测试和 OTPWard 的测试管。
import 'dart:convert';
import 'dart:ffi';
import 'dart:io';

import 'package:ffi/ffi.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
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
import 'package:securenote/main.dart' show runSecureNote;
import 'package:sn_api/sn_api.dart' show ApiClient, ClientKind, LoginRequest;
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_crypto/sn_crypto.dart' show fromBase64Url;
import 'package:sn_store/sn_store.dart';

import 'editor_test.dart' show password, removeInstance, tap;
import 'otp_test.dart' show baseUrl, credential, lifecycle, log, present, shot, waitFor, waitForPrompt;
import 'support/otp_qr.dart';
import 'support/otp_samples.dart';

final _open = DynamicLibrary.process()
    .lookupFunction<Int32 Function(Pointer<Utf8>, Int32, Int32), int Function(Pointer<Utf8>, int, int)>('open');

/// Linux 的 O_WRONLY | O_CREAT | O_TRUNC
const _writeFlags = 0x241;

/// 系统的文件选择器换成临时目录里的文件：新建的写到 [dir] 下同名的文件，选来导入的是 [nextOpen]
class _FilePlatform extends ChannelOtpPlatform {
  _FilePlatform(this.dir);

  final Directory dir;
  File? nextOpen;
  File? _opened;
  File? created;

  int _fd(File file, int flags) => using((arena) {
    final fd = _open(file.path.toNativeUtf8(allocator: arena), flags, 384);
    if (fd < 0) throw StateError('cannot open ${file.path}');
    return fd;
  });

  @override
  Future<int?> createDocument(String name, {String mime = 'text/plain'}) async {
    final file = created = File('${dir.path}/$name');
    return _fd(file, _writeFlags);
  }

  @override
  Future<void> deleteCreatedDocument() async {
    if (created case final file? when file.existsSync()) file.deleteSync();
  }

  @override
  Future<int?> openDocument() async {
    final file = _opened = nextOpen;
    return file == null ? null : _fd(file, 0);
  }

  @override
  Future<int?> reopenDocument() async {
    final file = _opened;
    return file == null ? null : _fd(file, 0);
  }
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy =
      LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('验证码器：导出、换恢复密钥、导入、授权新手机、在新手机上找回', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final temp = await getTemporaryDirectory();
    final files = Directory('${temp.path}/otp-move');
    if (files.existsSync()) files.deleteSync(recursive: true);
    files.createSync(recursive: true);
    final platform = _FilePlatform(files);

    await runSecureNote(overrides: [otpPlatformProvider.overrideWithValue(platform)]);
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

    /// 等页面切换的动画做完再截（截屏的是电脑，看到这一行马上截）
    Future<void> snap(String name) async {
      await tester.pumpAndSettle();
      await Future<void>.delayed(const Duration(milliseconds: 800));
      await shot(name);
    }

    String keyText() {
      final glyphs = ward.recoveryGlyphs();
      try {
        return [for (var i = 0; i < RecoveryGlyphs.length; i++) RecoveryGlyphs.alphabet[glyphs[i]]].join();
      } finally {
        glyphs.dispose();
      }
    }

    Future<void> confirmGroups(String key) async {
      for (var round = 0; round < 3; round++) {
        final label = find.byWidgetPredicate(
          (w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('otp-confirm-group-'),
        );
        final group = int.parse((tester.widget(label).key! as ValueKey<String>).value.split('-').last);
        for (var i = 0; i < 5; i++) {
          await tap(tester, find.byKey(Key('otp-key-${key[group * 5 + i]}')));
        }
      }
    }

    Future<void> typeKey(String key) async {
      for (final char in key.split('')) {
        await tester.tap(find.byKey(Key('otp-key-$char')));
        await tester.pump();
      }
      await tester.pumpAndSettle();
    }

    // ---- 启用（和 otp_test.dart 一样），记下第一个恢复密钥。上一次跑到一半留下的先重置掉（再次验证主密码）
    await tap(tester, find.byKey(const Key('tab-otp')));
    await waitFor(() => present('otp-intro') || present('otp-no-device'), what: 'otp state');
    await tester.pumpAndSettle();
    if (present('otp-no-device')) {
      await tap(tester, find.byKey(const Key('otp-reset')));
      await tap(tester, find.byKey(const Key('otp-reset-confirm')));
      await waitFor(() => present('reauth-dialog') || present('otp-intro'), what: 'reset');
      if (present('reauth-dialog')) {
        await tester.enterText(find.byKey(const Key('reauth-password')), password);
        await tap(tester, find.byKey(const Key('reauth-submit')));
      }
      await waitFor(() => present('otp-intro'), what: 'reset done');
      await tester.pumpAndSettle();
    }
    await tap(tester, find.byKey(const Key('otp-enable')));
    await waitFor(() => present('otp-recovery-key'), what: 'recovery key');
    await tester.pumpAndSettle();
    final firstKey = keyText();
    await tap(tester, find.byKey(const Key('otp-enable-next')));
    await confirmGroups(firstKey);
    await waitFor(() => present('otp-enable-finish'), what: 'finish step');
    await tester.tap(find.byKey(const Key('otp-enable-finish-submit')));
    await waitForPrompt('otp8-00-enable-prompt');
    await credential(tester);
    await waitFor(() => present('otp-home'), what: 'home', timeout: const Duration(seconds: 30));
    await tester.pumpAndSettle();
    final otpId = container.read(otpSessionProvider).otpId!;
    final instanceId = container.read(instancesProvider).current!.id;

    // ---- 几个账号，同步上去
    final editor = container.read(otpEditorProvider);
    Future<String> add(String issuer, String name, String seed, {String group = ''}) {
      for (final unit in seed.codeUnits) {
        OtpWardInput.push(unit);
      }
      return editor.addFromInput(issuer: issuer, accountName: name, settings: const OtpWardSettings(), groupId: group);
    }

    final work = await editor.addGroup('工作');
    final github = await add('GitHub', 'alice', 'JBSWY3DPEHPK3PXP', group: work);
    final microsoft = await add('Microsoft', 'alice@example.com', 'MFRGGZDFMZTWQ2LK', group: work);
    await add('GitLab', 'alice', 'GEZDGNBVGY3TQOJQGEZA');
    await add('Epic Games', 'alice_games', 'JBSWY3DPEHPK3PXQ');
    final db = (await container.read(currentStoreProvider.future))!;
    await container.read(syncControllerProvider.notifier).syncNow();
    for (var i = 0; i < 100 && (await db.otpItemList()).any((row) => row.dirty); i++) {
      await Future<void>.delayed(const Duration(milliseconds: 200));
    }
    expect((await db.otpItemList()).where((row) => row.dirty), isEmpty);
    await tester.pumpAndSettle();
    String codeOf(String id) {
      final entry = container.read(otpListingProvider).byId[id]!;
      return OtpWardItems.code(otpId, id, entry.version, entry.envelope, 59).text;
    }

    final githubCode = codeOf(github);

    // ---- 「更多」、导出页
    await tap(tester, find.byKey(const Key('otp-more')));
    await snap('otp8-01-more');
    await tap(tester, find.byKey(const Key('otp-export')));
    await snap('otp8-02-export');

    /// 导出、显示二维码、授权新手机之前的验证框（安全审查 A-4）：按手指或输 PIN
    Future<void> verifyOwner(String name) async {
      await waitForPrompt(name);
      await credential(tester);
    }

    // 加密备份：恢复密钥槽和全部密文（4 个账号、1 个分组）
    await tester.tap(find.byKey(const Key('otp-export-backup')));
    await verifyOwner('otp8-03a-export-prompt');
    await waitFor(() => platform.created?.existsSync() ?? false, what: 'backup written');
    await tester.pumpAndSettle();
    await snap('otp8-03-exported');
    final backupFile = platform.created!;
    final backup = jsonDecode(backupFile.readAsStringSync()) as Map<String, Object?>;
    expect((backup['format'], backup['otp_id']), ('securenote-otp-backup', otpId));
    expect(backup['items'], hasLength(5));
    expect(fromBase64Url(backup['recovery_slot']! as String), hasLength(76));

    // 明文链接：先确认
    await tap(tester, find.byKey(const Key('otp-export-links')));
    await snap('otp8-04-plain-confirm');
    await tester.tap(find.byKey(const Key('otp-plain-confirm')));
    await verifyOwner('otp8-04a-plain-prompt');
    await waitFor(() => platform.created?.path.endsWith('.txt') ?? false, what: 'links written');
    final links = platform.created!.readAsLinesSync().where((line) => line.isNotEmpty).toList();
    expect(links, hasLength(4));
    expect(links, everyElement(startsWith('otpauth://totp/')));
    platform.created!.deleteSync();

    // 逐个看二维码
    await tap(tester, find.byKey(const Key('otp-export-qr')));
    await tester.tap(find.byKey(const Key('otp-plain-confirm')));
    await verifyOwner('otp8-05a-qr-prompt');
    await waitFor(() => present('otp-qr-page'), what: 'qr page');
    await tester.pumpAndSettle();
    await snap('otp8-05-qr');
    await tap(tester, find.byKey(const Key('otp-qr-next')));
    await tap(tester, find.byKey(const Key('otp-qr-close')));
    Navigator.of(tester.element(find.byKey(const Key('otp-export-page')))).pop();
    await tester.pumpAndSettle();

    // ---- 换恢复密钥：两个选项都开
    await tap(tester, find.byKey(const Key('otp-more')));
    await tap(tester, find.byKey(const Key('otp-rekey')));
    await snap('otp8-06-rekey-options');
    await tap(tester, find.byKey(const Key('otp-rekey-delete-backups')));
    await tap(tester, find.byKey(const Key('otp-rekey-mark-rebind')));
    await snap('otp8-07-rekey-options-on');
    final oldPublic = (await api((api) => api.otp.getOtp())).otp!.rootPublicKey;
    await tester.tap(find.byKey(const Key('otp-rekey-start')));
    await waitFor(() => present('otp-rekey-show'), what: 'new recovery key');
    await tester.pumpAndSettle();
    await snap('otp8-08-rekey-key');
    final newKey = keyText();
    expect(newKey, isNot(firstKey));
    await tap(tester, find.byKey(const Key('otp-rekey-next')));
    await confirmGroups(newKey);
    await waitFor(() => present('otp-rekey-finish'), what: 'rekey finish step');
    await tester.pumpAndSettle();
    await snap('otp8-09-rekey-finish');
    await tester.tap(find.byKey(const Key('otp-rekey-commit')));
    await waitForPrompt('otp8-10-rekey-prompt');
    await credential(tester);
    await waitFor(() => present('reauth-dialog') || present('otp-rekey-done'), what: 'rekey done');
    if (present('reauth-dialog')) {
      await tester.enterText(find.byKey(const Key('reauth-password')), password);
      await tap(tester, find.byKey(const Key('reauth-submit')));
      await waitFor(() => present('otp-rekey-done'), what: 'backups deleted');
    }
    await tester.pumpAndSettle();
    await snap('otp8-11-rekey-done');
    final rekeyed = (await api((api) => api.otp.getOtp())).otp!;
    expect(rekeyed.rootPublicKey, isNot(oldPublic));
    expect(rekeyed.rekeyedAt, isNotNull);
    expect(OtpWardKeys.rootSignPublicKey(), fromBase64Url(rekeyed.rootPublicKey));
    await tap(tester, find.byKey(const Key('otp-rekey-close')));
    // 种子没变：验证码一样；版本加了 1，标着建议重新绑定
    expect(codeOf(github), githubCode);
    expect(container.read(otpListingProvider).byId[github]!.version, 2);
    expect(container.read(otpDetailsProvider(github))?.needsRebind, isTrue);
    await waitFor(() => present('otp-rebind-$github'), what: 'rebind mark');
    await tester.pumpAndSettle();
    await snap('otp8-12-rebind');

    // ---- 到网站换好之后「更换密钥」：粘贴新的链接（真的剪贴板，Kotlin 交给 OTPWard），名字不变、标记去掉
    final microsoftCode = codeOf(microsoft);
    await tester.longPress(find.text('Microsoft'));
    await tester.pumpAndSettle();
    await snap('otp8-12b-item-rebind');
    await Clipboard.setData(
      const ClipboardData(text: 'otpauth://totp/Microsoft:alice@new?secret=MFRGGZDFMZTWQ2LKNNWG23TP&issuer=Microsoft'),
    );
    await tap(tester, find.byKey(const Key('otp-item-replace')));
    await snap('otp8-12c-replace-sheet');
    await tap(tester, find.byKey(const Key('otp-replace-paste')));
    await waitFor(() => present('otp-replace-confirm'), what: 'replace confirm');
    await snap('otp8-12d-replace-confirm');
    await tap(tester, find.byKey(const Key('otp-replace-confirm')));
    await waitFor(() => !present('otp-item-rebind'), what: 'mark gone');
    expect(container.read(otpDetailsProvider(microsoft))?.needsRebind, isFalse);
    expect(container.read(otpDetailsProvider(microsoft))?.accountName, 'alice@example.com');
    expect(codeOf(microsoft), isNot(microsoftCode));
    // 粘贴之后剪贴板被清空
    expect((await Clipboard.getData(Clipboard.kTextPlain))?.text ?? '', isEmpty);
    Navigator.of(tester.element(find.byKey(const Key('otp-item')))).pop();
    await tester.pumpAndSettle();

    // ---- 导入 Aegis 的加密备份：先输错密码
    final aegis = File('${files.path}/aegis-backup.json')..writeAsStringSync(aegisEncryptedSample);
    platform.nextOpen = aegis;
    await tap(tester, find.byKey(const Key('otp-add')));
    await snap('otp8-13-add-menu');
    await tap(tester, find.byKey(const Key('otp-add-import')));
    await snap('otp8-14-import');
    await tap(tester, find.byKey(const Key('otp-import-file')));
    await waitFor(() => present('otp-import-password-step'), what: 'password step');
    await tester.enterText(find.byKey(const Key('otp-import-password')), 'not the password');
    await tester.pumpAndSettle();
    await snap('otp8-15-import-password');
    await tester.tap(find.byKey(const Key('otp-import-open')));
    await waitFor(() => present('otp-import-error'), what: 'wrong password', timeout: const Duration(seconds: 30));
    await tester.enterText(find.byKey(const Key('otp-import-password')), aegisSamplePassword);
    await tester.tap(find.byKey(const Key('otp-import-open')));
    await waitFor(() => present('otp-import-review'), what: 'aegis review', timeout: const Duration(seconds: 30));
    await tester.pumpAndSettle();
    await snap('otp8-16-import-review');
    // Example 的种子和 GitHub 的一样（重复），HOTP、Steam 存不了；Test Corp、示例 是新的
    expect(find.text('将导入 2 个账号'), findsOneWidget);
    expect(find.text('跳过 3 个'), findsOneWidget);
    final before = container.read(otpListingProvider).accountCount;
    await tap(tester, find.byKey(const Key('otp-import-submit')));
    await waitFor(() => !present('otp-import-page'), what: 'imported');
    await tester.pumpAndSettle();
    expect(container.read(otpListingProvider).accountCount, before + 2);
    // 分组按名字并入「工作」，没有多出一个
    expect(container.read(otpListingProvider).groups, hasLength(1));

    // ---- 自己的加密备份：要导出时的恢复密钥（换之前的那一个），除了换过种子的都算重复
    platform.nextOpen = backupFile;
    await tap(tester, find.byKey(const Key('otp-add')));
    await tap(tester, find.byKey(const Key('otp-add-import')));
    await tap(tester, find.byKey(const Key('otp-import-file')));
    await waitFor(() => present('otp-import-recovery-step'), what: 'recovery key step');
    await typeKey(newKey);
    await tester.tap(find.byKey(const Key('otp-import-open')));
    await waitFor(() => present('otp-import-error'), what: 'new key does not open the old backup');
    await tap(tester, find.byKey(const Key('otp-import-skip')));
    await tap(tester, find.byKey(const Key('otp-import-file')));
    await waitFor(() => present('otp-import-recovery-step'), what: 'recovery key step again');
    await typeKey(firstKey.substring(0, 23));
    await snap('otp8-17-import-recovery');
    await typeKey(firstKey.substring(23));
    await tester.tap(find.byKey(const Key('otp-import-open')));
    await waitFor(() => present('otp-import-review'), what: 'backup review');
    await tester.pumpAndSettle();
    await snap('otp8-18-import-backup-review');
    // 只有换过种子的 Microsoft 不算重复（备份里还是旧的种子），别的都已经有了
    expect(find.text('将导入 1 个账号'), findsOneWidget);
    await tap(tester, find.byKey(const Key('otp-import-cancel')));

    // ---- 授权新手机（旧手机这一边）：另开一个 App 会话扮演新手机发起中转（同一个会话发起的服务端不让放入），
    // OTPWard 画出换手机的码，当成相机画面扫进去
    final newPhone = ApiClient(baseUrl: baseUrl);
    final params = await newPhone.call((api) => api.auth.getAuthParams());
    final crypto = await sc.SnCrypto.init();
    final loginAuth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
    newPhone.token = (await newPhone.call(
      (api) => api.auth.login(
        body: LoginRequest(loginAuth: loginAuth, deviceName: 'otp_move_test (new phone)', client: ClientKind.app),
      ),
    )).token;
    final transfer = await newPhone.call((api) => api.otp.createOtpTransfer());
    OtpWardTransfer.start(instanceId, transfer.id);
    final code = WardQr(OtpWardTransfer.qr());
    expect(scanQrAsFrame(code), scanTransfer);
    code.dispose();
    GoRouter.of(tester.element(find.byKey(const Key('otp-gate')))).push('/otp/transfer/send');
    await waitFor(() => present('otp-send-confirm'), what: 'send page');
    await tester.pumpAndSettle();
    await snap('otp8-19-send');
    await tester.tap(find.byKey(const Key('otp-send-confirm')));
    await verifyOwner('otp8-19a-send-prompt');
    await waitFor(() => !present('otp-transfer-send'), what: 'sent');
    // 新手机那个会话取走
    final take = await newPhone.call((api) => api.otp.takeOtpTransfer(id: transfer.id));
    expect(take.ready, isTrue);
    expect(fromBase64Url(take.content!), hasLength(OtpWardTransfer.contentLength));
    await tester.pumpAndSettle();

    // 这台手机自己的会话发起的中转（拿到登录令牌的人远程发起的那种）：服务端说 own，不让授权（安全审查 A-3）
    final own = await api((api) => api.otp.createOtpTransfer());
    OtpWardTransfer.start(instanceId, own.id);
    final ownCode = WardQr(OtpWardTransfer.qr());
    expect(scanQrAsFrame(ownCode), scanTransfer);
    ownCode.dispose();
    GoRouter.of(tester.element(find.byKey(const Key('otp-gate')))).push('/otp/transfer/send');
    await waitFor(() => present('otp-send-error'), what: 'own transfer refused');
    await snap('otp8-19b-send-own');
    expect(find.byKey(const Key('otp-send-confirm')), findsNothing);
    await tap(tester, find.byKey(const Key('otp-send-cancel')));
    await api((api) => api.otp.cancelOtpTransfer(id: own.id));

    // ---- 当成新手机：删掉设备槽
    await container.read(otpSessionProvider.notifier).lock(OtpLockReason.manual);
    await dropOtpDevice(container.read(instanceSecretsProvider), platform, instanceId);
    container.invalidate(otpSessionProvider);
    await waitFor(() => present('otp-no-device'), what: 'no device');
    await tester.pumpAndSettle();
    await snap('otp8-20-no-device');

    // 显示换手机的码：扫得出来，是这个实例
    await tap(tester, find.byKey(const Key('otp-no-device-transfer')));
    await waitFor(() => present('otp-transfer-qr'), what: 'transfer code');
    await tester.pumpAndSettle();
    await snap('otp8-21-receive');
    final shown = container.read(otpTransferReceiveProvider).qr!;
    expect(scanQrAsFrame(shown), scanTransfer);
    expect(OtpWardTransfer.scan().instanceId, instanceId);
    await tap(tester, find.byKey(const Key('otp-transfer-cancel')));

    // 用新的恢复密钥找回
    await tap(tester, find.byKey(const Key('otp-no-device-recover')));
    await typeKey(newKey.substring(0, 23));
    await snap('otp8-22-recover');
    await typeKey(newKey.substring(23));
    await tester.tap(find.byKey(const Key('otp-recover-submit')));
    await waitForPrompt('otp8-23-recover-prompt');
    await credential(tester);
    await waitFor(() => present('otp-home'), what: 'recovered', timeout: const Duration(seconds: 30));
    await tester.pumpAndSettle();
    expect(OtpWardKeys.rootSignPublicKey(), fromBase64Url(rekeyed.rootPublicKey));
    expect(container.read(otpSessionProvider).slot?.recoverySlot, isNotNull);
    expect(codeOf(github), githubCode);
    await snap('otp8-24-recovered');
    expect(lifecycle, AppLifecycleState.resumed);
    log('SNINFO stage 8 flows done');

    // ---- 停用，移除实例
    await tap(tester, find.byKey(const Key('otp-more')));
    await tap(tester, find.byKey(const Key('otp-disable')));
    await tap(tester, find.byKey(const Key('otp-disable-confirm')));
    await waitFor(() => present('reauth-dialog') || present('otp-intro'), what: 'disable');
    if (present('reauth-dialog')) {
      await tester.enterText(find.byKey(const Key('reauth-password')), password);
      await tap(tester, find.byKey(const Key('reauth-submit')));
      await waitFor(() => present('otp-intro'), what: 'disabled');
    }
    await tester.pumpAndSettle();
    await tap(tester, find.byKey(const Key('tab-notes')));
    await removeInstance(tester);
    files.deleteSync(recursive: true);
  });
}
