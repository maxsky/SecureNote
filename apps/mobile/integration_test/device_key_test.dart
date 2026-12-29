// 本地库密钥的包装在这台设备上的表现（M12 阶段 4，D44）：Keystore 里「只在手机解锁时可用」的那把密钥，在手机解锁着、
// 锁着、再解开时，以及（可选）去掉锁屏密码、再设回去时，包和解开各是什么结果。每一步打印一行 `SNPROBE {...}`，
// 记进 docs/15-mobile-client.md 第 4.7 节末尾的表。只断言 D44 依赖的：解锁着时包得上、解得开；锁着时解不开、错误是 locked。
// 去掉锁屏密码之后各版本是什么样子正是要实测的，不断言。
//
// 要经 tool/screens.py 跑：锁屏、解锁、改锁屏密码在电脑上用 adb 做。模拟器要设了锁屏密码。
//
//   uv run --no-project python3.13 tool/screens.py -- flutter test integration_test/device_key_test.dart \
//     -d emulator-5554 --dart-define=SN_PIN=1111 [--dart-define=SN_CLEAR_PIN=1]
//
// SN_CLEAR_PIN=1：还去掉锁屏密码、再设回去。系统去掉锁屏密码时会删掉录过的指纹，录了指纹的模拟器（securenote-m9）上不要这样跑。
// 跑完删掉 Keystore 里的这把密钥。
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:sn_device/sn_device.dart';

const package = 'cc.maxsky.securenote';
const pin = String.fromEnvironment('SN_PIN');
const clearPin = String.fromEnvironment('SN_CLEAR_PIN') == '1';

void log(String line) => debugPrint(line);

Future<void> waitFor(
  Future<bool> Function() done, {
  required String what,
  Duration timeout = const Duration(seconds: 30),
}) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await Future<void>.delayed(const Duration(milliseconds: 250));
    if (await done()) return;
  }
  fail('timed out: $what');
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Keystore：只在手机解锁时可用的密钥', (tester) async {
    expect(pin, isNotEmpty, reason: 'pass --dart-define=SN_PIN=<the lock screen PIN>');
    const keystore = ChannelDeviceKeystore();
    final temp = await getTemporaryDirectory();
    var queries = 0;

    Future<Map<String, Object?>> host(String query, [List<String> args = const []]) async {
      final name = 'k${++queries}';
      final file = File('${temp.path}/host/$name.json');
      log('SNHOST $package $name $query ${args.join(' ')}'.trimRight());
      await waitFor(() async => file.existsSync(), what: 'host $query (run the test through tool/screens.py)');
      final result = (jsonDecode(file.readAsStringSync()) as Map).cast<String, Object?>();
      file.deleteSync();
      if (result['error'] case final error?) fail('host $query: $error');
      return result;
    }

    void probe(String step, Map<String, Object?> result) => log('SNPROBE ${jsonEncode({'step': step, ...result})}');

    Future<Map<String, Object?>> attempt(Future<Object?> Function() action) async {
      try {
        final value = await action();
        return {'ok': true, if (value is Map) 'value': value};
      } on DeviceKeyException catch (error) {
        return {'error': error.error.name, 'detail': error.detail};
      }
    }

    Future<Map<String, Object?>> status() async {
      final value = await keystore.status();
      return {'sdk': value.sdk, 'secure': value.secure, 'locked': value.locked};
    }

    final random = Random.secure();
    final secret = Uint8List.fromList(List<int>.generate(32, (_) => random.nextInt(256)));

    /// 解开 [sealed]，对得上原文才算 ok
    Future<Map<String, Object?>> unwrap(SealedKey sealed) => attempt(() async {
      final plain = await keystore.unwrap(sealed);
      expect(plain, secret, reason: 'the unwrapped key differs');
      return null;
    });

    Future<void> lockPhone() async {
      log('SNKEY KEYCODE_SLEEP');
      final start = DateTime.now();
      await waitFor(() async => (await keystore.status()).locked, what: 'the phone locks after the screen turns off');
      probe('locked-after', {'ms': DateTime.now().difference(start).inMilliseconds});
      // 系统锁上之后 Keystore 那边丢掉密钥要一点时间
      await Future<void>.delayed(const Duration(seconds: 2));
    }

    Future<void> unlockPhone({String? withPin}) async {
      await host('unlock', [?withPin]);
      await waitFor(() async => !(await keystore.status()).locked, what: 'the phone is unlocked');
    }

    probe('start', await status());
    expect((await keystore.status()).secure, isTrue, reason: 'set a lock screen PIN on the device first');
    await keystore.deleteKey();

    // ---- 解锁着：包、看密钥在哪里、解开
    final sealed = await keystore.wrap(Uint8List.fromList(secret));
    probe('key-info', {'info': await keystore.keyInfo()});
    final unlocked = await unwrap(sealed);
    probe('unlocked.unwrap', unlocked);
    expect(unlocked['ok'], isTrue);

    // ---- 锁着：解不开、包不上
    await lockPhone();
    final locked = await unwrap(sealed);
    probe('locked.unwrap', locked);
    expect(locked['error'], DeviceKeyError.locked.name);
    probe('locked.wrap', await attempt(() => keystore.wrap(Uint8List.fromList(secret))));
    probe('locked.status', await status());

    // ---- 再解开
    await unlockPhone(withPin: pin);
    final again = await unwrap(sealed);
    probe('unlocked-again.unwrap', again);
    expect(again['ok'], isTrue);

    if (clearPin) {
      // ---- 去掉锁屏密码：原来包好的还解不解得开，新包的呢；息屏再亮屏之后呢
      await host('pin', ['clear', pin]);
      await waitFor(() async => !(await keystore.status()).secure, what: 'the lock screen PIN is removed');
      probe('no-pin.status', await status());
      probe('no-pin.unwrap', await unwrap(sealed));
      SealedKey? sealedWithoutPin;
      probe(
        'no-pin.wrap',
        await attempt(() async {
          sealedWithoutPin = await keystore.wrap(Uint8List.fromList(secret));
          return null;
        }),
      );
      probe('no-pin.key-info', await attempt(() async => {'info': await keystore.keyInfo()}));
      log('SNKEY KEYCODE_SLEEP');
      await Future<void>.delayed(const Duration(seconds: 3));
      probe('no-pin.screen-off.status', await status());
      probe('no-pin.screen-off.unwrap', await unwrap(sealed));
      if (sealedWithoutPin case final sealed2?) probe('no-pin.screen-off.unwrap-new', await unwrap(sealed2));
      await unlockPhone();
      probe('no-pin.screen-on.unwrap', await unwrap(sealed));
      if (sealedWithoutPin case final sealed2?) probe('no-pin.screen-on.unwrap-new', await unwrap(sealed2));

      // ---- 设回锁屏密码
      await host('pin', ['set', pin]);
      await waitFor(() async => (await keystore.status()).secure, what: 'the lock screen PIN is set again');
      probe('pin-again.unwrap', await unwrap(sealed));
      if (sealedWithoutPin case final sealed2?) probe('pin-again.unwrap-new', await unwrap(sealed2));
      SealedKey? sealedAgain;
      probe(
        'pin-again.wrap',
        await attempt(() async {
          sealedAgain = await keystore.wrap(Uint8List.fromList(secret));
          return null;
        }),
      );
      await lockPhone();
      if (sealedAgain case final sealed3?) probe('pin-again.locked.unwrap-newest', await unwrap(sealed3));
      await unlockPhone(withPin: pin);
      probe('pin-again.unlocked.unwrap', await unwrap(sealed));
      if (sealedAgain case final sealed3?) probe('pin-again.unlocked.unwrap-newest', await unwrap(sealed3));
    }

    await keystore.deleteKey();
    probe('done', await status());
  });
}
