// M11 阶段 5：指纹解锁私密笔记本、设置 · 私密笔记本，在模拟器上对本机起的全新实例跑（真的 Keystore、系统的指纹框、
// 真的 Argon2id）：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --port 8791 --out build/screens/fingerprint -- \
//     flutter test integration_test/vault_device_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// 模拟器要设了锁屏密码、录了 1 号手指（securenote-m9：Android 17，PIN 1111）。私密笔记本留在服务端上，每次要重新起实例。
// tool/screens.py 看到 `SNFINGER` 按 1 号手指，`SNNET offline|online` 去掉、恢复端口转发，`SNSHOT` 截屏，
// `SNHOSTSHOT` 从电脑上截（系统的指纹框在设备里截屏是黑的）。
//
// 走一遍：
// - 登录，创建私密笔记本（直接调会话，向导的截图在 vault_screens_test），写两篇私密笔记，同步上去；
// - 设置 · 私密笔记本：打开指纹解锁（指纹框，按手指），服务端登记了凭据；关掉再打开；
// - 立即上锁，从笔记首页进私密笔记本：指纹框自动弹出，按手指解开，服务端也换到了解锁态；
// - 断网：按手指解开、打开笔记、写一篇；联网：同步时用凭据续上，推上去；
// - 修改二级密码、重新生成恢复密钥（各走一遍，截图）；
// - 指纹解锁失效：删掉 Keystore 里的密钥（去掉锁屏密码时系统也这样删），解锁页说明改用二级密码，用二级密码解开；
// - 移除实例。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:securenote/core/editor/editor_runtime.dart';
import 'package:securenote/core/platform/vault_key.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
import 'package:securenote/domain/instances/instance_api.dart';
import 'package:securenote/domain/instances/instances_controller.dart';
import 'package:securenote/domain/library/library_actions.dart';
import 'package:securenote/domain/library/space.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/domain/vault/vault_device.dart';
import 'package:securenote/domain/vault/vault_session.dart';
import 'package:securenote/domain/vault/vault_setup.dart' show recoveryKeyGroupCount;
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_api/sn_api.dart';
import 'package:sn_store/sn_store.dart';

import 'editor_test.dart' show password, removeInstance;
import 'support/vault_entry.dart';
import 'support/settings_nav.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const vaultPassword = 'Vault-Secret-2026!';
const newVaultPassword = 'Vault-Secret-2027?';

void log(String line) {
  // ignore: avoid_print
  print(line);
}

AppLifecycleState? get lifecycle => WidgetsBinding.instance.lifecycleState;

bool present(String key) => find.byKey(Key(key)).evaluate().isNotEmpty;

/// 等到条件成立，只用计时器等、不 pump（指纹框开着时 App 不在前台，pump 可能等不到下一帧）。帧策略是 fullyLive
Future<void> waitFor(
  bool Function() done, {
  required String what,
  Duration timeout = const Duration(seconds: 90),
}) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await Future<void>.delayed(const Duration(milliseconds: 200));
    if (done()) return;
  }
  fail('timed out: $what');
}

/// 和 [waitFor] 一样，条件要查本地库这类异步的
Future<void> waitForAsync(Future<bool> Function() done, {required String what}) async {
  final deadline = DateTime.now().add(const Duration(seconds: 90));
  while (DateTime.now().isBefore(deadline)) {
    await Future<void>.delayed(const Duration(milliseconds: 300));
    if (await done()) return;
  }
  fail('timed out: $what');
}

/// 截一张图：打印标记，等 tool/screens.py 截完。[host]：从电脑上截（系统的指纹框）
Future<void> shot(WidgetTester tester, String name, {bool host = false}) async {
  if (!host) await tester.pumpAndSettle();
  log('${host ? 'SNHOSTSHOT' : 'SNSHOT'} $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

Future<void> tapKey(WidgetTester tester, String key) async {
  await tester.tap(find.byKey(Key(key)));
  await tester.pumpAndSettle();
}

Future<void> scrollTo(WidgetTester tester, String key) async {
  await tester.scrollUntilVisible(find.byKey(Key(key)), 200, scrollable: find.byType(Scrollable).first);
  await Scrollable.ensureVisible(tester.element(find.byKey(Key(key))), alignment: 0.5);
  await tester.pumpAndSettle();
}

/// 等系统的指纹框盖上来（App 失去焦点），截一张
Future<void> waitForPrompt(WidgetTester tester, String name) async {
  await waitFor(() => lifecycle != AppLifecycleState.resumed, what: 'prompt $name');
  await Future<void>.delayed(const Duration(seconds: 1));
  await shot(tester, name, host: true);
}

/// 按 1 号手指，等指纹框关上
Future<void> touchFinger(WidgetTester tester) async {
  log('SNFINGER');
  await waitFor(() => lifecycle == AppLifecycleState.resumed, what: 'finger accepted');
  await tester.pumpAndSettle();
}

Future<void> back(WidgetTester tester) async {
  await tester.tap(find.byType(CupertinoNavigationBarBackButton).last);
  await tester.pumpAndSettle();
}

NoteBody markdown(String text) =>
    NoteBody(format: 'markdown', markdown: text, excerpt: text.split('\n').first, schemaVersion: 0);

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy =
      LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('指纹解锁私密笔记本、设置 · 私密笔记本', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tapKey(tester, 'connect-next');
    await waitFor(() => present('login-password'), what: 'login');
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tapKey(tester, 'login-submit');
    await waitFor(() => find.byType(LibraryPage).evaluate().isNotEmpty, what: 'library');
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    final session = container.read(vaultSessionProvider.notifier);
    final instanceId = container.read(instancesProvider).currentId!;
    Future<VaultStatus> serverStatus() => container.read(instanceApiProvider)((api) => api.vault.getVault());
    Future<int> pending() async {
      final db = (await container.read(currentStoreProvider.future))!;
      return (await db.select(db.pendingMutations).get()).length;
    }

    // 创建私密笔记本（登录不久，服务端不要求再次验证），写两篇，同步上去
    final prepared = await session.prepareCreation(vaultPassword);
    await session.commitCreation(prepared, reauth: () async => fail('reauth required'));
    final writer = await container.read(libraryActionsProvider(Space.vault)).writer();
    final diary = await writer.createFolder(name: '日记');
    final checkup = await writer.createNote(
      folderId: diary,
      title: '体检报告 2026',
      body: markdown('血压、血糖都正常。下次复查是明年三月。\n\n- 身高 175\n- 体重 68'),
    );
    await writer.createNote(title: '家里的 Wi-Fi', body: markdown('客厅的路由器背面有初始密码。'));
    await container.read(syncControllerProvider.notifier).syncNow();
    await waitForAsync(() async => await pending() == 0, what: 'pushed');

    // 设置 · 安全 · 私密笔记本：打开指纹解锁
    await openSettings(tester, 'security');
    await scrollTo(tester, 'settings-vault-recovery');
    await shot(tester, '40-settings-vault');
    await tester.tap(find.byKey(const Key('settings-vault-fingerprint')));
    await waitForPrompt(tester, '41-enable-prompt');
    await touchFinger(tester);
    await waitFor(() => container.read(vaultSessionProvider).deviceUnlock == true, what: 'fingerprint on');
    expect((await serverStatus()).deviceUnlock, isTrue);
    await shot(tester, '42-settings-fingerprint-on');

    // 关掉：服务端的凭据作废；再打开
    await tapKey(tester, 'settings-vault-fingerprint');
    await waitFor(() => container.read(vaultSessionProvider).deviceUnlock == false, what: 'fingerprint off');
    expect((await serverStatus()).deviceUnlock, isFalse);
    await tester.tap(find.byKey(const Key('settings-vault-fingerprint')));
    await waitForPrompt(tester, '41b-enable-prompt-again');
    await touchFinger(tester);
    await waitFor(() => container.read(vaultSessionProvider).deviceUnlock == true, what: 'fingerprint on again');

    // 立即上锁；从笔记首页进私密笔记本，指纹框自动弹出，按手指解开
    await tapKey(tester, 'settings-vault-lock');
    expect((await serverStatus()).unlocked, isFalse);
    await shot(tester, '43-settings-locked');
    await tapKey(tester, 'tab-notes');
    await openVault(tester);
    await waitForPrompt(tester, '44-unlock-prompt');
    await touchFinger(tester);
    await waitFor(() => present('vault-banner'), what: 'unlocked by fingerprint');
    final status = await serverStatus();
    expect(status.unlocked, isTrue);
    await shot(tester, '45-unlocked');

    // 断网：手动上锁（不自动弹），按手指解开，打开笔记，写一篇
    await tapKey(tester, 'vault-lock');
    await shot(tester, '46-unlock-page');
    log('SNNET offline');
    await Future<void>.delayed(const Duration(seconds: 2));
    await tester.tap(find.byKey(const Key('vault-unlock-fingerprint')));
    await waitForPrompt(tester, '47-offline-prompt');
    await touchFinger(tester);
    await waitFor(() => present('vault-banner'), what: 'unlocked offline');
    await shot(tester, '48-offline-unlocked');
    await tapKey(tester, 'folder-$diary');
    await tapKey(tester, 'note-$checkup');
    await waitFor(() => present('vault-note-badge'), what: 'note');
    final engine = container.read(editorEngineProvider);
    if (engine is EditorReady) {
      final runtime = engine.runtime as WebEditorRuntime;
      final deadline = DateTime.now().add(const Duration(seconds: 20));
      while (DateTime.now().isBefore(deadline)) {
        await tester.pump(const Duration(milliseconds: 200));
        final found = await runtime.controller.runJavaScriptReturningResult(
          "document.querySelector('.sn-host.is-viewer li') !== null",
        );
        if (found == true) break;
      }
    }
    await Future<void>.delayed(const Duration(seconds: 1));
    await shot(tester, '49-offline-note');
    await back(tester);
    await back(tester);
    final offline = await (await container.read(libraryActionsProvider(Space.vault)).writer()).createNote(
      title: '断网时写的',
      body: markdown('飞机上记的一笔。'),
    );
    await waitFor(() => present('note-$offline'), what: 'offline note');
    expect(await pending(), greaterThan(0));

    // 联网：同步时服务端没有解锁态（上过锁），用凭据续上，推上去
    log('SNNET online');
    await Future<void>.delayed(const Duration(seconds: 2));
    await container.read(syncControllerProvider.notifier).syncNow();
    await waitForAsync(() async => await pending() == 0, what: 'pushed after reconnect');
    expect((await serverStatus()).unlocked, isTrue);
    expect(present('vault-banner'), isTrue);

    // 修改二级密码
    await openSettings(tester, 'security');
    await scrollTo(tester, 'settings-vault-password');
    await tapKey(tester, 'settings-vault-password');
    await shot(tester, '50-change-password');
    await tester.enterText(find.byKey(const Key('vault-current-password')), vaultPassword);
    await tester.enterText(find.byKey(const Key('vault-new-password')), newVaultPassword);
    await tester.enterText(find.byKey(const Key('vault-new-password-confirm')), newVaultPassword);
    FocusManager.instance.primaryFocus?.unfocus();
    await shot(tester, '51-change-password-filled');
    await tester.tap(find.byKey(const Key('vault-change-submit')));
    await waitFor(() => !present('vault-password-page'), what: 'password changed');
    await tester.pumpAndSettle();

    // 重新生成恢复密钥
    await scrollTo(tester, 'settings-vault-recovery');
    await tapKey(tester, 'settings-vault-recovery');
    await shot(tester, '52-regenerate-verify');
    await tester.enterText(find.byKey(const Key('vault-regenerate-password')), newVaultPassword);
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.tap(find.byKey(const Key('vault-regenerate-verify')));
    await waitFor(() => present('vault-regenerate-step-2'), what: 'new recovery key');
    await shot(tester, '53-regenerate-show');
    // 显示的各组（按列排、带序号，不带短横线）
    final groups = [
      for (var i = 0; i < recoveryKeyGroupCount; i++)
        tester.widget<Text>(find.byKey(Key('recovery-key-group-$i'))).data!,
    ];
    await tapKey(tester, 'recovery-saved');
    await tapKey(tester, 'vault-regenerate-to-confirm');
    final fields = find.byWidgetPredicate(
      (widget) =>
          widget.key is ValueKey<String> && (widget.key! as ValueKey<String>).value.startsWith('recovery-group-'),
    );
    for (final element in fields.evaluate().toList()) {
      final key = element.widget.key! as ValueKey<String>;
      await tester.enterText(find.byKey(key), groups[int.parse(key.value.substring('recovery-group-'.length))]);
    }
    FocusManager.instance.primaryFocus?.unfocus();
    await shot(tester, '54-regenerate-confirm');
    await tester.tap(find.byKey(const Key('vault-regenerate-finish')));
    await waitFor(() => !present('vault-recovery-page'), what: 'recovery key replaced');
    await tester.pumpAndSettle();

    // 指纹解锁失效：Keystore 里的密钥没了（去掉锁屏密码时系统会删；新增指纹后是失效，走同一条路）
    await ChannelVaultKey().delete(vaultKeyAlias(instanceId));
    await scrollTo(tester, 'settings-vault-lock');
    await tapKey(tester, 'settings-vault-lock');
    // 「笔记」里开着私密笔记本：切回去是解锁页
    await tapKey(tester, 'tab-notes');
    await waitFor(() => present('vault-device-problem'), what: 'invalidated');
    expect(present('vault-unlock-fingerprint'), isFalse);
    expect((await serverStatus()).deviceUnlock, isFalse);
    await shot(tester, '55-fingerprint-invalidated');
    // 用新的二级密码解开
    await tester.enterText(find.byKey(const Key('vault-password')), newVaultPassword);
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.tap(find.byKey(const Key('vault-unlock-submit')));
    await waitFor(() => present('vault-banner'), what: 'unlocked with the new password');
    await tester.pumpAndSettle();

    // 移除实例，回到连接页（下一次从头开始；指纹解锁的数据块、密钥都跟着删掉）
    await tapKey(tester, 'tab-notes');
    await removeInstance(tester);
  });
}
