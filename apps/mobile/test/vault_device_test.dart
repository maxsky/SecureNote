// M11 阶段 5：指纹解锁私密笔记本、设置 · 私密笔记本（指纹解锁、离开多久后上锁、修改二级密码、重新生成恢复密钥）。
// Keystore 的指纹通道是假的（support/fake_vault_key.dart）；加解密、服务端核对凭据和密码的规则是真的
// （support/fake_vault.dart，二级密码的派生换成快的）。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/vault_key.dart';
import 'package:securenote/domain/vault/vault_device.dart';
import 'package:sn_crypto/sn_crypto.dart';

import 'support/app_harness.dart';
import 'support/fake_editor.dart';
import 'support/fake_instance.dart';
import 'support/fake_vault.dart';
import 'support/fake_vault_key.dart';
import 'support/library_helpers.dart';

const vaultFolderId = '0192f3a4-0000-7000-8000-0000000c00f1';
const vaultNoteId = '0192f3a4-0000-7000-8000-0000000c000a';
const vaultPassword = 'vault pass 123';
const newPassword = 'New-Vault-Pass-9';

void main() {
  late SnCrypto crypto;

  setUpAll(() async {
    crypto = await SnCrypto.init();
  });

  /// 登录着的实例，Web 上建好了私密笔记本（一个文件夹、一篇笔记）。返回恢复密钥
  Future<(Harness, VaultServer, String)> pumpVault(
    WidgetTester tester, {
    FakeEditorRuntime? editor,
    BiometricAvailability available = BiometricAvailability.ready,
  }) async {
    late VaultServer vault;
    late String recoveryKey;
    final h = await pumpLoggedIn(
      tester,
      crypto: crypto,
      editor: editor,
      prepare: (h) async {
        h.vaultKey.available = available;
        vault = VaultServer(h.server, crypto);
        recoveryKey = await vault.seed(password: vaultPassword);
        vault.webFolder(vaultFolderId, '日记');
        vault.webNote(vaultNoteId, title: '体检报告', markdown: '血压正常', folderId: vaultFolderId);
      },
    );
    return (h, vault, recoveryKey);
  }

  Future<void> unlockWithPassword(WidgetTester tester, [String password = vaultPassword]) async {
    await openVault(tester);
    await tester.enterText(find.byKey(const Key('vault-password')), password);
    await tapKey(tester, 'vault-unlock-submit');
  }

  /// 设置里打开指纹解锁（私密笔记本要解锁着），停在设置页
  Future<void> enableFingerprint(WidgetTester tester) async {
    await openSettings(tester, 'security');
    await scrollAndTap(tester, 'settings-vault-fingerprint');
  }

  /// 进私密笔记本手动上锁（不自动弹指纹框）
  Future<void> lockInVault(WidgetTester tester) async {
    await openVault(tester);
    await tapKey(tester, 'vault-lock');
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
  }

  String? blobOf(Harness h) => h.secrets.values['instance.$instanceId.vault_device'];

  bool switchOn(WidgetTester tester) =>
      tester.widget<CupertinoSwitch>(find.byKey(const Key('settings-vault-fingerprint'))).value;

  Future<void> background(WidgetTester tester, Duration away) async {
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump(away);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
  }

  testWidgets('打开指纹解锁：上着锁时先要解锁；按一次指纹，凭据登记到服务端，本机只存密文；上锁后切回开着私密笔记本的「笔记」自动弹指纹框，按了就解开', (tester) async {
    final (h, vault, _) = await pumpVault(tester);
    await openSettings(tester, 'security');
    await tester.scrollUntilVisible(
      find.byKey(const Key('settings-vault-state')),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('已上锁'), findsOneWidget);
    await scrollAndTap(tester, 'settings-vault-fingerprint');
    expect(find.text('要先解锁私密笔记本'), findsOneWidget);
    await tapKey(tester, 'settings-vault-go-unlock');
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(find.byKey(const Key('vault-unlock-fingerprint')), findsNothing);
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);

    await enableFingerprint(tester);
    expect(h.vaultKey.prompts.single.title, '打开指纹解锁');
    expect(find.text('已打开指纹解锁'), findsOneWidget);
    expect(switchOn(tester), isTrue);
    expect(vault.deviceCredential, isNotNull);
    // 本机的数据块里没有 Vault Key 和凭据的明文
    final blob = blobOf(h)!;
    expect(blob, contains(vault.vkId));
    expect(blob, isNot(contains(toBase64Url(vault.vaultKey!))));
    expect(blob, isNot(contains(vault.deviceCredential!)));

    // 在设置里上锁：这时不弹；切回「笔记」（里面开着私密笔记本）时弹，按了指纹就解开，并用凭据换到服务端的解锁态
    await scrollAndTap(tester, 'settings-vault-lock');
    expect(find.text('已上锁'), findsOneWidget);
    expect(vault.unlocked, isFalse);
    expect(h.vaultKey.prompts, hasLength(1));
    await tapKey(tester, 'tab-notes');
    expect(h.vaultKey.prompts, hasLength(2));
    expect(h.vaultKey.prompts.last.title, '解锁私密笔记本');
    // 只登记了一个实例：副标题不写实例名（和系统显示的 App 名重复）
    expect(h.vaultKey.prompts.last.subtitle, isNull);
    expect(h.vaultKey.prompts.last.negative, '改用二级密码');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
    expect(find.text('日记'), findsOneWidget);
    expect(vault.deviceUnlockCalls, 1);
    expect(vault.unlocked, isTrue);
  });

  testWidgets('断网时用指纹解锁：解开本地的私密笔记，能读不能写、不能整理（D46）；联网后同步时用凭据换到服务端的解锁态，再整理推上去（只有密文）', (tester) async {
    final editor = FakeEditorRuntime();
    final (h, vault, _) = await pumpVault(tester, editor: editor);
    await unlockWithPassword(tester);
    await enableFingerprint(tester);
    await lockInVault(tester);
    expect(h.vaultKey.prompts, hasLength(1));

    // 断网
    final routes = Map.of(h.server.routes);
    h.server.routes.clear();
    await tapKey(tester, 'vault-unlock-fingerprint');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
    await tapKey(tester, 'folder-$vaultFolderId');
    await tapKey(tester, 'note-$vaultNoteId');
    expect(editor.text, '血压正常');
    // 不能离线写私密笔记（D46）：编辑器只读，顶上说明
    await tapKey(tester, 'note-edit');
    expect(editor.editable, isFalse);
    expect(find.byKey(const Key('note-vault-offline')), findsOneWidget);
    await back(tester);
    // 新建先探测服务器，连不上就说明、不打开编辑页
    await tapKey(tester, 'library-new-note');
    expect(find.byKey(const Key('note-title')), findsNothing);
    expect(find.text('连接服务器失败，不能新建私密笔记。'), findsOneWidget);
    // 整理（置顶）也不能离线做（2026-12-15 定的）：先探测，连不上就提示，本地库不动
    await tester.drag(find.byKey(const Key('note-$vaultNoteId')), const Offset(-400, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('置顶'));
    await tester.pumpAndSettle();
    expect(find.text('连接服务器失败，私密笔记本暂时只读。'), findsOneWidget);
    await back(tester);
    expect(vault.deviceUnlockCalls, 0);

    // 联网，下拉同步：服务端没有解锁态，用凭据续上；断网时没做成的置顶不会推上去
    h.server.routes.addAll(routes);
    await tester.fling(find.byType(CustomScrollView).first, const Offset(0, 400), 1000);
    await tester.pumpAndSettle();
    expect(vault.deviceUnlockCalls, 1);
    expect(vault.unlocked, isTrue);
    expect(vault.pushed.where((m) => m['id'] == vaultNoteId && m['pinned'] == true), isEmpty);
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);

    // 连上之后照常能置顶，推上去的只有密文
    await tapKey(tester, 'folder-$vaultFolderId');
    await tester.drag(find.byKey(const Key('note-$vaultNoteId')), const Offset(-400, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('置顶'));
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect(vault.pushed.where((m) => m['id'] == vaultNoteId && m['pinned'] == true), isNotEmpty);
    expect(pushedContains(vault, '体检报告'), isFalse);
  });

  testWidgets('用二级密码解锁后打开了指纹解锁：服务端的解锁态过期时用凭据悄悄续上，不上锁', (tester) async {
    final (_, vault, _) = await pumpVault(tester);
    await unlockWithPassword(tester);
    await enableFingerprint(tester);
    await tapKey(tester, 'tab-notes');
    vault.unlocked = false;
    await tester.fling(find.byType(CustomScrollView).first, const Offset(0, 400), 1000);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
    expect(vault.deviceUnlockCalls, 1);
    expect(vault.unlocked, isTrue);
  });

  testWidgets('新增了指纹（密钥失效）：说明改用二级密码，数据块、密钥、服务端的凭据都作废；解锁后可以重新打开', (tester) async {
    final (h, vault, _) = await pumpVault(tester);
    await unlockWithPassword(tester);
    await enableFingerprint(tester);
    await lockInVault(tester);
    h.vaultKey.enrollFinger();
    await tapKey(tester, 'vault-unlock-fingerprint');
    expect(find.byKey(const Key('vault-device-problem')), findsOneWidget);
    expect(find.textContaining('指纹解锁已失效'), findsOneWidget);
    expect(find.byKey(const Key('vault-unlock-fingerprint')), findsNothing);
    expect(blobOf(h), isNull);
    expect(h.vaultKey.keys, isEmpty);
    expect(vault.deviceCredential, isNull);

    // 用二级密码解锁，说明消失；再打开指纹解锁
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
    await enableFingerprint(tester);
    expect(switchOn(tester), isTrue);
    expect(blobOf(h), isNotNull);
    expect(vault.deviceCredential, isNotNull);
  });

  testWidgets('按了指纹却解不开（D52：StrongBox 里的钥匙解密被拒）：和密钥失效一样，说明改用二级密码，数据块、密钥、服务端的凭据都作废', (tester) async {
    final (h, vault, _) = await pumpVault(tester);
    await unlockWithPassword(tester);
    await enableFingerprint(tester);
    await lockInVault(tester);
    h.vaultKey.unreadable.addAll(h.vaultKey.keys);
    final prompts = h.vaultKey.prompts.length;
    await tapKey(tester, 'vault-unlock-fingerprint');
    expect(h.vaultKey.prompts, hasLength(prompts + 1));
    expect(find.byKey(const Key('vault-device-problem')), findsOneWidget);
    expect(find.textContaining('指纹解锁已失效'), findsOneWidget);
    expect(find.byKey(const Key('vault-unlock-fingerprint')), findsNothing);
    expect(blobOf(h), isNull);
    expect(h.vaultKey.keys, isEmpty);
    expect(vault.deviceCredential, isNull);
  });

  testWidgets('服务端不认这台手机的凭据了：按指纹解开后马上上锁并说明，指纹选项消失，数据块删掉', (tester) async {
    final (h, vault, _) = await pumpVault(tester);
    await unlockWithPassword(tester);
    await enableFingerprint(tester);
    await lockInVault(tester);
    vault.deviceCredential = 'registered-elsewhere';
    await tapKey(tester, 'vault-unlock-fingerprint');
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(find.textContaining('指纹解锁已失效'), findsOneWidget);
    expect(find.byKey(const Key('vault-unlock-fingerprint')), findsNothing);
    expect(blobOf(h), isNull);
    expect(h.vaultKey.keys, isEmpty);
  });

  testWidgets('服务端说这个会话没登记过凭据（会话换过、私密笔记本重建过）：进私密笔记本时就说明，不弹指纹框，数据块删掉', (tester) async {
    late VaultServer vault;
    final h = await pumpLoggedIn(
      tester,
      crypto: crypto,
      prepare: (h) async {
        vault = VaultServer(h.server, crypto);
        await vault.seed(password: vaultPassword);
        // 这台手机上以前打开过指纹解锁，服务端那边已经没有这个凭据了
        final plain = DeviceSecret.encode(
          vaultKey: vault.vaultKey!,
          credential: crypto.generateKey(),
          vkId: vault.vkId,
        );
        h.vaultKey.keys.add(vaultKeyAlias(instanceId));
        final sealed = FakeVaultKey.sealFor(plain);
        await h.secrets.write(
          'instance.$instanceId.vault_device',
          DeviceBlob(vkId: vault.vkId, sealed: sealed).encode(),
        );
      },
    );
    await openVault(tester);
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    expect(find.textContaining('指纹解锁已失效'), findsOneWidget);
    expect(find.byKey(const Key('vault-unlock-fingerprint')), findsNothing);
    expect(h.vaultKey.prompts, isEmpty);
    expect(blobOf(h), isNull);
    expect(vault.deviceUnlockCalls, 0);
  });

  testWidgets('自动弹指纹框：手动上锁后不弹；切到别的标签再回来、从后台回来时弹；点「改用二级密码」光标放进密码框', (tester) async {
    final (h, _, _) = await pumpVault(tester);
    await unlockWithPassword(tester);
    await enableFingerprint(tester);
    await lockInVault(tester);
    expect(h.vaultKey.prompts, hasLength(1));

    h.vaultKey.outcomes.add(VaultKeyError.negative);
    await tapKey(tester, 'tab-settings');
    expect(h.vaultKey.prompts, hasLength(1));
    await tapKey(tester, 'tab-notes');
    expect(h.vaultKey.prompts, hasLength(2));
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    final field = tester.widget<CupertinoTextField>(
      find.descendant(of: find.byKey(const Key('vault-password')), matching: find.byType(CupertinoTextField)),
    );
    expect(field.focusNode!.hasFocus, isTrue);

    // 从后台回来：再弹一次，这次按了指纹
    await background(tester, const Duration(seconds: 5));
    expect(h.vaultKey.prompts, hasLength(3));
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
  });

  testWidgets('离开 App 超过时长上锁后回来：自动弹指纹框；错的次数太多时说明，指纹框不再自动弹', (tester) async {
    final (h, _, _) = await pumpVault(tester);
    await unlockWithPassword(tester);
    await enableFingerprint(tester);
    await tapKey(tester, 'tab-notes');
    h.vaultKey.outcomes.add(VaultKeyError.lockout);
    await background(tester, const Duration(seconds: 61));
    expect(h.vaultKey.prompts, hasLength(2));
    expect(find.text('指纹错的次数太多，暂时不能用。过一会儿再试，或者改用二级密码。'), findsOneWidget);
    await tester.pump(const Duration(seconds: 30));
    expect(h.vaultKey.prompts, hasLength(2));
    // 自己点再试
    await tapKey(tester, 'vault-unlock-fingerprint');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
  });

  testWidgets('指纹框开着时 App 到了后台（离开多久后上锁设成「立即」）：不算离开，不上锁', (tester) async {
    final (h, vault, _) = await pumpVault(tester);
    await unlockWithPassword(tester);
    await openSettings(tester, 'security');
    await scrollAndTap(tester, 'settings-vault-lock-after');
    await tapKey(tester, 'vault-lock-after-0');
    final hold = h.vaultKey.hold = Completer<void>();
    await scrollAndTap(tester, 'settings-vault-fingerprint');
    expect(h.vaultKey.prompts, hasLength(1));
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump(const Duration(seconds: 2));
    hold.complete();
    h.vaultKey.hold = null;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(find.text('已解锁'), findsOneWidget);
    expect(switchOn(tester), isTrue);
    expect(vault.deviceCredential, isNotNull);
    // 真的离开：立即上锁
    await background(tester, const Duration(seconds: 1));
    expect(find.text('已上锁'), findsOneWidget);
  });

  testWidgets('关掉指纹解锁：本机的数据块和密钥删掉，服务端的凭据作废；解锁页没有指纹选项', (tester) async {
    final (h, vault, _) = await pumpVault(tester);
    await unlockWithPassword(tester);
    await enableFingerprint(tester);
    await scrollAndTap(tester, 'settings-vault-fingerprint');
    expect(find.text('已关闭指纹解锁'), findsOneWidget);
    expect(switchOn(tester), isFalse);
    expect(blobOf(h), isNull);
    expect(h.vaultKey.keys, isEmpty);
    expect(vault.deviceCredential, isNull);
    expect(vault.forgetCalls, 1);
    await lockInVault(tester);
    expect(find.byKey(const Key('vault-unlock-fingerprint')), findsNothing);
  });

  testWidgets('没有指纹硬件的手机没有指纹解锁这一项；没录指纹的手机打开时说明先去录入', (tester) async {
    final (h, vault, _) = await pumpVault(tester, available: BiometricAvailability.noHardware);
    await unlockWithPassword(tester);
    await openSettings(tester, 'security');
    await tester.scrollUntilVisible(
      find.byKey(const Key('settings-vault-recovery')),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.byKey(const Key('settings-vault-lock-after')), findsOneWidget);
    expect(find.byKey(const Key('settings-vault-fingerprint')), findsNothing);

    h.vaultKey.available = BiometricAvailability.noneEnrolled;
    // 回到 App 时重新查（可能刚去系统设置里录了指纹）
    await background(tester, const Duration(seconds: 3));
    await scrollAndTap(tester, 'settings-vault-fingerprint');
    expect(find.text('这台手机还没有录入指纹。先在系统设置里录入指纹，再打开指纹解锁。'), findsOneWidget);
    expect(vault.deviceCredential, isNull);
    expect(h.vaultKey.prompts, isEmpty);
  });

  testWidgets('按指纹时点了取消：不打开，不登记凭据，不留密钥', (tester) async {
    final (h, vault, _) = await pumpVault(tester);
    await unlockWithPassword(tester);
    h.vaultKey.outcomes.add(VaultKeyError.negative);
    await enableFingerprint(tester);
    expect(switchOn(tester), isFalse);
    expect(find.text('已打开指纹解锁'), findsNothing);
    expect(blobOf(h), isNull);
    expect(h.vaultKey.keys, isEmpty);
    expect(vault.deviceCredential, isNull);
  });

  testWidgets('打开指纹解锁时服务端要求再次验证：先问主密码，再按指纹；在主密码框里取消就什么都不开', (tester) async {
    final (h, vault, _) = await pumpVault(tester);
    await unlockWithPassword(tester);
    vault.deviceNeedsReauth = true;

    await enableFingerprint(tester);
    expect(find.byKey(const Key('reauth-dialog')), findsOneWidget);
    // 主密码框在指纹框之前：还没按过指纹
    expect(h.vaultKey.prompts, isEmpty);
    await tapKey(tester, 'reauth-cancel');
    expect(find.byKey(const Key('reauth-dialog')), findsNothing);
    expect(switchOn(tester), isFalse);
    expect(blobOf(h), isNull);
    expect(h.vaultKey.keys, isEmpty);
    expect(vault.deviceCredential, isNull);
    expect(h.vaultKey.prompts, isEmpty);

    await enableFingerprint(tester);
    await tester.enterText(find.byKey(const Key('reauth-password')), vault.masterPassword);
    await tapKey(tester, 'reauth-submit');
    expect(vault.reauthed, isTrue);
    expect(h.vaultKey.prompts.single.title, '打开指纹解锁');
    expect(find.text('已打开指纹解锁'), findsOneWidget);
    expect(switchOn(tester), isTrue);
    expect(vault.deviceCredential, isNotNull);
    expect(blobOf(h), isNotNull);
  });

  testWidgets('会话失效：指纹解锁跟着作废（数据块、密钥删掉），私密笔记本上锁', (tester) async {
    final (h, vault, _) = await pumpVault(tester);
    await unlockWithPassword(tester);
    await enableFingerprint(tester);
    expect(blobOf(h), isNotNull);
    h.server.routes['GET $origin/api/v1/sync/head'] = (_, _) => apiError(401, 'unauthenticated');
    await openSettings(tester, 'sync');
    await scrollAndTap(tester, 'settings-sync-now');
    expect(blobOf(h), isNull);
    expect(h.vaultKey.keys, isEmpty);
    expect(vault.lockCalls, 0);
    await tapKey(tester, 'tab-notes');
    expect(find.byKey(const Key('vault-banner')), findsNothing);
    expect(find.byKey(const Key('vault-unlock-fingerprint')), findsNothing);
  });

  testWidgets('修改二级密码：当前的不对时提示；服务端的解锁态过期了用凭据续上再提交；改好后旧密码不行、新密码可以', (tester) async {
    final (h, vault, _) = await pumpVault(tester);
    await unlockWithPassword(tester);
    await enableFingerprint(tester);
    await scrollAndTap(tester, 'settings-vault-password');
    expect(find.text('只换二级密码，里面的内容、恢复密钥和指纹解锁都不变。'), findsOneWidget);
    // 都没填
    await tapKey(tester, 'vault-change-submit');
    expect(find.text('请输入当前的二级密码'), findsOneWidget);
    expect(find.text('请输入二级密码'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('vault-current-password')), 'wrong one');
    await tester.enterText(find.byKey(const Key('vault-new-password')), newPassword);
    await tester.pump();
    expect(find.byKey(const Key('vault-strength')), findsOneWidget);
    await tester.enterText(find.byKey(const Key('vault-new-password-confirm')), newPassword);
    await tapKey(tester, 'vault-change-submit');
    expect(find.text('当前的二级密码不正确。'), findsOneWidget);
    expect(vault.passwordChanges, 0);

    vault.unlocked = false;
    final salt = vault.salt;
    await tester.enterText(find.byKey(const Key('vault-current-password')), vaultPassword);
    await tapKey(tester, 'vault-change-submit');
    expect(find.text('二级密码已修改'), findsOneWidget);
    expect(find.byKey(const Key('vault-password-page')), findsNothing);
    expect(vault.passwordChanges, 1);
    expect(vault.salt, isNot(salt));
    expect(vault.deviceUnlockCalls, 1);

    // 上锁；指纹框点「改用二级密码」，旧密码不行、新密码可以
    await scrollAndTap(tester, 'settings-vault-lock');
    h.vaultKey.outcomes.add(VaultKeyError.negative);
    await tapKey(tester, 'tab-notes');
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.text('二级密码不对。'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('vault-password')), newPassword);
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
  });

  testWidgets('重新生成恢复密钥：核对二级密码 → 新的恢复密钥 → 核对三组 → 启用；旧的作废，新的能解锁', (tester) async {
    final (h, vault, oldKey) = await pumpVault(tester);
    await unlockWithPassword(tester);
    await openSettings(tester, 'security');
    await scrollAndTap(tester, 'settings-vault-recovery');
    expect(find.byKey(const Key('vault-regenerate-step-1')), findsOneWidget);
    await tester.enterText(find.byKey(const Key('vault-regenerate-password')), 'wrong one');
    await tapKey(tester, 'vault-regenerate-verify');
    expect(find.text('当前的二级密码不正确。'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('vault-regenerate-password')), vaultPassword);
    await tapKey(tester, 'vault-regenerate-verify');

    // 第二步：新的恢复密钥，存成文件；这时旧的还有效
    expect(find.byKey(const Key('vault-regenerate-step-2')), findsOneWidget);
    expect(vault.recoveryChanges, 0);
    await tapKey(tester, 'recovery-save');
    final newKey = RegExp(r'恢复密钥: (\S+)').firstMatch(h.savedFiles.values.single)!.group(1)!;
    expect(newKey, isNot(oldKey));
    await tapKey(tester, 'recovery-saved');
    await tapKey(tester, 'vault-regenerate-to-confirm');

    // 第三步：核对三组
    expect(find.byKey(const Key('vault-regenerate-step-3')), findsOneWidget);
    final groups = newKey.split('-');
    final fields = find.byWidgetPredicate(
      (widget) =>
          widget.key is ValueKey<String> && (widget.key! as ValueKey<String>).value.startsWith('recovery-group-'),
    );
    for (final element in fields.evaluate().toList()) {
      final key = element.widget.key! as ValueKey<String>;
      await tester.enterText(find.byKey(key), groups[int.parse(key.value.substring('recovery-group-'.length))]);
    }
    await tapKey(tester, 'vault-regenerate-finish');
    expect(find.text('恢复密钥已更换，旧的已作废'), findsOneWidget);
    expect(find.byKey(const Key('vault-recovery-page')), findsNothing);
    expect(vault.recoveryChanges, 1);

    // 旧的恢复密钥不行，新的可以
    await scrollAndTap(tester, 'settings-vault-lock');
    await tapKey(tester, 'tab-notes');
    await tapKey(tester, 'vault-unlock-switch');
    await tester.enterText(find.byKey(const Key('vault-recovery-key')), oldKey);
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.text('恢复密钥不对。'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('vault-recovery-key')), newKey);
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
  });

  testWidgets('重新生成恢复密钥时自动上了锁：新的恢复密钥从页面上清掉，说明要先解锁，按钮去私密笔记本', (tester) async {
    final (_, vault, _) = await pumpVault(tester);
    await unlockWithPassword(tester);
    await openSettings(tester, 'security');
    await scrollAndTap(tester, 'settings-vault-recovery');
    await tester.enterText(find.byKey(const Key('vault-regenerate-password')), vaultPassword);
    await tapKey(tester, 'vault-regenerate-verify');
    expect(find.byKey(const Key('recovery-key')), findsOneWidget);
    await background(tester, const Duration(seconds: 61));
    expect(find.byKey(const Key('recovery-key')), findsNothing);
    expect(find.byKey(const Key('vault-need-unlock')), findsOneWidget);
    expect(vault.recoveryChanges, 0);
    await tapKey(tester, 'vault-need-unlock-go');
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
  });

  testWidgets('离开多久后上锁：改成 5 分钟后，离开 2 分钟回来还开着，离开 6 分钟就锁了', (tester) async {
    await pumpVault(tester);
    await unlockWithPassword(tester);
    await openSettings(tester, 'security');
    await scrollAndTap(tester, 'settings-vault-lock-after');
    await tapKey(tester, 'vault-lock-after-300');
    expect(
      find.descendant(of: find.byKey(const Key('settings-vault-lock-after')), matching: find.text('5 分钟')),
      findsOneWidget,
    );
    await background(tester, const Duration(minutes: 2));
    expect(find.text('已解锁'), findsOneWidget);
    await background(tester, const Duration(minutes: 6));
    expect(find.text('已上锁'), findsOneWidget);
  });

  testWidgets('从首页点「私密笔记本」（D53）：上着锁、开了指纹解锁时自动弹一次指纹框，手动上锁之后也弹；首页上不弹；返回回到首页', (tester) async {
    final (h, _, _) = await pumpVault(tester);
    await unlockWithPassword(tester);
    await back(tester);
    await enableFingerprint(tester);
    await scrollAndTap(tester, 'settings-vault-lock');
    expect(h.vaultKey.prompts, hasLength(1));

    // 回到「笔记」是首页（里面没开着私密笔记本）：不弹
    await tapKey(tester, 'tab-notes');
    expect(find.byKey(const Key('library-vault')), findsOneWidget);
    expect(h.vaultKey.prompts, hasLength(1));

    // 点进去：弹，点了「改用二级密码」停在解锁页；返回回到首页
    h.vaultKey.outcomes.add(VaultKeyError.negative);
    await tapKey(tester, 'library-vault');
    expect(h.vaultKey.prompts, hasLength(2));
    expect(h.vaultKey.prompts.last.title, '解锁私密笔记本');
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
    await back(tester);
    expect(find.byKey(const Key('library-vault')), findsOneWidget);
    expect(h.vaultKey.prompts, hasLength(2));

    // 再点进去：又弹，这次按了指纹就解开
    await tapKey(tester, 'library-vault');
    expect(h.vaultKey.prompts, hasLength(3));
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);

    // 手动上锁（不弹），回首页再点进去：弹
    await tapKey(tester, 'vault-lock');
    expect(h.vaultKey.prompts, hasLength(3));
    await back(tester);
    h.vaultKey.outcomes.add(VaultKeyError.negative);
    await tapKey(tester, 'library-vault');
    expect(h.vaultKey.prompts, hasLength(4));
  });
}
