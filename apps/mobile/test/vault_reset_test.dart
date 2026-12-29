// 忘了二级密码时凭恢复密钥设新的（能力位 vault_password_reset）、新的二级密码不能和主密码相同（docs/15 第 6.7 节，
// docs/06 第 6 节）。加解密是真的，二级密码和主密码的派生换成快的（support/fake_vault.dart、fake_instance.dart）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/auth/master_password_digest.dart';
import 'package:sn_crypto/sn_crypto.dart';

import 'support/app_harness.dart';
import 'support/fake_instance.dart';
import 'support/fake_vault.dart';
import 'support/library_helpers.dart';

const vaultPassword = 'vault pass 123';
const newPassword = 'New-Vault-Pass-9';
const masterPassword = 'correct horse';
const sameAsMaster = '不能和主密码相同';

void main() {
  late SnCrypto crypto;

  setUpAll(() async {
    crypto = await SnCrypto.init();
  });

  /// 登录着的实例。[capable]：实例认「凭恢复密钥设新的二级密码」；[seed]：私密笔记本建好了。返回恢复密钥
  Future<(Harness, VaultServer, String)> pump(WidgetTester tester, {bool capable = true, bool seed = true}) async {
    late VaultServer vault;
    var recoveryKey = '';
    final h = await pumpLoggedIn(
      tester,
      crypto: crypto,
      prepare: (h) async {
        h.server.routes['GET $origin/api/v1/meta'] = (_, _) =>
            json(200, metaJson(capabilities: ['vault', if (capable) 'vault_password_reset'], title: 'My notes'));
        vault = VaultServer(h.server, crypto);
        if (seed) recoveryKey = await vault.seed(password: vaultPassword);
      },
    );
    return (h, vault, recoveryKey);
  }

  /// 像刚用主密码登录过一样
  void rememberMaster(Harness h) => h.container
      .read(masterPasswordMemoProvider)
      .remember(
        instanceId,
        MasterPasswordDigest.of(loginAuth: fakeAuth(masterPassword), salt: 's', kdf: KdfParams.defaults),
      );

  Future<void> unlock(WidgetTester tester, {String? password, String? recoveryKey}) async {
    if (find.byKey(const Key('vault-unlock')).evaluate().isEmpty) await openVault(tester);
    if (recoveryKey != null) {
      await tapKey(tester, 'vault-unlock-switch');
      await tester.enterText(find.byKey(const Key('vault-recovery-key')), recoveryKey);
    } else {
      await tester.enterText(find.byKey(const Key('vault-password')), password ?? vaultPassword);
    }
    await tapKey(tester, 'vault-unlock-submit');
    expect(find.byKey(const Key('vault-unlock')), findsNothing);
  }

  Future<void> openPasswordPage(WidgetTester tester) async {
    await openSettings(tester, 'security');
    await scrollAndTap(tester, 'settings-vault-password');
  }

  Future<void> fillNew(WidgetTester tester, String password) async {
    await tester.enterText(find.byKey(const Key('vault-new-password')), password);
    await tester.enterText(find.byKey(const Key('vault-new-password-confirm')), password);
  }

  final offer = find.text('设置新的二级密码？');

  testWidgets('修改页切到恢复密钥：写错了、不对都提示，不清空；改成功后新密码能解锁，恢复密钥照样能用', (tester) async {
    final (_, vault, recoveryKey) = await pump(tester);
    await unlock(tester);
    expect(offer, findsNothing, reason: '用二级密码解锁的不问');
    await openPasswordPage(tester);
    await tester.enterText(find.byKey(const Key('vault-current-password')), 'half typed');
    await tester.tap(find.text('忘记了？用恢复密钥'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-current-password')), findsNothing);
    expect(find.text('恢复密钥'), findsOneWidget);

    // 没填
    await fillNew(tester, newPassword);
    await tapKey(tester, 'vault-change-submit');
    expect(find.text('请输入恢复密钥'), findsOneWidget);
    // 校验和不对：本机就拦下，不发请求
    final changed = '${recoveryKey.substring(0, recoveryKey.length - 1)}${recoveryKey.endsWith('0') ? '1' : '0'}';
    await tester.enterText(find.byKey(const Key('vault-current-recovery')), changed);
    await tapKey(tester, 'vault-change-submit');
    expect(vault.server.calls.where((call) => call.startsWith('PUT')), isEmpty);
    // 格式对、不是这一把
    final other = formatRecoveryKey(crypto.generateKey());
    await tester.enterText(find.byKey(const Key('vault-current-recovery')), other);
    await tapKey(tester, 'vault-change-submit');
    expect(find.text('恢复密钥不对。'), findsOneWidget);
    expect(find.text(other), findsOneWidget);
    expect(vault.passwordChanges, 0);

    await tester.enterText(find.byKey(const Key('vault-current-recovery')), recoveryKey.toLowerCase());
    await tapKey(tester, 'vault-change-submit');
    expect(find.text('二级密码已修改'), findsOneWidget);
    expect(find.byKey(const Key('vault-password-page')), findsNothing);
    expect(vault.passwordChanges, 1);
    expect(vault.lastPasswordChange!['current_method'], 'recovery');

    await scrollAndTap(tester, 'settings-vault-lock');
    await tapKey(tester, 'tab-notes');
    await unlock(tester, password: newPassword);
    await tapKey(tester, 'vault-lock');
    await unlock(tester, recoveryKey: recoveryKey);
  });

  testWidgets('切回当前的二级密码：输过的恢复密钥清掉；请求里不带 current_method', (tester) async {
    final (_, vault, recoveryKey) = await pump(tester);
    await unlock(tester);
    await openPasswordPage(tester);
    await tester.tap(find.text('忘记了？用恢复密钥'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('vault-current-recovery')), recoveryKey);
    await tester.tap(find.text('用当前的二级密码'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('vault-current-password')), vaultPassword);
    await fillNew(tester, newPassword);
    await tapKey(tester, 'vault-change-submit');
    expect(vault.passwordChanges, 1);
    expect(vault.lastPasswordChange!.containsKey('current_method'), isFalse);
  });

  testWidgets('用恢复密钥解锁后问一次；「去设置」直接是恢复密钥模式，恢复密钥要重新输，设好后回到私密笔记本', (tester) async {
    final (_, vault, recoveryKey) = await pump(tester);
    await unlock(tester, recoveryKey: recoveryKey);
    expect(offer, findsOneWidget);
    expect(find.text('忘了二级密码的话，现在可以用恢复密钥设一个新的。'), findsOneWidget);
    await tester.tap(find.text('以后再说'));
    await tester.pumpAndSettle();
    expect(offer, findsNothing);
    // 离开再进来、用二级密码再解锁都不再问
    await tapKey(tester, 'tab-settings');
    await tapKey(tester, 'tab-notes');
    expect(offer, findsNothing);
    await tapKey(tester, 'vault-lock');
    await unlock(tester);
    expect(offer, findsNothing);

    await tapKey(tester, 'vault-lock');
    await unlock(tester, recoveryKey: recoveryKey);
    await tapKey(tester, 'vault-reset-offer-confirm');
    expect(find.byKey(const Key('vault-password-page')), findsOneWidget);
    final field = find.descendant(
      of: find.byKey(const Key('vault-current-recovery')),
      matching: find.byType(EditableText),
    );
    expect(tester.widget<EditableText>(field).controller.text, isEmpty);
    await tester.enterText(find.byKey(const Key('vault-current-recovery')), recoveryKey);
    await fillNew(tester, newPassword);
    await tapKey(tester, 'vault-change-submit');
    expect(vault.passwordChanges, 1);
    expect(find.byKey(const Key('vault-password-page')), findsNothing);
    expect(find.byKey(const Key('vault-banner')), findsOneWidget);
    expect(offer, findsNothing);
  });

  testWidgets('「去设置」的页面开着时上了锁：回到解锁页', (tester) async {
    final (_, vault, recoveryKey) = await pump(tester);
    await unlock(tester, recoveryKey: recoveryKey);
    await tapKey(tester, 'vault-reset-offer-confirm');
    vault.unlocked = false;
    // 前台的定时同步发现服务端已上锁
    await tester.pump(const Duration(seconds: 61));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-password-page')), findsNothing);
    expect(find.byKey(const Key('vault-unlock')), findsOneWidget);
  });

  testWidgets('实例没有这个能力：修改页没有切换，用恢复密钥解锁后也不问', (tester) async {
    final (_, _, recoveryKey) = await pump(tester, capable: false);
    await unlock(tester, recoveryKey: recoveryKey);
    expect(offer, findsNothing);
    await openPasswordPage(tester);
    expect(find.byKey(const Key('vault-current-password')), findsOneWidget);
    expect(find.byKey(const Key('vault-current-switch')), findsNothing);
  });

  testWidgets('修改：和主密码相同时不提交，提示在新的二级密码那一项；没有摘要时（重启过）放行', (tester) async {
    final (h, vault, _) = await pump(tester);
    rememberMaster(h);
    await unlock(tester);
    await openPasswordPage(tester);
    await tester.enterText(find.byKey(const Key('vault-current-password')), vaultPassword);
    await fillNew(tester, masterPassword);
    await tapKey(tester, 'vault-change-submit');
    expect(
      find.descendant(of: find.byKey(const Key('vault-new-password')), matching: find.text(sameAsMaster)),
      findsOne,
    );
    expect(find.byKey(const Key('vault-change-error')), findsNothing);
    expect(vault.passwordChanges, 0);

    h.container.read(masterPasswordMemoProvider).clear();
    await tapKey(tester, 'vault-change-submit');
    expect(vault.passwordChanges, 1);
  });

  testWidgets('创建：和主密码相同时停在第一步；换一个就往下走', (tester) async {
    final (h, _, _) = await pump(tester, seed: false);
    rememberMaster(h);
    await openVault(tester);
    await fillNew(tester, masterPassword);
    await tapKey(tester, 'vault-create-next');
    expect(
      find.descendant(of: find.byKey(const Key('vault-new-password')), matching: find.text(sameAsMaster)),
      findsOne,
    );
    expect(find.byKey(const Key('vault-create-step-1')), findsOneWidget);
    await fillNew(tester, newPassword);
    await tapKey(tester, 'vault-create-next');
    expect(find.byKey(const Key('vault-create-step-2')), findsOneWidget);
  });
}
