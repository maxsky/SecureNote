// 设备能力里后台同步也要用的部分（android/…/SnDevicePlugin.kt）：本地库密钥的包装、手机锁没锁（D44）。
// 前台和后台同步（workmanager 另起的引擎）都经这里；部件测试里换成假的。
import 'package:flutter/services.dart';

/// 手机的状态
class DeviceStatus {
  const DeviceStatus({required this.sdk, required this.secure, required this.locked});

  /// Android 的 API 级别
  final int sdk;

  /// 设了锁屏密码（PIN、图案、密码）
  final bool secure;

  /// 现在锁着（锁屏界面没解开）
  final bool locked;
}

/// 包好的库密钥：Keystore 里的密钥加密的结果
class SealedKey {
  const SealedKey(this.iv, this.ciphertext);

  final Uint8List iv;
  final Uint8List ciphertext;
}

enum DeviceKeyError {
  /// 手机锁着，解锁后再试
  locked,

  /// Keystore 里没有这把密钥（被删了）
  notFound,

  /// 系统让它永久失效了
  invalidated,

  /// 密文对不上：包它的是另一把已经不在的密钥
  badData,

  /// 没有这个插件（Android 以外的平台还没做）
  unsupported,

  /// 其它异常
  failed;

  /// 永久打不开了：只有删掉本地库重新同步
  bool get isPermanent => this == notFound || this == invalidated || this == badData;
}

class DeviceKeyException implements Exception {
  const DeviceKeyException(this.error, [this.detail]);

  final DeviceKeyError error;

  /// 异常的类型（排查用，不含数据）
  final String? detail;

  @override
  String toString() => 'DeviceKeyException(${error.name}${detail == null ? '' : ': $detail'})';
}

abstract interface class DeviceKeystore {
  Future<DeviceStatus> status();

  /// 包住 [plaintext]（库密钥的原始字节）。手机锁着时抛 [DeviceKeyException]
  Future<SealedKey> wrap(Uint8List plaintext);

  /// 解开 [wrap] 的结果。失败时抛 [DeviceKeyException]
  Future<Uint8List> unwrap(SealedKey sealed);

  /// 删掉 Keystore 里的密钥（没有包住的库密钥了，关掉这一项时）
  Future<void> deleteKey();
}

class ChannelDeviceKeystore implements DeviceKeystore {
  const ChannelDeviceKeystore();

  static const _channel = MethodChannel('securenote/device');

  @override
  Future<DeviceStatus> status() async {
    final map = await _channel.invokeMapMethod<String, Object?>('status');
    return DeviceStatus(sdk: map!['sdk']! as int, secure: map['secure']! as bool, locked: map['locked']! as bool);
  }

  @override
  Future<SealedKey> wrap(Uint8List plaintext) => _call(() async {
    final map = await _channel.invokeMapMethod<String, Object?>('wrap', {'plaintext': plaintext});
    return SealedKey(map!['iv']! as Uint8List, map['ciphertext']! as Uint8List);
  });

  @override
  Future<Uint8List> unwrap(SealedKey sealed) => _call(() async {
    final plain = await _channel.invokeMethod<Uint8List>('unwrap', {'iv': sealed.iv, 'ciphertext': sealed.ciphertext});
    return plain!;
  });

  @override
  Future<void> deleteKey() => _call(() => _channel.invokeMethod<void>('deleteKey'));

  /// 密钥在哪里（验收、排查用）：securityLevel（Android 12 起：0 软件、1 TEE、2 StrongBox）、insideSecureHardware；
  /// 还没有密钥时为 null
  Future<Map<String, Object?>?> keyInfo() => _call(() => _channel.invokeMapMethod<String, Object?>('keyInfo'));

  static Future<T> _call<T>(Future<T> Function() action) async {
    try {
      return await action();
    } on PlatformException catch (error) {
      final code = DeviceKeyError.values.where((value) => value.name == error.code).firstOrNull;
      throw DeviceKeyException(code ?? DeviceKeyError.failed, error.message);
    } on MissingPluginException {
      throw const DeviceKeyException(DeviceKeyError.unsupported, 'no plugin');
    }
  }
}
