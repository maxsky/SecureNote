// 打开实例的本地库：随机的文件名和密钥存在安全存储里；清除数据（安全存储清空）之后换名字、重建；
// 安全存储里的名字被改坏了不用；密钥对不上时重建。真实的文件，放在临时目录里。
// M12 阶段 4（D44）：密钥由 Keystore 里只在手机解锁时可用的密钥包着（假的，fake_device_keystore.dart）：手机锁着时库先关着、
// 不删；包它的密钥没了时删库重建、记一条通知；以前存的明文密钥照样打得开。
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/data/instances/instance_store.dart';
import 'package:securenote/data/store/store_keys.dart';
import 'package:securenote/data/store/store_opener.dart';
import 'package:sn_store/sn_store.dart';

import 'support/fake_device_keystore.dart';

const id = '1b4e28ba-2fa1-11d2-883f-0016d3cca427';

void main() {
  late Directory root;
  late InstanceRegistry registry;
  late MemorySecretStore store;
  late InstanceSecretsStore secrets;
  late FakeDeviceKeystore keystore;
  late StoreKeys keys;

  setUp(() {
    root = Directory.systemTemp.createTempSync('sn-opener-');
    registry = InstanceRegistry(root);
    store = MemorySecretStore();
    secrets = InstanceSecretsStore(store);
    keystore = FakeDeviceKeystore();
    keys = StoreKeys(store: store, secrets: secrets, keystore: keystore);
  });
  tearDown(() => root.deleteSync(recursive: true));

  List<String> files() =>
      [for (final entity in registry.instanceDir(id).listSync()) entity.uri.pathSegments.last]..sort();

  Future<StoreDatabase> open() => openInstanceStore(registry: registry, secrets: secrets, keys: keys, id: id);

  test('第一次打开：随机起一个 .sn 的文件名，和密钥一起存进安全存储；再打开还是它，数据都在', () async {
    var db = await open();
    await LocalLibrary(db).createFolder(name: '工作');
    await db.close();
    final name = await secrets.readDatabaseFile(id);
    expect(name, matches(storeFilePattern));
    // 包好的形式（手机设了锁屏密码、设置开着）
    expect(StoredKey.parse(await secrets.readDatabaseKey(id)), isA<WrappedKey>());
    expect(files().where((f) => f.endsWith('.db')), isEmpty);
    expect(files(), contains(name));

    db = await open();
    expect((await db.select(db.folders).get()).single.name, '工作');
    await db.close();
    expect(await secrets.readDatabaseFile(id), name);
  });

  test('安全存储清空（卸载重装、清除数据）之后换一个名字，旧的库文件删掉', () async {
    var db = await open();
    await db.close();
    final old = await secrets.readDatabaseFile(id);
    store.values.clear();
    db = await open();
    await db.close();
    final fresh = await secrets.readDatabaseFile(id);
    expect(fresh, isNot(old));
    expect(files().where((f) => f.startsWith(old!)), isEmpty);
  });

  test('安全存储里的名字不合写法（被改过）：不用它，重新起名', () async {
    var db = await open();
    await db.close();
    await secrets.writeDatabaseFile(id, '../../evil.db');
    db = await open();
    await db.close();
    expect(await secrets.readDatabaseFile(id), matches(storeFilePattern));
    expect(File('${root.path}/evil.db').existsSync(), isFalse);
  });

  test('密钥对不上：删掉重建，换新的密钥和名字', () async {
    var db = await open();
    await LocalLibrary(db).createFolder(name: '工作');
    await db.close();
    await keys.write(id, newDatabaseKey());
    db = await open();
    expect(await db.select(db.folders).get(), isEmpty);
    await db.close();
    expect(files().where((f) => f.endsWith('.sn')), hasLength(1));
  });

  test('移除实例时连同密钥和文件名一起清掉', () async {
    final db = await open();
    await db.close();
    await secrets.clear(id);
    expect(await secrets.readDatabaseKey(id), isNull);
    expect(await secrets.readDatabaseFile(id), isNull);
  });

  group('只在手机解锁时可用（D44）', () {
    test('设置关着、没有锁屏密码时存明文', () async {
      await keys.saveSetting(false);
      var db = await open();
      await db.close();
      expect(StoredKey.parse(await secrets.readDatabaseKey(id)), isA<PlainKey>());

      await secrets.clear(id);
      await keys.saveSetting(true);
      keystore
        ..sdk = 34
        ..secure = false;
      db = await open();
      await db.close();
      expect(StoredKey.parse(await secrets.readDatabaseKey(id)), isA<PlainKey>());
    });

    test('手机锁着：库先关着、不删；解锁后打开，数据都在', () async {
      var db = await open();
      await LocalLibrary(db).createFolder(name: '工作');
      await db.close();
      final name = await secrets.readDatabaseFile(id);

      keystore.locked = true;
      db = await open();
      expect(db.suspended, isTrue);
      expect(files(), contains(name));
      await expectLater(db.resume(), throwsA(isA<StoreLockedException>()));

      keystore.locked = false;
      await db.resume();
      expect((await db.select(db.folders).get()).single.name, '工作');
      await db.close();
      expect(await secrets.readDatabaseFile(id), name);
    });

    test('包住密钥的那把没了（去掉锁屏密码，Android 14）：删库重建，通知里写明上次关库时几个改动没推上去', () async {
      var db = await open();
      await LocalLibrary(db).createFolder(name: '工作');
      await secrets.writeDatabasePending(id, await db.pendingCount());
      await db.close();
      final old = await secrets.readDatabaseFile(id);

      keystore
        ..sdk = 34
        ..removeScreenLock();
      db = await open();
      expect(await db.select(db.folders).get(), isEmpty);
      final notice = (await db.select(db.syncNotices).get()).single;
      expect(notice.kind, NoticeKind.storeReset);
      expect(notice.code, '1');
      await db.close();
      expect(await secrets.readDatabaseFile(id), isNot(old));
      expect(files().where((f) => f.startsWith(old!)), isEmpty);
      // 没有锁屏密码了：新的密钥存明文
      expect(StoredKey.parse(await secrets.readDatabaseKey(id)), isA<PlainKey>());
    });

    test('以前存的明文密钥照样打得开（升级之前的库）', () async {
      await keys.saveSetting(false);
      var db = await open();
      await LocalLibrary(db).createFolder(name: '工作');
      await db.close();
      await keys.saveSetting(true);
      db = await open();
      expect((await db.select(db.folders).get()).single.name, '工作');
      await db.close();
    });
  });
}
