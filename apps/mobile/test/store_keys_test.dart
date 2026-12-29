// 本地库密钥的两种形式和换形式（M12 阶段 4，D44，store_keys.dart）：设置、锁屏密码变了之后换成该用的形式；
// 包它的密钥被系统删掉时（Android 12 到 14 去掉锁屏密码），开着的库靠手里的那一份保住，关着的记为丢了。
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/data/instances/instance_store.dart';
import 'package:securenote/data/store/store_keys.dart';
import 'package:sn_device/sn_device.dart';
import 'package:sn_store/sn_store.dart';

import 'support/fake_device_keystore.dart';

const a = '1b4e28ba-2fa1-11d2-883f-0016d3cca427';
const b = '2c5f39cb-3fb2-22e3-994f-1127e4ddb538';

void main() {
  late MemorySecretStore store;
  late InstanceSecretsStore secrets;
  late FakeDeviceKeystore keystore;
  late StoreKeys keys;

  setUp(() {
    store = MemorySecretStore();
    secrets = InstanceSecretsStore(store);
    keystore = FakeDeviceKeystore();
    keys = StoreKeys(store: store, secrets: secrets, keystore: keystore);
  });

  Future<StoredKey?> stored(String id) async => StoredKey.parse(await secrets.readDatabaseKey(id));

  test('认得两种形式；别的写法当作没有', () {
    final hex = newDatabaseKey();
    expect(StoredKey.parse(hex), isA<PlainKey>().having((k) => k.hex, 'hex', hex));
    expect(StoredKey.parse('k1:AQ==:AgM='), isA<WrappedKey>());
    expect(StoredKey.parse(null), isNull);
    expect(StoredKey.parse('k1:not base64:x'), isNull);
    expect(StoredKey.parse('ABC'), isNull);
  });

  test('设置默认开着；三种情况', () async {
    expect(await keys.state(), UnlockedOnlyState.on);
    keystore.secure = false;
    expect(await keys.state(), UnlockedOnlyState.noLockScreen);
    await keys.saveSetting(false);
    expect(await keys.state(), UnlockedOnlyState.off);
  });

  test('包好的读得出原来的密钥；手机锁着时报锁着；包它的没了报丢了', () async {
    final hex = newDatabaseKey();
    await keys.write(a, hex);
    expect(await stored(a), isA<WrappedKey>());
    expect(await keys.read(a), hex);
    keystore.locked = true;
    await expectLater(keys.read(a), throwsA(isA<StoreLockedException>()));
    keystore
      ..locked = false
      ..sdk = 34
      ..removeScreenLock();
    await expectLater(
      keys.read(a),
      throwsA(isA<StoreKeyLostException>().having((e) => e.reason, 'reason', DeviceKeyError.notFound)),
    );
  });

  test('升级之后第一次启动：明文的包起来；关掉设置：换回明文', () async {
    await keys.saveSetting(false);
    final hexA = newDatabaseKey();
    final hexB = newDatabaseKey();
    await keys.write(a, hexA);
    await keys.write(b, hexB);
    expect(await stored(a), isA<PlainKey>());

    await keys.saveSetting(true);
    var report = await keys.reconcile([a, b]);
    expect(report.wrapped, [a, b]);
    expect(await stored(a), isA<WrappedKey>());
    expect(await keys.read(b), hexB);

    await keys.saveSetting(false);
    report = await keys.reconcile([a, b]);
    expect(report.unwrapped, [a, b]);
    expect(await stored(a), isA<PlainKey>().having((k) => k.hex, 'hex', hexA));
  });

  test('手机锁着时不换', () async {
    await keys.saveSetting(false);
    await keys.write(a, newDatabaseKey());
    await keys.saveSetting(true);
    keystore.locked = true;
    final report = await keys.reconcile([a]);
    expect(report.wrapped, isEmpty);
    expect(await stored(a), isA<PlainKey>());
  });

  group('去掉锁屏密码', () {
    test('Android 14，库开着：密钥被系统删了，用开着的库手里的那一份换成明文；另一个关着的丢了', () async {
      keystore.sdk = 34;
      final hexA = newDatabaseKey();
      await keys.write(a, hexA);
      await keys.write(b, newDatabaseKey());
      expect(await keys.read(a, hold: true), hexA);

      keystore.removeScreenLock();
      final report = await keys.reconcile([a, b]);
      expect(report.unwrapped, [a]);
      expect(report.lost, [b]);
      expect(await stored(a), isA<PlainKey>().having((k) => k.hex, 'hex', hexA));
      expect(await stored(b), isA<WrappedKey>());
    });

    test('Android 14，库关着（release 过）：丢了', () async {
      keystore.sdk = 34;
      await keys.write(a, newDatabaseKey());
      await keys.read(a, hold: true);
      keys.release(a);
      keystore.removeScreenLock();
      expect((await keys.reconcile([a])).lost, [a]);
    });

    test('Android 17：密钥还在，换成明文；再设上锁屏密码又包起来', () async {
      final hex = newDatabaseKey();
      await keys.write(a, hex);
      keystore.removeScreenLock();
      expect(keystore.hasKey, isTrue);
      expect((await keys.reconcile([a])).unwrapped, [a]);
      expect(await stored(a), isA<PlainKey>());

      keystore.secure = true;
      expect((await keys.reconcile([a])).wrapped, [a]);
      expect(await keys.read(a), hex);
    });

    test('Android 14，库开着期间去掉又设回锁屏密码（App 没回到前台）：用手里的那一份重新包', () async {
      keystore.sdk = 34;
      final hex = newDatabaseKey();
      await keys.write(a, hex);
      await keys.read(a, hold: true);
      keystore.removeScreenLock();
      keystore.secure = true;
      expect((await keys.reconcile([a])).wrapped, [a]);
      expect(await keys.read(a), hex);
    });
  });

  test('解不开、原因不明：有锁屏密码时照样报错（下次再试），没有锁屏密码时按失效处理（等不到解锁的那一刻）', () async {
    keystore.sdk = 29;
    await keys.write(a, newDatabaseKey());
    keystore.broken = true;
    await expectLater(
      keys.read(a),
      throwsA(isA<DeviceKeyException>().having((e) => e.error, 'error', DeviceKeyError.failed)),
    );
    keystore.secure = false;
    await expectLater(
      keys.read(a),
      throwsA(isA<StoreKeyLostException>().having((e) => e.reason, 'reason', DeviceKeyError.failed)),
    );
  });

  test('报「锁着」：有锁屏密码时等解锁，没有锁屏密码时按失效处理', () async {
    keystore.sdk = 31;
    await keys.write(a, newDatabaseKey());
    keystore.reportsLocked = true;
    await expectLater(keys.read(a), throwsA(isA<StoreLockedException>()));
    keystore.secure = false;
    await expectLater(
      keys.read(a),
      throwsA(isA<StoreKeyLostException>().having((e) => e.reason, 'reason', DeviceKeyError.locked)),
    );
  });

  test('包不上（比如正好锁上了）：先存明文，下次再包', () async {
    keystore.locked = true;
    final hex = newDatabaseKey();
    await keys.write(a, hex);
    expect(await stored(a), isA<PlainKey>());
    keystore.locked = false;
    expect((await keys.reconcile([a])).wrapped, [a]);
    expect(await keys.read(a), hex);
  });

  group('会话令牌这几样（2026-12-08 安全自查：和库密钥一样只在手机解锁时解得开）', () {
    late InstanceSecretsStore sealed;
    late StoreKeys sealedKeys;
    const session = InstanceSecrets(
      sessionToken: 'session-token-1',
      deviceToken: 'device-token-1',
      kdf: '{"m":65536}',
      access: AccessToken('client-id', 'client-secret'),
    );

    setUp(() {
      sealed = InstanceSecretsStore(store, sealer: KeystoreSecretSealer(store, keystore));
      sealedKeys = StoreKeys(store: store, secrets: sealed, keystore: keystore);
    });

    test('存的是包好的（KDF 参数不是机密，照旧明文），读得出原来的；手机锁着时报锁着', () async {
      await sealed.save(a, session);
      for (final name in ['session_token', 'device_token', 'access_client_id', 'access_client_secret']) {
        expect(store.values['instance.$a.$name'], startsWith('k1:'), reason: name);
      }
      expect(store.values['instance.$a.kdf'], '{"m":65536}');
      expect(store.values.values.join(), isNot(contains('session-token-1')));
      final loaded = await InstanceSecretsStore(store, sealer: KeystoreSecretSealer(store, keystore)).load(a);
      expect((loaded.sessionToken, loaded.deviceToken), ('session-token-1', 'device-token-1'));
      expect(loaded.access?.clientSecret, 'client-secret');
      keystore.locked = true;
      await expectLater(
        InstanceSecretsStore(store, sealer: KeystoreSecretSealer(store, keystore)).load(a),
        throwsA(isA<StoreLockedException>()),
      );
    });

    test('设置关着、没有锁屏密码时存明文；换形式时跟着库密钥一起换', () async {
      await sealedKeys.saveSetting(false);
      await sealed.save(a, session);
      expect(store.values['instance.$a.session_token'], 'session-token-1');
      await sealedKeys.saveSetting(true);
      await sealedKeys.reconcile([a]);
      expect(store.values['instance.$a.session_token'], startsWith('k1:'));
      keystore.removeScreenLock();
      final report = await sealedKeys.reconcile([a]);
      expect(report.tokensLost, isEmpty);
      expect(store.values['instance.$a.session_token'], 'session-token-1');
    });

    test('Android 14 去掉锁屏密码：读过的（手里有）换成明文，不用重新登录；没读过的丢了、删掉，要重新登录', () async {
      keystore.sdk = 34;
      await sealed.save(a, session);
      await sealed.save(b, session);
      // 新起的进程里只读过 a
      final fresh = InstanceSecretsStore(store, sealer: KeystoreSecretSealer(store, keystore));
      final freshKeys = StoreKeys(store: store, secrets: fresh, keystore: keystore);
      expect((await fresh.load(a)).sessionToken, 'session-token-1');
      keystore.removeScreenLock();
      final report = await freshKeys.reconcile([a, b]);
      expect(report.tokensLost, [b]);
      expect(store.values['instance.$a.session_token'], 'session-token-1');
      expect(store.values.containsKey('instance.$b.session_token'), isFalse);
      expect((await fresh.load(b)).sessionToken, isNull);
    });

    test('包它的密钥没了、还没来得及换形式时读：手里有就换成明文，没有就当作没登录', () async {
      keystore.sdk = 34;
      await sealed.save(a, session);
      keystore.removeScreenLock();
      // 同一个进程（存的时候记下了明文）：照样读得出，换形式时换成明文
      expect((await sealed.load(a)).sessionToken, 'session-token-1');
      expect((await sealedKeys.reconcile([a])).tokensLost, isEmpty);
      expect(store.values['instance.$a.session_token'], 'session-token-1');
      // 新起的进程：解不开、手里也没有
      keystore.secure = true;
      await sealed.save(b, session);
      keystore.removeScreenLock();
      expect(
        (await InstanceSecretsStore(store, sealer: KeystoreSecretSealer(store, keystore)).load(b)).sessionToken,
        isNull,
      );
    });

    test('包不上时先存明文，下次换形式时再包', () async {
      keystore.locked = true;
      await sealed.save(a, session);
      expect(store.values['instance.$a.session_token'], 'session-token-1');
      keystore.locked = false;
      await sealedKeys.reconcile([a]);
      expect(store.values['instance.$a.session_token'], startsWith('k1:'));
    });
  });
}
