// 指纹解锁私密笔记本用的 Keystore 密钥（MainActivity 的 securenote/vaultKey，VaultKeyChannel.kt；
// docs/15-mobile-client.md 第 6.1 节，D35）。只管密钥和验证：seal 加密、open 解密，每次都弹系统的指纹框，
// 指纹框和解密绑定；iv 和密文由调用方自己保存。iOS 以后用钥匙串实现同一个接口。从 M9 的试验台搬来。
import 'package:flutter/services.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

part 'vault_key.g.dart';

/// 平台那一侧报的错
enum VaultKeyError {
  /// 新增了指纹（或者别的原因），密钥永久失效
  invalidated,

  /// 密钥没了（去掉了锁屏密码时系统会删掉这类密钥）
  notFound,

  /// 指纹框被关掉（按返回、切走了）
  canceled,

  /// 点了指纹框上的按钮（「改用二级密码」「取消」）
  negative,

  /// 错的次数太多，暂时不让验证
  lockout,

  /// 错的次数太多，要先用锁屏密码解开手机
  lockoutPermanent,

  /// 一个指纹都没录
  noBiometrics,

  /// 指纹识别暂时用不了
  hwUnavailable,

  /// 没有指纹硬件
  noHardware,

  /// 没有这个通道（Android 以外的平台还没做）
  unsupported,

  /// 别的错误
  failed,
}

class VaultKeyException implements Exception {
  const VaultKeyException(this.error, [this.message]);

  final VaultKeyError error;
  final String? message;

  @override
  String toString() => 'VaultKeyException(${error.name}: $message)';
}

/// 这台手机上能不能用指纹解锁
enum BiometricAvailability {
  /// 能用
  ready,

  /// 有指纹硬件，一个指纹都没录
  noneEnrolled,

  /// 没有指纹硬件
  noHardware,

  /// 暂时用不了（硬件忙、要先装系统的安全更新）
  unavailable,

  /// 没有这个通道（Android 以外的平台还没做），不提供指纹解锁
  unsupported,
}

/// 加密后的数据块：iv 和密文（AES-256-GCM，带标签）
class SealedData {
  const SealedData(this.iv, this.ciphertext);

  final Uint8List iv;
  final Uint8List ciphertext;
}

/// 指纹框上的文字
class BiometricPromptText {
  const BiometricPromptText({required this.title, this.subtitle, this.description, required this.negative});

  final String title;
  final String? subtitle;
  final String? description;

  /// 按钮（只允许生物识别时系统要求有一个）：「改用二级密码」「取消」
  final String negative;

  Map<String, Object?> toMap() => {
    'title': title,
    'subtitle': subtitle,
    'description': description,
    'negative': negative,
  };
}

abstract interface class VaultKeyPlatform {
  Future<BiometricAvailability> availability();

  /// 新建（覆盖）密钥
  Future<void> create(String alias);

  Future<void> delete(String alias);

  /// 加密 [plaintext]，要按一次指纹。平台那一侧用完把它的副本清零，这里的由调用方清零
  Future<SealedData> seal(String alias, Uint8List plaintext, BiometricPromptText prompt);

  /// 解密，要按一次指纹。返回的明文可能是只读的（平台消息的缓冲区）：调用方复制一份来用，用完清零
  Future<Uint8List> open(String alias, SealedData sealed, BiometricPromptText prompt);
}

class ChannelVaultKey implements VaultKeyPlatform {
  static const _channel = MethodChannel('securenote/vaultKey');

  Future<T?> _call<T>(String method, Map<String, Object?> args) async {
    try {
      return await _channel.invokeMethod<T>(method, args);
    } on PlatformException catch (error) {
      throw VaultKeyException(
        VaultKeyError.values.asNameMap()[error.code] ?? VaultKeyError.failed,
        '${error.code}: ${error.message}',
      );
    } on MissingPluginException {
      throw const VaultKeyException(VaultKeyError.unsupported, 'no fingerprint channel on this platform');
    }
  }

  @override
  Future<BiometricAvailability> availability() async {
    final Map<Object?, Object?> status;
    try {
      status = (await _call<Map<Object?, Object?>>('status', const {}))!;
    } on VaultKeyException catch (error) {
      if (error.error == VaultKeyError.unsupported) return BiometricAvailability.unsupported;
      rethrow;
    }
    // BiometricManager.canAuthenticate 的结果
    return switch (status['canAuthenticate']) {
      0 => BiometricAvailability.ready,
      11 => BiometricAvailability.noneEnrolled,
      12 => BiometricAvailability.noHardware,
      _ => BiometricAvailability.unavailable,
    };
  }

  @override
  Future<void> create(String alias) => _call<Object?>('create', {'alias': alias});

  @override
  Future<void> delete(String alias) => _call<void>('delete', {'alias': alias});

  @override
  Future<SealedData> seal(String alias, Uint8List plaintext, BiometricPromptText prompt) async {
    final result = (await _call<Map<Object?, Object?>>('seal', {
      'alias': alias,
      'plaintext': plaintext,
      ...prompt.toMap(),
    }))!;
    return SealedData(result['iv']! as Uint8List, result['ciphertext']! as Uint8List);
  }

  @override
  Future<Uint8List> open(String alias, SealedData sealed, BiometricPromptText prompt) async => (await _call<Uint8List>(
    'open',
    {'alias': alias, 'iv': sealed.iv, 'ciphertext': sealed.ciphertext, ...prompt.toMap()},
  ))!;
}

/// 部件测试里换成假的
@Riverpod(keepAlive: true)
VaultKeyPlatform vaultKeyPlatform(Ref ref) => ChannelVaultKey();
