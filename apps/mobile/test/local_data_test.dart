// 本地库的密钥只在手机解锁时可用（M12 阶段 4，D44，local_data.dart）：息屏时关库（有没上传的先同步一次、停同步、记下待推送的条数），
// 关着的时候写入等着，手机解锁后打开、写进去、接着同步，开着的页面原样还在；设置关着、手机没设锁屏密码时不关；
// 设置里的开关和说明；去掉锁屏密码后首页的提示；本地库重建后的通知。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/data/instances/instance_store.dart';
import 'package:securenote/data/store/store_keys.dart';
import 'package:securenote/domain/library/library_actions.dart';
import 'package:securenote/domain/library/space.dart';
import 'package:securenote/domain/sync/local_data.dart';
import 'package:sn_store/sn_store.dart';

import 'support/app_harness.dart';
import 'support/fake_instance.dart';
import 'support/library_helpers.dart';

void main() {
  testWidgets('息屏关库、解锁打开：关着时写入等着，解锁后写进去、接着同步；开着的笔记页原样还在', (tester) async {
    final h = await pumpLoggedIn(tester);
    final db = storeOf(h);
    final actions = h.container.read(libraryActionsProvider(Space.normal));
    await openWelcome(tester);
    expect(find.text('欢迎'), findsWidgets);
    int pushCount() => h.server.requests.where((r) => r.options.uri.path == '/api/v1/sync/push').length;
    await actions.createFolder('生活');
    await tester.pump();
    final beforeScreenOff = pushCount();

    // 息屏，手机锁上：还有没上传的改动，关库之前先同步一次，推上去了
    h.keystore.locked = true;
    h.window.turnScreenOff();
    await tester.pumpAndSettle();
    expect(db.suspended, isTrue);
    expect(h.container.read(localDataGuardProvider).suspended, isTrue);
    expect(pushCount(), greaterThan(beforeScreenOff));
    expect(h.secrets.values['instance.$instanceId.db_pending'], '0');
    final pushes = pushCount();

    // 关着的时候写入等着；过了同步的间隔也不同步
    var written = false;
    final writing = actions.createFolder('旅行').then((_) => written = true);
    await tester.pump(const Duration(seconds: 90));
    expect(written, isFalse);
    expect(pushCount(), pushes);

    // 亮屏，还锁着：接着关着
    h.window.turnScreenOn();
    await tester.pumpAndSettle();
    expect(db.suspended, isTrue);

    // 解锁：打开、写进去、同步把两个文件夹推上去
    h.keystore.locked = false;
    h.window.unlockPhone();
    await tester.pumpAndSettle();
    await writing;
    expect(written, isTrue);
    expect(db.suspended, isFalse);
    expect(h.container.read(localDataGuardProvider).suspended, isFalse);
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect(pushCount(), greaterThan(pushes));
    expect(await db.pendingCount(), 0);
    expect(find.text('欢迎'), findsWidgets);
  });

  testWidgets('息屏时推不上去（断网）：照常关库，记下 1 个没上传', (tester) async {
    final h = await pumpLoggedIn(tester);
    final db = storeOf(h);
    h.server.routes.remove('POST $origin/api/v1/sync/push');
    await h.container.read(libraryActionsProvider(Space.normal)).createFolder('生活');
    await tester.pump();
    h.keystore.locked = true;
    h.window.turnScreenOff();
    await tester.pumpAndSettle();
    expect(db.suspended, isTrue);
    expect(h.secrets.values['instance.$instanceId.db_pending'], '1');
  });

  testWidgets('回到前台时手机已经解锁（解锁的广播在后台没送到）：照样打开', (tester) async {
    final h = await pumpLoggedIn(tester);
    final db = storeOf(h);
    h.keystore.locked = true;
    h.window.turnScreenOff();
    await tester.pumpAndSettle();
    expect(db.suspended, isTrue);
    h.keystore.locked = false;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(db.suspended, isFalse);
  });

  testWidgets('设置关着、手机没设锁屏密码：息屏不关库', (tester) async {
    final h = await pumpLoggedIn(tester);
    final db = storeOf(h);
    for (final setup in <void Function()>[
      () => h.secrets.values[unlockedOnlySettingKey] = 'off',
      () {
        h.secrets.values.remove(unlockedOnlySettingKey);
        h.keystore.secure = false;
      },
    ]) {
      setup();
      h.window.turnScreenOff();
      await tester.pumpAndSettle();
      expect(db.suspended, isFalse);
    }
  });

  testWidgets('去掉锁屏密码后回到 App：首页提示这一项暂时不起作用；知道了就关掉，App 重开也不再出；设回锁屏密码时自动去掉', (tester) async {
    final h = await pumpLoggedIn(
      tester,
      prepare: (h) async {
        final keys = StoreKeys(store: h.secrets, secrets: InstanceSecretsStore(h.secrets), keystore: h.keystore);
        await keys.write(instanceId, newDatabaseKey());
      },
    );
    expect(find.byKey(const Key('home-lock-removed')), findsNothing);

    void resume() {
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    }

    // Android 17：密钥还在，库密钥换成明文，提示一次
    h.keystore.removeScreenLock();
    resume();
    await tester.pumpAndSettle();
    expect(StoredKey.parse(await InstanceSecretsStore(h.secrets).readDatabaseKey(instanceId)), isA<PlainKey>());
    expect(find.text('手机没有锁屏密码，「只在手机解锁时打开」暂不生效，设回锁屏密码后自动恢复。'), findsOneWidget);
    await tapKey(tester, 'home-lock-removed-dismiss');
    expect(find.byKey(const Key('home-lock-removed')), findsNothing);
    resume();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('home-lock-removed')), findsNothing);
    expect(h.secrets.values.containsKey(lockScreenRemovedNoticeKey), isFalse);

    // 设回锁屏密码：又包起来，没有提示；再去掉一次又提示；设回去时提示自动去掉
    h.keystore.secure = true;
    resume();
    await tester.pumpAndSettle();
    expect(StoredKey.parse(await InstanceSecretsStore(h.secrets).readDatabaseKey(instanceId)), isA<WrappedKey>());
    h.keystore.removeScreenLock();
    resume();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('home-lock-removed')), findsOneWidget);
    h.keystore.secure = true;
    resume();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('home-lock-removed')), findsNothing);
    expect(h.secrets.values.containsKey(lockScreenRemovedNoticeKey), isFalse);
  });

  testWidgets('从没设过锁屏密码的手机：库密钥本来就是明文，不提示', (tester) async {
    await pumpLoggedIn(
      tester,
      prepare: (h) async {
        h.keystore.secure = false;
        final keys = StoreKeys(store: h.secrets, secrets: InstanceSecretsStore(h.secrets), keystore: h.keystore);
        await keys.write(instanceId, newDatabaseKey());
      },
    );
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('home-lock-removed')), findsNothing);
  });

  group('设置 · 本地数据', () {
    Future<void> openLocalData(WidgetTester tester) async {
      await openSettings(tester, 'security');
      await tester.scrollUntilVisible(
        find.byKey(const Key('settings-unlocked-only')),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
    }

    String footer(WidgetTester tester) => tester
        .widget<Text>(
          find.descendant(of: find.byKey(const Key('settings-unlocked-only-footer')), matching: find.byType(Text)),
        )
        .data!;

    CupertinoSwitch toggle(WidgetTester tester) =>
        tester.widget<CupertinoSwitch>(find.byKey(const Key('settings-unlocked-only')));

    testWidgets('默认开着；Android 17 上不提去掉锁屏密码的事，Android 14 上提醒先同步', (tester) async {
      final h = await pumpLoggedIn(tester);
      await openLocalData(tester);
      expect(toggle(tester).value, isTrue);
      expect(footer(tester), startsWith('手机锁着时本地数据读不出来'));
      expect(footer(tester), isNot(contains('去掉锁屏密码前')));

      h.keystore.sdk = 34;
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(footer(tester), contains('去掉锁屏密码前，先在这一页点「立即同步」'));
    });

    testWidgets('关掉：库密钥换成明文，Keystore 里的那把删掉；再打开又包起来', (tester) async {
      final h = await pumpLoggedIn(
        tester,
        prepare: (h) async {
          final keys = StoreKeys(store: h.secrets, secrets: InstanceSecretsStore(h.secrets), keystore: h.keystore);
          await keys.write(instanceId, newDatabaseKey());
        },
      );
      final secrets = InstanceSecretsStore(h.secrets);
      expect(StoredKey.parse(await secrets.readDatabaseKey(instanceId)), isA<WrappedKey>());
      await openLocalData(tester);
      await tester.tap(find.byKey(const Key('settings-unlocked-only')));
      await tester.pumpAndSettle();
      expect(toggle(tester).value, isFalse);
      expect(footer(tester), startsWith('关着时，开机解锁过一次后'));
      expect(StoredKey.parse(await secrets.readDatabaseKey(instanceId)), isA<PlainKey>());
      expect(h.keystore.hasKey, isFalse);

      await tester.tap(find.byKey(const Key('settings-unlocked-only')));
      await tester.pumpAndSettle();
      expect(toggle(tester).value, isTrue);
      expect(StoredKey.parse(await secrets.readDatabaseKey(instanceId)), isA<WrappedKey>());
    });

    testWidgets('手机没设锁屏密码：开着但说明不起作用', (tester) async {
      await pumpLoggedIn(tester, prepare: (h) => h.keystore.secure = false);
      await openLocalData(tester);
      expect(toggle(tester).value, isTrue);
      expect(footer(tester), '手机没有设锁屏密码，这一项不起作用；设了锁屏密码之后自动生效。');
    });
  });

  testWidgets('本地库重建后的通知：写明丢了几个改动；不知道几个时不说数', (tester) async {
    final h = await pumpLoggedIn(tester);
    final db = storeOf(h);
    await db.addNotice(NoticeKind.storeReset, entity: 'library', title: '', code: '3', now: 1);
    await tester.pumpAndSettle();
    expect(find.text('本地数据的密钥失效（可能去掉了锁屏密码），已重新同步，3 个未上传的改动丢失。'), findsOneWidget);
    await db.delete(db.syncNotices).go();
    await db.addNotice(NoticeKind.storeReset, entity: 'library', title: '', now: 2);
    await tester.pumpAndSettle();
    expect(find.textContaining('未上传的改动（如有）已丢失'), findsOneWidget);
  });
}
