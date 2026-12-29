// M11 阶段 7：私密页面的保护，在模拟器上对本机起的全新实例跑（真的窗口、无障碍服务、系统截屏、息屏）：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791
//   adb reverse tcp:8791 tcp:8791
//   apps/mobile/android/gradlew -p apps/mobile/tool/a11y_probe assembleDebug
//   adb install -r apps/mobile/tool/a11y_probe/app/build/outputs/apk/debug/app-debug.apk
//   uv run --no-project python3.13 tool/screens.py --port 8791 --out build/screens/vault-guard -- \
//     flutter test integration_test/vault_guard_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// 模拟器要是 Android 14 起（截屏的通知、标为无障碍敏感），设了锁屏密码、录了指纹（securenote-m9：PIN 1111，1 号手指）。
// 无障碍服务用 tool/a11y_probe（M9 验证时写的探针）：一个没有声明为辅助工具的服务、一个声明了的（装的方式是 adb，
// 来源不可信，算冒充）。tool/screens.py 看到 `SNHOST` 在电脑上用 adb 查（窗口的截屏保护、设备里截的屏是不是黑的、
// 输入法拿到的设置、探针读到了什么）、开关探针，结果写回 App 的 cache/host/。
//
// 走一遍：
// - 登录、创建私密笔记本，写一篇带标记的私密笔记、一篇带另一个标记的普通笔记（对照）；
// - 截屏保护：普通页面上窗口没有 FLAG_SECURE；从笔记首页进私密笔记本有，设备里截的屏是黑的；回到首页没有；
// - 最近任务：从私密笔记直接进最近任务，卡片上是锁；回来揭开；
// - Activity 重建（打开「不保留活动」，回桌面再回来）：新的窗口照样有 FLAG_SECURE；
// - 截屏询问：按电源键加音量减截屏，弹出询问；允许一次、按指纹，窗口去掉了 FLAG_SECURE，顶上显示「截屏已允许」；再截一张，恢复；
// - 无障碍：开探针的普通服务，私密笔记马上盖住、提示，探针读不到标记；「继续」、按指纹，看得到了，探针仍然读不到
//   （标为敏感）；对照：普通笔记的标记读得到，选中文字的事件也收得到。看过普通笔记再打开私密笔记，树和事件里都没有标记。解锁着又开了第二个服务：再问，这次改用二级密码验证。上锁后再进来：
//   又问，锁着时不另外验证，解锁页上写着开着哪些服务。开冒充的服务：进私密笔记本时没有「继续」，取消回到笔记首页；
//   「去关闭」打开系统的无障碍设置，关掉之后回来直接进去；
// - 输入法：私密笔记本里的搜索框、普通区的搜索框、私密笔记的编辑页，输入法拿到的设置里有没有「不要个性化学习」；
// - 息屏：私密笔记开着时按电源键，私密笔记本立刻上锁；亮屏、按指纹解开锁屏，回来是解锁页、写着原因；
// - 移除实例。
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/core/editor/editor_runtime.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
import 'package:securenote/domain/library/library_actions.dart';
import 'package:securenote/domain/library/space.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/domain/vault/a11y_gate.dart';
import 'package:securenote/domain/vault/private_window.dart';
import 'package:securenote/domain/vault/vault_session.dart';
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_api/sn_api.dart';
import 'package:sn_store/sn_store.dart';

import 'editor_test.dart' show password, removeInstance;
import 'support/vault_entry.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const vaultPassword = 'Vault-Secret-2026!';
const package = 'cc.maxsky.securenote';
const probeService = 'dev.securenote.probe/.ProbeService';
const impostorService = 'dev.securenote.probe/.ToolProbeService';
const secondService = 'dev.securenote.probe/.SecondProbeService';

void log(String line) {
  // ignore: avoid_print
  print(line);
}

bool present(String key) => find.byKey(Key(key)).evaluate().isNotEmpty;

/// 等到条件成立，只用计时器等、不 pump（App 不在前台、息屏时也行）。帧策略是 fullyLive
Future<void> waitFor(
  Future<bool> Function() done, {
  required String what,
  Duration timeout = const Duration(seconds: 60),
}) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await Future<void>.delayed(const Duration(milliseconds: 250));
    if (await done()) return;
  }
  fail('timed out: $what');
}

Future<void> shot(WidgetTester tester, String name, {bool host = false}) async {
  await tester.pumpAndSettle();
  log('${host ? 'SNHOSTSHOT' : 'SNSHOT'} $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

Future<void> tapKey(WidgetTester tester, String key) async {
  await tester.tap(find.byKey(Key(key)));
  await tester.pumpAndSettle();
}

Future<void> back(WidgetTester tester) async {
  await tester.tap(find.byType(CupertinoNavigationBarBackButton).last);
  await tester.pumpAndSettle();
}

bool get resumed => WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed;

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy =
      LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('私密页面的保护：截屏保护、最近任务的遮罩、截屏询问、无障碍检查、输入法、息屏上锁', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final temp = await getTemporaryDirectory();
    var queries = 0;

    /// 在电脑上用 adb 查一下（tool/screens.py 的 host_query），等结果写回来
    Future<Map<String, Object?>> host(String query, [List<String> args = const []]) async {
      final name = 'q${++queries}';
      final file = File('${temp.path}/host/$name.json');
      log('SNHOST $package $name $query ${args.join(' ')}'.trimRight());
      await waitFor(() async => file.existsSync(), what: 'host $query (run the test through tool/screens.py)');
      final result = (jsonDecode(file.readAsStringSync()) as Map).cast<String, Object?>();
      file.deleteSync();
      if (result['error'] case final error?) fail('host $query: $error');
      return result;
    }

    /// 探针读到的屏幕内容里有没有 [marker]。WebView 的无障碍树要被查询过一次才建好（M9 实测）：查两遍，以第二遍为准
    Future<Map<String, Object?>> probe(String marker) async {
      await host('probe', [marker]);
      await Future<void>.delayed(const Duration(seconds: 1));
      return host('probe', [marker]);
    }

    /// 在阅读页里选中全部文字，看探针收到的事件里有没有 [marker]：事件和无障碍树是两条路，都要拦住
    Future<Map<String, Object?>> selectAndProbeEvents(String marker) async {
      final since = '${(await host('device-time'))['time']}';
      final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage, skipOffstage: false).first));
      final runtime = (container.read(editorEngineProvider) as EditorReady).runtime as WebEditorRuntime;
      for (final node in ['.sn-host p', '.sn-host']) {
        await runtime.controller.runJavaScript(
          'getSelection().removeAllRanges(); getSelection().selectAllChildren(document.querySelector(${jsonEncode(node)}))',
        );
        await Future<void>.delayed(const Duration(seconds: 1));
      }
      return host('probe-events', [since, marker]);
    }

    /// 窗口的截屏保护是不是 [secure]（设下去要一会儿：等一等）
    Future<void> expectSecure(bool secure, String where) async {
      for (var i = 0; i < 20; i++) {
        if ((await host('window'))['secure'] == secure) return;
        await Future<void>.delayed(const Duration(milliseconds: 300));
      }
      fail('FLAG_SECURE should be $secure: $where');
    }

    // 上次中途失败时探针可能还开着、「不保留活动」可能还开着
    await host('a11y', ['off']);
    await host('finish-activities', ['0']);

    // ---- 登录、创建私密笔记本，写一篇私密笔记、一篇普通笔记
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tapKey(tester, 'connect-next');
    await waitFor(() async => present('login-password'), what: 'login');
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tapKey(tester, 'login-submit');
    await waitFor(() async => find.byType(LibraryPage).evaluate().isNotEmpty, what: 'library');
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    final session = container.read(vaultSessionProvider.notifier);
    try {
      await session.commitCreation(await session.prepareCreation(vaultPassword), reauth: () async => fail('reauth'));
    } on ApiException catch (error) {
      // 同一个实例上再跑一次：私密笔记本已经建过了，用同一个二级密码解锁
      if (error.status != 409) rethrow;
      await session.refresh();
      await session.unlockWithPassword(vaultPassword);
    }
    await waitFor(() async => container.read(editorEngineProvider) is! EditorWarming, what: 'webview warm');

    final random = Random();
    final run = random.nextInt(1 << 20);
    final vaultMarker = 'VAULTMARK${random.nextInt(1 << 30)}';
    final normalMarker = 'NORMALMARK${random.nextInt(1 << 30)}';
    final vaultTitle = '保护测试 $run';
    final normalTitle = '普通的对照 $run';
    Future<void> write(Space space, String title, String marker) async {
      final writer = await container.read(libraryActionsProvider(space)).writer();
      await writer.createNote(
        title: title,
        body: NoteBody(format: 'markdown', markdown: '这一段带着标记：$marker\n', excerpt: '这一段带着标记', schemaVersion: 0),
      );
    }

    await write(Space.vault, vaultTitle, vaultMarker);
    await write(Space.normal, normalTitle, normalMarker);
    await container.read(syncControllerProvider.notifier).syncNow();
    await tester.pumpAndSettle();

    // ---- 截屏保护：普通页面没有；进私密笔记本有，设备里截的屏是黑的；打开私密笔记也有
    await expectSecure(false, 'notes tab');
    expect((await host('black'))['black'], isFalse, reason: '普通页面截得到内容');
    await openVault(tester);
    await expectSecure(true, 'vault page');
    await tester.tap(find.text(vaultTitle));
    await tester.pumpAndSettle();
    await waitFor(() async => present('note-webview'), what: 'vault note');
    await Future<void>.delayed(const Duration(seconds: 2));
    await expectSecure(true, 'vault note');
    expect((await host('black'))['black'], isTrue, reason: '设备里截私密笔记是黑的');
    await shot(tester, '70-vault-note');

    // ---- 截屏询问：电源键加音量减 → 询问 → 允许一次、按指纹 → 去掉保护、顶上一条 → 再截一张 → 恢复
    expect(container.read(privateWindowProvider).covered, isFalse);
    await host('screenshot');
    await waitFor(
      () async => present('screenshot-ask'),
      what: 'screenshot prompt (covered=${container.read(privateWindowProvider).covered})',
    );
    await shot(tester, '71-screenshot-ask');
    await tester.tap(find.byKey(const Key('screenshot-allow-once')));
    await tester.pump();
    await Future<void>.delayed(const Duration(seconds: 2));
    await shot(tester, '72-screenshot-auth', host: true);
    log('SNFINGER');
    await waitFor(() async => container.read(privateWindowProvider).allowance != null, what: 'screenshots allowed');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('screenshot-allowed')), findsOneWidget);
    await expectSecure(false, 'allowed once');
    expect((await host('black'))['black'], isFalse, reason: '放开之后截得到内容');
    await shot(tester, '73-screenshot-allowed');
    await host('screenshot');
    await waitFor(() async => container.read(privateWindowProvider).allowance == null, what: 'allowance ended');
    await expectSecure(true, 'after the allowed screenshot');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('screenshot-allowed')), findsNothing);
    expect(find.byKey(const Key('screenshot-ask')), findsNothing);

    // ---- 最近任务：从私密笔记直接进去，卡片是实时画面，上面是锁
    log('SNKEY KEYCODE_APP_SWITCH');
    await waitFor(() async => !resumed, what: 'recents');
    await Future<void>.delayed(const Duration(seconds: 2));
    expect(container.read(privateWindowProvider).covered, isTrue);
    await shot(tester, '74-recents-covered', host: true);
    log('SNFRONT $package');
    await waitFor(() async => resumed, what: 'back from recents');
    await waitFor(() async => !container.read(privateWindowProvider).covered, what: 'uncovered');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('vault-cover')), findsNothing);

    // ---- Activity 重建：新的窗口照样有截屏保护（Dart 不用再说一遍）
    await host('finish-activities', ['1']);
    log('SNKEY KEYCODE_HOME');
    await waitFor(() async => !resumed, what: 'home');
    await Future<void>.delayed(const Duration(seconds: 2));
    log('SNFRONT $package');
    await waitFor(() async => resumed, what: 'back from home');
    await host('finish-activities', ['0']);
    await tester.pumpAndSettle();
    await expectSecure(true, 'recreated activity');
    expect(present('note-webview'), isTrue, reason: '引擎常驻，页面还在');

    // ---- 无障碍：开着私密笔记时开了探针的普通服务 → 盖住、提示，探针读不到；继续、按指纹 → 看得到，探针仍然读不到
    await host('a11y', [probeService]);
    await waitFor(() async => present('vault-a11y-prompt'), what: 'a11y prompt');
    await tester.pumpAndSettle();
    await shot(tester, '75-a11y-prompt');
    expect((await probe(vaultMarker))['found'], isFalse, reason: '盖着：探针读不到私密笔记');
    await tester.tap(find.byKey(const Key('vault-a11y-continue')));
    await tester.pump();
    await Future<void>.delayed(const Duration(seconds: 2));
    await shot(tester, '76-a11y-verify', host: true);
    log('SNFINGER');
    await waitFor(() async => !container.read(a11yGateProvider).covering, what: 'a11y verified');
    await tester.pumpAndSettle();
    final sensitive = container.read(a11yGateProvider.notifier).sensitive;
    log('a11y sensitive=$sensitive');
    final readVault = await probe(vaultMarker);
    log('probe on vault note: $readVault');
    if (sensitive == true) {
      expect(readVault['found'], isFalse, reason: 'Android 14 起标为敏感：没声明辅助工具的服务读不到');
    }
    // 对照：普通笔记的标记读得到（探针是好的）
    await back(tester);
    await tapKey(tester, 'tab-notes');
    await tester.tap(find.text(normalTitle));
    await tester.pumpAndSettle();
    await waitFor(() async => present('note-webview'), what: 'normal note');
    await Future<void>.delayed(const Duration(seconds: 3));
    final readNormal = await probe(normalMarker);
    log('probe on normal note: $readNormal');
    expect(readNormal['found'], isTrue, reason: '普通页面不标敏感，探针读得到（对照）');
    final normalEvents = await selectAndProbeEvents(normalMarker);
    log('events on normal note: $normalEvents');
    expect(normalEvents['found'], isTrue, reason: '普通页面的事件探针收得到（对照）');
    await expectSecure(false, 'normal note');
    await back(tester);

    // ---- 解锁着又开了一个服务：再问；「继续」之后在指纹框上按返回（等于「改用二级密码」），输二级密码进去
    await openVault(tester);
    await host('a11y', ['$probeService:$secondService']);
    await waitFor(() async => present('vault-a11y-prompt'), what: 'prompt for the second service');
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('vault-a11y-continue')));
    await tester.pump();
    await Future<void>.delayed(const Duration(seconds: 2));
    log('SNBACK');
    await waitFor(() async => present('vault-a11y-password'), what: 'vault password dialog');
    await tester.pumpAndSettle();
    await shot(tester, '77-a11y-password');
    await tester.enterText(find.byKey(const Key('vault-a11y-password-field')), vaultPassword);
    await tester.tap(find.byKey(const Key('vault-a11y-password-submit')));
    await waitFor(() async => !container.read(a11yGateProvider).covering, what: 'verified with the vault password');
    await tester.pumpAndSettle();
    expect(find.text(vaultTitle), findsOneWidget);
    // WebView 刚显示过普通笔记，再打开私密笔记：不能带着「不敏感」过来，树和事件里都读不到
    if (sensitive == true) {
      await tester.tap(find.text(vaultTitle));
      await tester.pumpAndSettle();
      await waitFor(() async => present('note-webview'), what: 'vault note after a normal note');
      await Future<void>.delayed(const Duration(seconds: 3));
      expect((await probe(vaultMarker))['found'], isFalse, reason: '看过普通笔记之后，探针仍然读不到私密笔记');
      final vaultEvents = await selectAndProbeEvents(vaultMarker);
      log('events on vault note: $vaultEvents');
      expect(vaultEvents['found'], isFalse, reason: '选中私密笔记的文字，事件不发给没声明辅助工具的服务');
      await back(tester);
    }

    // ---- 上锁之后再进来：又问；锁着时「继续」不另外验证，解锁页上写着开着哪些服务，解锁就是验证
    await tapKey(tester, 'vault-lock');
    await tapKey(tester, 'tab-notes');
    await openVault(tester);
    await waitFor(() async => present('vault-a11y-prompt'), what: 'prompt after locking');
    await tapKey(tester, 'vault-a11y-continue');
    await waitFor(() async => present('vault-a11y-warning'), what: 'warning on the unlock page');
    await shot(tester, '78-a11y-unlock-warning');
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tester.tap(find.byKey(const Key('vault-unlock-submit')));
    await waitFor(() async => container.read(vaultSessionProvider).handle != null, what: 'unlocked again');
    await tester.pumpAndSettle();
    await tapKey(tester, 'tab-notes');

    // ---- 冒充的服务：没有「继续」，取消回到笔记首页；「去关闭」打开系统设置，关掉之后回来直接进去
    await host('a11y', [impostorService]);
    await tester.pumpAndSettle();
    await openVault(tester);
    await waitFor(() async => present('vault-a11y-impostor'), what: 'impostor prompt');
    await tester.pumpAndSettle();
    expect(present('vault-a11y-continue'), isFalse);
    await shot(tester, '79-a11y-impostor');
    await tapKey(tester, 'vault-a11y-cancel');
    await waitFor(() async => !container.read(a11yGateProvider).covering, what: 'cancelled');
    await tester.pumpAndSettle();
    expect(find.text(normalTitle), findsOneWidget);
    await openVault(tester);
    await waitFor(() async => present('vault-a11y-impostor'), what: 'impostor prompt again');
    await tester.tap(find.byKey(const Key('vault-a11y-settings')));
    await waitFor(() async => !resumed, what: 'system accessibility settings');
    await host('a11y', ['off']);
    log('SNBACK');
    await waitFor(() async => resumed, what: 'back from settings');
    await waitFor(() async => !container.read(a11yGateProvider).covering, what: 'entered after turning off');
    await tester.pumpAndSettle();
    expect(find.text(vaultTitle), findsOneWidget);

    // ---- 输入法：私密笔记本里的原生输入框不让学习；普通区的照常；编辑页的 WebView 看它给的是什么
    await tapKey(tester, 'library-search');
    await tester.tap(find.byKey(const Key('search-field')));
    await waitFor(() async => tester.view.viewInsets.bottom > 0, what: 'keyboard (vault search)');
    final vaultIme = await host('ime');
    log('ime vault search: $vaultIme');
    expect(vaultIme['package'], package);
    expect(vaultIme['noPersonalizedLearning'], isTrue);
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.pumpAndSettle();
    await back(tester);
    await tester.tap(find.text(vaultTitle));
    await tester.pumpAndSettle();
    await waitFor(() async => present('note-edit'), what: 'vault note again');
    await tapKey(tester, 'note-edit');
    await Future<void>.delayed(const Duration(seconds: 2));
    await tester.tapAt(tester.getTopLeft(find.byKey(const Key('note-webview'))) + const Offset(300, 30));
    await waitFor(() async => tester.view.viewInsets.bottom > 0, what: 'keyboard (vault editor)');
    final editorIme = await host('ime');
    log('ime vault editor (WebView): $editorIme');
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.pumpAndSettle();
    await back(tester);
    // 退出私密笔记本，用普通区首页的搜索
    await back(tester);
    await tapKey(tester, 'library-search');
    await tester.tap(find.byKey(const Key('search-field')));
    await waitFor(() async => tester.view.viewInsets.bottom > 0, what: 'keyboard (normal search)');
    final normalIme = await host('ime');
    log('ime normal search: $normalIme');
    expect(normalIme['noPersonalizedLearning'], isFalse);
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.pumpAndSettle();

    // ---- 息屏：私密笔记开着时按电源键，立刻上锁；亮屏、按指纹解开锁屏，回来是解锁页
    await back(tester);
    await openVault(tester);
    await waitFor(() async => present('vault-banner'), what: 'vault home again');
    await tester.tap(find.text(vaultTitle));
    await tester.pumpAndSettle();
    await waitFor(() async => present('note-webview'), what: 'vault note before sleep');
    log('SNKEY KEYCODE_SLEEP');
    await waitFor(() async => container.read(vaultSessionProvider).handle == null, what: 'locked on screen off');
    expect(container.read(vaultSessionProvider).lockReason, VaultLockReason.screenOff);
    await Future<void>.delayed(const Duration(seconds: 2));
    log('SNKEY KEYCODE_WAKEUP');
    await Future<void>.delayed(const Duration(seconds: 2));
    log('SNFINGER');
    await waitFor(() async => resumed, what: 'back after unlocking the phone', timeout: const Duration(seconds: 20));
    await waitFor(() async => !container.read(privateWindowProvider).covered, what: 'uncovered after screen on');
    await tester.pumpAndSettle();
    expect(find.text('息屏时已自动上锁。'), findsOneWidget);
    await shot(tester, '80-screen-off-locked');

    // ---- 移除实例
    await tapKey(tester, 'tab-notes');
    await removeInstance(tester);
  });
}
