// 本地库的密钥只在手机解锁时可用（M12 阶段 4，D44），在模拟器或真机上走一遍，对本机起的真实实例：
//
// 1. 登录、同步。库密钥存的是包好的形式；设置里这一项开着（截图）。
// 2. 断网时新建一个文件夹（推不上去），息屏：App 的进程里本地库的文件都关了（/proc/<pid>/fd），记下 1 个没推上去。
// 3. 锁着时联网，跑一次后台同步的入口：跳过，服务端没有那个文件夹，库文件照样关着。
// 4. 解锁：库打开，文件夹推上去。
// 5. SN_CLEAR_PIN=1 时去掉锁屏密码，分两段，各自之后设回锁屏密码（回到前台时库密钥又包起来，首页的提示消失）：
//    a. 照真实的顺序：手机解锁着、App 在后台时去掉，再回到 App。库开着，用手里的库密钥换成明文，改动推上去，
//       首页提示「只在手机解锁时打开」暂时不起作用（截图）。
//    b. 库关着时：息屏，锁着时去掉，再亮屏。密钥还在、能用的（Android 17）：换成明文、改动推上去；被删了的（Android 14）
//       或者还在但解不开的（Android 10）：库删掉重建、从服务端重新同步，通知写明 1 个改动丢了（截图）。
//    去掉锁屏密码时系统也会删掉录过的指纹：录了指纹的模拟器（securenote-m9）上不要这样跑。
// 6. 移除实例。
//
//   node --import tsx tool/test-instance.ts --port 8791 && adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --out build/screens/local-data-<设备> --port 8791 -- \
//     flutter test integration_test/local_data_test.dart -d emulator-5554 \
//     --dart-define=SN_BASE_URL=http://localhost:8791 --dart-define=SN_PIN=1111 [--dart-define=SN_CLEAR_PIN=1]
//
// 真机（ANDROID_SERIAL 设成手机）：不传 SN_PIN、不加 SN_CLEAR_PIN，息屏由 adb 按，要解锁时脚本打印提示，由人用指纹或锁屏密码解开。
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/data/instances/instance_store.dart';
import 'package:securenote/data/store/store_keys.dart';
import 'package:securenote/domain/instances/instances_controller.dart';
import 'package:securenote/domain/library/library_actions.dart';
import 'package:securenote/domain/library/space.dart';
import 'package:securenote/domain/sync/background_sync.dart';
import 'package:securenote/domain/sync/local_data.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_device/sn_device.dart';
import 'package:sn_store/sn_store.dart';

import 'editor_test.dart' show removeInstance;
import 'support/settings_nav.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const pin = String.fromEnvironment('SN_PIN');
const clearPin = String.fromEnvironment('SN_CLEAR_PIN') == '1';
const package = 'cc.maxsky.securenote';

/// 和 tool/test-instance.ts 的 TEST_PASSWORD 一致
const password = 'correct horse battery staple 中文口令';

void log(String line) => debugPrint(line);

/// 等到条件成立，只用计时器等、不 pump（息屏时也行）。帧策略是 fullyLive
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

Future<void> shot(WidgetTester tester, String name) async {
  await tester.pumpAndSettle();
  log('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

/// 「Web」：另一个会话，查服务端上有哪些文件夹
Future<ApiClient> webClient() async {
  final client = ApiClient(baseUrl: baseUrl);
  final params = await client.call((api) => api.auth.getAuthParams());
  final crypto = await sc.SnCrypto.init();
  final auth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
  final grant = await client.call(
    (api) => api.auth.login(
      body: LoginRequest(loginAuth: auth, deviceName: 'local_data_test (web)', client: ClientKind.app),
    ),
  );
  client.token = grant.token;
  return client;
}

Future<Set<String>> serverFolderNames(ApiClient web) async {
  final names = <String>{};
  var cursor = 0;
  while (true) {
    final page = await web.call((api) => api.sync.getSyncChanges(scope: SyncScope.normal, cursor: cursor));
    for (final folder in page.folders) {
      if (folder.deletedAt == null) names.add(folder.name);
    }
    cursor = page.nextCursor;
    if (!page.hasMore) return names;
  }
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy =
      LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('本地库只在手机解锁时打开：息屏关库、锁着时后台跳过、解锁后打开；去掉锁屏密码', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    const keystore = ChannelDeviceKeystore();
    final status = await keystore.status();
    log('SNTEST device sdk=${status.sdk} secure=${status.secure}');
    // 模拟器上用 adb 输 PIN 解锁、去掉和设回锁屏密码要用它；真机上由人来解锁，不用传（tool/screens.py 打印提示）
    if (clearPin) expect(pin, isNotEmpty, reason: 'pass --dart-define=SN_PIN=<the lock screen PIN>');
    expect(status.secure, isTrue, reason: 'set a lock screen PIN on the device first');
    final temp = await getTemporaryDirectory();
    var queries = 0;

    Future<Map<String, Object?>> host(String query, [List<String> args = const []]) async {
      final name = 'l${++queries}';
      final file = File('${temp.path}/host/$name.json');
      log('SNHOST $package $name $query ${args.join(' ')}'.trimRight());
      await waitFor(() async => file.existsSync(), what: 'host $query (run the test through tool/screens.py)');
      final result = (jsonDecode(file.readAsStringSync()) as Map).cast<String, Object?>();
      file.deleteSync();
      if (result['error'] case final error?) fail('host $query: $error');
      return result;
    }

    Future<List<String>> openStoreFiles() async => ((await host('fds'))['files']! as List).cast<String>();

    final web = await webClient();
    final run = DateTime.now().millisecondsSinceEpoch.toRadixString(36);

    // ---- 1. 登录、同步
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await waitFor(() async => find.byKey(const Key('login-password')).evaluate().isNotEmpty, what: 'login page');
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tester.tap(find.byKey(const Key('login-submit')));
    await waitFor(() async => find.byType(LibraryPage).evaluate().isNotEmpty, what: 'library');
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    final id = container.read(instancesProvider).currentId!;
    final secrets = InstanceSecretsStore(SystemSecretStore());
    final db = (await container.read(currentStoreProvider.future))!;
    await waitFor(() async => container.read(syncControllerProvider).status == SyncStatus.ok, what: 'the first sync');
    expect(await openStoreFiles(), isNotEmpty);

    Future<void> settingsShot(String name) async {
      await openSettings(tester, 'security');
      final toggle = find.byKey(const Key('settings-unlocked-only'));
      await tester.scrollUntilVisible(toggle, 200, scrollable: find.byType(Scrollable).first);
      // 小节的标题也要在画面里：开关放到屏幕的三分之一处
      await Scrollable.ensureVisible(tester.element(toggle), alignment: 0.3);
      await shot(tester, name);
      await tester.tap(find.byKey(const Key('tab-notes')));
      await tester.pumpAndSettle();
    }

    expect(StoredKey.parse(await secrets.readDatabaseKey(id)), isA<WrappedKey>());
    // 会话令牌也是包好的（2026-12-08 安全自查）：安全存储里读出来的是 k1:…，不是令牌本身
    Future<String?> rawToken() => SystemSecretStore().read('instance.$id.session_token');
    expect(await rawToken(), startsWith(sealedSecretPrefix));
    expect(container.read(localDataGuardProvider).setting, UnlockedOnlyState.on);
    await settingsShot('10-settings-local-data');

    // ---- 2. 断网时新建、息屏：库关了
    final actions = container.read(libraryActionsProvider(Space.normal));
    log('SNNET offline');
    await Future<void>.delayed(const Duration(seconds: 1));
    final first = '锁屏前建的 $run';
    await actions.createFolder(first);
    log('SNKEY KEYCODE_SLEEP');
    await waitFor(() async => db.suspended, what: 'the store closes after the screen turns off');
    expect(container.read(localDataGuardProvider).suspended, isTrue);
    expect(await openStoreFiles(), isEmpty);
    expect(await secrets.readDatabasePending(id), 1);
    expect((await keystore.status()).locked, isTrue);

    // ---- 3. 锁着时后台同步跳过
    log('SNNET online');
    await Future<void>.delayed(const Duration(seconds: 1));
    final started = DateTime.now();
    await runBackgroundSync();
    log('SNTEST background sync while locked took ${DateTime.now().difference(started).inMilliseconds} ms');
    expect(await serverFolderNames(web), isNot(contains(first)));
    expect(await openStoreFiles(), isEmpty);

    // ---- 4. 解锁：库打开，推上去
    await host('unlock', [if (pin.isNotEmpty) pin]);
    await waitFor(() async => !db.suspended, what: 'the store opens after unlocking');
    expect(await openStoreFiles(), isNotEmpty);
    await waitFor(() async => (await serverFolderNames(web)).contains(first), what: 'the folder reaches the server');
    expect(await db.pendingCount(), 0);

    // ---- 5. 去掉锁屏密码
    if (clearPin) {
      Future<void> setPinBack() async {
        await host('pin', ['set', pin]);
        log('SNKEY KEYCODE_HOME');
        await Future<void>.delayed(const Duration(seconds: 2));
        log('SNFRONT $package');
        await waitFor(
          () async => StoredKey.parse(await secrets.readDatabaseKey(id)) is WrappedKey,
          what: 'the key is wrapped again',
        );
        await waitFor(
          () async => find.byKey(const Key('home-lock-removed')).evaluate().isEmpty,
          what: 'the notice goes away with the screen lock back',
        );
      }

      // ---- 5a. 照真实的顺序：手机解锁着、App 在后台，去掉锁屏密码（系统设置里要先输一次旧密码），再回到 App。
      // 库开着，手里有库密钥：Keystore 里那把就算被删了（Android 12 到 14），也换成明文保住，改动推上去
      log('SNNET offline');
      await Future<void>.delayed(const Duration(seconds: 1));
      final whileOpen = '库开着时建的 $run';
      await actions.createFolder(whileOpen);
      log('SNKEY KEYCODE_HOME');
      await Future<void>.delayed(const Duration(seconds: 2));
      await host('pin', ['clear', pin]);
      final deletedWhileOpen = await keystore.keyInfo() == null;
      log(
        'SNTEST sdk=${status.sdk}: removing the screen lock while unlocked ${deletedWhileOpen ? 'deleted' : 'kept'} the key',
      );
      log('SNNET online');
      log('SNFRONT $package');
      await waitFor(
        () async => StoredKey.parse(await secrets.readDatabaseKey(id)) is PlainKey,
        what: 'the key is unwrapped with the copy in hand',
      );
      // 会话令牌跟着换成明文，不用重新登录
      await waitFor(
        () async => !(await rawToken() ?? sealedSecretPrefix).startsWith(sealedSecretPrefix),
        what: 'token',
      );
      expect(container.read(instancesProvider).current?.needsLogin, isFalse);
      expect(db.suspended, isFalse);
      await waitFor(() async => (await serverFolderNames(web)).contains(whileOpen), what: 'the folder is pushed');
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('home-lock-removed')), findsOneWidget);
      await shot(tester, '25-lock-removed-notice');
      await settingsShot('30-settings-no-screen-lock');
      await setPinBack();

      // ---- 5b. 库关着时密钥没了：息屏，锁着时去掉锁屏密码，再亮屏。各版本：Android 17 密钥还在，换成明文、改动推上去；
      // Android 14 密钥被删，Android 10 密钥还在但再也解不开（锁着时去掉才会这样），都删库重建、通知写明丢了 1 个
      log('SNNET offline');
      await Future<void>.delayed(const Duration(seconds: 1));
      final whileClosed = '库关着时建的 $run';
      await actions.createFolder(whileClosed);
      log('SNKEY KEYCODE_SLEEP');
      await waitFor(() async => db.suspended, what: 'the store closes again');
      await host('pin', ['clear', pin]);
      final deleted = await keystore.keyInfo() == null;
      log('SNTEST sdk=${status.sdk}: removing the screen lock while locked ${deleted ? 'deleted' : 'kept'} the key');
      log('SNNET online');
      await host('unlock');
      StoreDatabase? rebuilt;
      // 读当前的状态，不 await future：库正在重建时，那个 future 可能等不到
      await waitFor(() async {
        final current = container.read(currentStoreProvider);
        if (current.value case final fresh? when !identical(fresh, db) && !current.isLoading) {
          rebuilt = fresh;
          return true;
        }
        return !db.suspended && identical(current.value, db);
      }, what: 'the store opens again or is rebuilt');
      if (rebuilt case final fresh?) {
        log('SNTEST sdk=${status.sdk}: the store was rebuilt');
        // 排查：新库和 provider 现在给的是不是同一个、查询会不会卡住
        final now = container.read(currentStoreProvider);
        log(
          'SNTEST rebuilt store: same as provider ${identical(now.value, fresh)}, provider loading ${now.isLoading}, '
          'error ${now.hasError}, suspended ${fresh.suspended}',
        );
        try {
          final probe = await fresh.select(fresh.syncNotices).get().timeout(const Duration(seconds: 10));
          log('SNTEST rebuilt store answers: ${probe.length} notices');
        } on TimeoutException {
          log('SNTEST rebuilt store: the query timed out');
          final later = container.read(currentStoreProvider);
          log('SNTEST provider now: same ${identical(later.value, fresh)}, loading ${later.isLoading}');
        }
        await waitFor(
          () async => (await fresh.select(fresh.syncNotices).get()).any((n) => n.kind == NoticeKind.storeReset),
          what: 'the rebuild notice',
        );
        final notice = (await fresh.select(fresh.syncNotices).get()).firstWhere((n) => n.kind == NoticeKind.storeReset);
        expect(notice.code, '1');
        await waitFor(
          () async => (await fresh.select(fresh.folders).get()).any((f) => f.name == whileOpen),
          what: 'synced again from the server',
        );
        expect(await serverFolderNames(web), isNot(contains(whileClosed)));
        await tester.pumpAndSettle();
        expect(find.textContaining('1 个未上传的改动丢失'), findsOneWidget);
        await shot(tester, '20-store-reset-notice');
      } else {
        log('SNTEST sdk=${status.sdk}: the store opened with the old key');
        expect(StoredKey.parse(await secrets.readDatabaseKey(id)), isA<PlainKey>());
        await waitFor(() async => (await serverFolderNames(web)).contains(whileClosed), what: 'the folder is pushed');
      }
      expect(StoredKey.parse(await secrets.readDatabaseKey(id)), isA<PlainKey>());
      // 会话令牌：这个进程读过，手里有，换成明文（进程被结束过、密钥又被删了时才要重新登录）
      expect(await rawToken(), isNot(startsWith(sealedSecretPrefix)));
      expect(container.read(instancesProvider).current?.needsLogin, isFalse);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('home-lock-removed')), findsOneWidget);
      await setPinBack();
      // 设回锁屏密码：又包起来
      await waitFor(() async => (await rawToken() ?? '').startsWith(sealedSecretPrefix), what: 'token wrapped again');
    }

    // ---- 6. 移除实例
    await removeInstance(tester);
  }, timeout: const Timeout(Duration(minutes: 15)));
}
