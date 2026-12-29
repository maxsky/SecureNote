// M11 阶段 4 的界面截图：私密笔记本的创建向导、首页、解不开的条目、文件夹、笔记页、搜索、解锁页。
// 对本机起的全新实例跑，每到一页打印一行 `SNSHOT <名字>`，tool/screens.py 看到就用 adb 截屏：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --out build/screens/vault -- \
//     flutter test integration_test/vault_screens_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// 二级密码的派生是真的 Argon2id（64 MiB、3 轮）。里面的内容由 App 自己写（加密后写进本地库、推上去）；
// 「解不开的条目」是直接往本地库里放的一行别的钥匙加密的密文，只为看样子。结束时移除实例。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:securenote/core/editor/editor_runtime.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
import 'package:securenote/domain/library/library_actions.dart';
import 'package:securenote/domain/library/space.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/domain/vault/vault_setup.dart' show recoveryKeyGroupCount;
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_crypto/vault_items.dart';
import 'package:sn_store/sn_store.dart';

import 'support/vault_entry.dart';
import 'support/settings_nav.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');

/// 和 tool/test-instance.ts 的 TEST_PASSWORD 一致
const password = 'correct horse battery staple 中文口令';
const vaultPassword = 'Vault-Secret-2026!';

Future<void> pumpUntil(WidgetTester tester, bool Function() done, {int seconds = 90}) async {
  final deadline = DateTime.now().add(Duration(seconds: seconds));
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 200));
    if (done()) return;
  }
  fail('timed out');
}

bool shown(String key) => find.byKey(Key(key)).evaluate().isNotEmpty;

Future<void> shot(WidgetTester tester, String name) async {
  await tester.pumpAndSettle();
  // ignore: avoid_print
  print('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

Future<void> tap(WidgetTester tester, String key) async {
  await tester.tap(find.byKey(Key(key)));
  await tester.pumpAndSettle();
}

Future<void> back(WidgetTester tester) async {
  await tester.tap(find.byType(CupertinoNavigationBarBackButton).last);
  await tester.pumpAndSettle();
}

NoteBody markdown(String text) =>
    NoteBody(format: 'markdown', markdown: text, excerpt: text.split('\n').first, schemaVersion: 0);

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('私密笔记本的各页', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    FocusManager.instance.primaryFocus?.unfocus();
    await shot(tester, '18-connect');
    await tester.tap(find.byKey(const Key('connect-next')));
    await pumpUntil(tester, () => shown('login-password'));
    await tester.enterText(find.byKey(const Key('login-password')), password);
    FocusManager.instance.primaryFocus?.unfocus();
    await shot(tester, '19-login');
    await tester.tap(find.byKey(const Key('login-submit')));
    await pumpUntil(tester, () => find.byType(LibraryPage).evaluate().isNotEmpty);
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));

    // 创建向导
    await openVault(tester);
    await pumpUntil(tester, () => shown('vault-create-step-1'));
    await shot(tester, '20-create-intro');
    await tester.enterText(find.byKey(const Key('vault-new-password')), vaultPassword);
    await tester.enterText(find.byKey(const Key('vault-new-password-confirm')), vaultPassword);
    FocusManager.instance.primaryFocus?.unfocus();
    await shot(tester, '21-create-password');
    await tester.tap(find.byKey(const Key('vault-create-next')));
    await pumpUntil(tester, () => shown('vault-create-step-2'));
    await shot(tester, '22-recovery-key');
    // 显示的各组（按列排、带序号，不带短横线）
    final groups = [
      for (var i = 0; i < recoveryKeyGroupCount; i++)
        tester.widget<Text>(find.byKey(Key('recovery-key-group-$i'))).data!,
    ];
    final recoveryKey = groups.join('-');
    await tap(tester, 'recovery-saved');
    await tap(tester, 'vault-create-to-confirm');
    await shot(tester, '23-confirm-empty');
    final fields = find.byWidgetPredicate(
      (widget) =>
          widget.key is ValueKey<String> && (widget.key! as ValueKey<String>).value.startsWith('recovery-group-'),
    );
    for (final element in fields.evaluate().toList()) {
      final key = element.widget.key! as ValueKey<String>;
      final index = int.parse(key.value.substring('recovery-group-'.length));
      await tester.enterText(find.byKey(key), groups[index]);
    }
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.tap(find.byKey(const Key('vault-create-finish')));
    // 登录不久，服务端一般不要求再次验证；要的话截一张再输主密码
    await pumpUntil(tester, () => shown('reauth-dialog') || shown('vault-banner'));
    if (shown('reauth-dialog')) {
      await shot(tester, '24a-reauth');
      await tester.enterText(find.byKey(const Key('reauth-password')), password);
      await tap(tester, 'reauth-submit');
      await pumpUntil(tester, () => shown('vault-banner'));
    }
    await shot(tester, '24-home-empty');

    // 里面的内容：加密后写进本地库，同步推上去
    final actions = container.read(libraryActionsProvider(Space.vault));
    final writer = await actions.writer();
    final diary = await writer.createFolder(name: '日记');
    final papers = await writer.createFolder(name: '证件和账户');
    await writer.createNote(
      folderId: diary,
      title: '体检报告 2026',
      body: markdown('血压、血糖都正常。下次复查是明年三月。\n\n- 身高 175\n- 体重 68'),
    );
    await writer.createNote(folderId: diary, title: '十二月', body: markdown('这个月搬了家，新的地址先记在这里。'));
    await writer.createNote(folderId: papers, title: '护照', body: markdown('有效期到 2031 年。复印件在抽屉里。'));
    await writer.createNote(title: '家里的 Wi-Fi', body: markdown('客厅的路由器背面有初始密码。'));
    await writer.updateNote(await writer.createNote(title: '想对自己说的话', body: markdown('慢慢来，比较快。')), pinned: true);
    // 一行别的钥匙加密的（解不开）
    final crypto = await sc.SnCrypto.init();
    final other = VaultKeyring(crypto, instanceId: '0', vkId: '0', vaultKey: crypto.generateKey());
    final broken = uuidv7();
    final made = other.newDek(broken);
    final db = writer.db;
    await db
        .into(db.vaultNotes)
        .insert(
          VaultNotesCompanion.insert(
            id: broken,
            metaEnc: other.sealNoteMeta(made.dek, broken, const NoteMeta(title: 'x')),
            wrappedDek: made.wrapped,
            format: 'markdown',
            pinned: false,
            schemaVersion: 0,
            createdAt: 1790000000000,
            updatedAt: 1790000000000,
          ),
        );
    other.dispose();
    await container.read(syncControllerProvider.notifier).syncNow();
    await pumpUntil(tester, () => shown('folder-$diary'));
    await shot(tester, '25-home');
    await tap(tester, 'vault-broken');
    await shot(tester, '26-broken');
    await tester.tap(find.byKey(Key('vault-broken-purge-$broken')));
    await tester.pumpAndSettle();
    await tap(tester, 'vault-broken-purge-confirm');
    await pumpUntil(tester, () => !shown('vault-broken-sheet'));

    await tap(tester, 'folder-$diary');
    await shot(tester, '27-folder');
    await tester.tap(find.text('体检报告 2026'));
    await pumpUntil(tester, () => shown('vault-note-badge'));
    // 阅读视图第一次用时要加载渲染器：等它画出列表再截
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
    await shot(tester, '28-note');
    await tap(tester, 'note-edit');
    await Future<void>.delayed(const Duration(seconds: 1));
    await shot(tester, '29-note-edit');
    await tap(tester, 'note-done');
    await back(tester);
    await back(tester);

    await tap(tester, 'library-search');
    await tester.enterText(find.byKey(const Key('search-field')), '复印件');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    FocusManager.instance.primaryFocus?.unfocus();
    await shot(tester, '30-search');
    await back(tester);

    await tap(tester, 'vault-lock');
    await pumpUntil(tester, () => shown('vault-unlock'));
    await shot(tester, '31-unlock');
    await tester.enterText(find.byKey(const Key('vault-password')), 'not the password');
    await tester.tap(find.byKey(const Key('vault-unlock-submit')));
    await pumpUntil(tester, () => shown('vault-unlock-error'), seconds: 120);
    FocusManager.instance.primaryFocus?.unfocus();
    await shot(tester, '32-unlock-wrong');
    await tap(tester, 'vault-unlock-switch');
    await shot(tester, '33-unlock-recovery');
    await tester.enterText(find.byKey(const Key('vault-recovery-key')), recoveryKey.toLowerCase());
    await tester.tap(find.byKey(const Key('vault-unlock-submit')));
    await pumpUntil(tester, () => shown('vault-banner'));
    await shot(tester, '34-unlocked-again');

    // 普通区看不到私密笔记本里的东西
    await tap(tester, 'tab-notes');
    expect(find.text('体检报告 2026'), findsNothing);
    final normal = await container.read(libraryActionsProvider(Space.normal)).writer();
    final normalId = await normal.createNote(title: '普通的一篇', body: markdown('普通区的正文'));
    await pumpUntil(tester, () => shown('note-$normalId'));
    await shot(tester, '35-normal-home');
    await tap(tester, 'note-$normalId');
    await Future<void>.delayed(const Duration(seconds: 2));
    await shot(tester, '36-normal-note');
    await tap(tester, 'note-share');
    await shot(tester, '37-share-sheet');
    // 点面板外面关掉
    await tester.tapAt(const Offset(200, 80));
    await tester.pumpAndSettle();
    await back(tester);

    // 移除实例，回到连接页（下一次从头开始）
    await openSettingsTop(tester);
    await tap(tester, 'settings-instances');
    final row = find.byWidgetPredicate(
      (widget) => widget.key is ValueKey<String> && (widget.key! as ValueKey<String>).value.startsWith('instance-'),
    );
    await tester.drag(row.first, const Offset(-300, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('移除').last);
    await tester.pumpAndSettle();
    await tap(tester, 'instances-remove-confirm');
    await pumpUntil(tester, () => shown('connect-address'));
  });
}
