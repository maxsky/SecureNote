// 包住本地库密钥的 Keystore（sn_device 插件）的假的（M12 阶段 4，D44）：手机锁没锁、有没有锁屏密码、系统版本由测试设，
// 「加密」是可逆的混淆，iv 里记着包它的是第几把密钥。表现照实测（docs/15-mobile-client.md 第 4.7 节）：锁着时包和解开都报 locked；
// Android 12 到 14 去掉锁屏密码时密钥被删、没有锁屏密码时包不上；Android 10、15、17 密钥留着。
import 'dart:typed_data';

import 'package:sn_device/sn_device.dart';

class FakeDeviceKeystore implements DeviceKeystore {
  FakeDeviceKeystore({this.sdk = 37, this.secure = true});

  int sdk;
  bool secure;
  bool locked = false;

  /// 现在这把密钥是第几把；没有时为 null
  int? _key;
  int _made = 0;

  int wraps = 0;
  int unwraps = 0;

  /// 密钥还在但解不开（Android 10 上锁着屏时去掉锁屏密码之后）：解开报 failed
  bool broken = false;

  /// 解开时报「锁着」，不管手机锁没锁（Android 12 上没有锁屏密码时换过密钥之后）
  bool reportsLocked = false;

  bool get hasKey => _key != null;

  /// 去掉锁屏密码：Android 12 到 14 同时删掉密钥
  void removeScreenLock() {
    secure = false;
    if (_deletesOnRemoval) _key = null;
  }

  bool get _deletesOnRemoval => sdk >= 31 && sdk < 35;

  @override
  Future<DeviceStatus> status() async => DeviceStatus(sdk: sdk, secure: secure, locked: locked);

  void _check() {
    if (locked) throw const DeviceKeyException(DeviceKeyError.locked);
  }

  @override
  Future<SealedKey> wrap(Uint8List plaintext) async {
    _check();
    if (_key == null && !secure && _deletesOnRemoval) {
      throw const DeviceKeyException(DeviceKeyError.failed, 'no screen lock');
    }
    final key = _key ??= ++_made;
    wraps++;
    return SealedKey(Uint8List.fromList([key]), Uint8List.fromList([for (final b in plaintext) b ^ 0x5a]));
  }

  @override
  Future<Uint8List> unwrap(SealedKey sealed) async {
    _check();
    final key = _key;
    if (key == null) throw const DeviceKeyException(DeviceKeyError.notFound);
    if (broken) throw const DeviceKeyException(DeviceKeyError.failed, 'InvalidKeyException');
    if (reportsLocked) throw const DeviceKeyException(DeviceKeyError.locked, 'UserNotAuthenticatedException');
    if (sealed.iv.single != key) throw const DeviceKeyException(DeviceKeyError.badData);
    unwraps++;
    // 和平台通道送回来的一样是只读的
    return Uint8List.fromList([for (final b in sealed.ciphertext) b ^ 0x5a]).asUnmodifiableView();
  }

  @override
  Future<void> deleteKey() async => _key = null;
}
