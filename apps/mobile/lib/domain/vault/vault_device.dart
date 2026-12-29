// 指纹解锁私密笔记本（M11 阶段 5，docs/15-mobile-client.md 第 6.1 节）：本地数据块的格式和出了问题时的说法。
//
// 打开指纹解锁时，在本机生成 32 字节的设备解锁凭据，和 Vault Key 一起用 Keystore 里要求指纹的密钥加密，密文存在
// 安全存储里（InstanceSecretsStore.writeVaultDevice）；凭据交给服务端登记在这台设备的会话上（PUT /vault/device，
// 服务端只存 HMAC）。解锁时按指纹解开：Vault Key 当场能用（离线也行），凭据换服务端的解锁态（POST /vault/unlock/device）。
//
// 数据块跟着会话走：登出、会话失效（新会话上没有登记过凭据）、移除实例时删掉，连同 Keystore 里的密钥。
import 'dart:convert';
import 'dart:typed_data';

import 'package:sn_crypto/sn_crypto.dart' show fromBase64Url, toBase64Url;

import '../../core/platform/vault_key.dart';
import '../../data/instances/instance_store.dart';

/// Keystore 里密钥的别名：每个实例一把
String vaultKeyAlias(String instanceId) => 'securenote.vault.$instanceId';

/// 存在安全存储里的数据块。[vkId] 在外面也放一份：不用按指纹就能知道它是不是这把 Vault Key 的
class DeviceBlob {
  const DeviceBlob({required this.vkId, required this.sealed});

  /// 解析存着的 JSON。坏了、版本不认识时返回 null（当作没有打开）
  static DeviceBlob? tryParse(String? text) {
    if (text == null) return null;
    try {
      final json = jsonDecode(text) as Map<String, Object?>;
      if (json['v'] != 1) return null;
      return DeviceBlob(
        vkId: json['vk_id']! as String,
        sealed: SealedData(fromBase64Url(json['iv']! as String), fromBase64Url(json['ciphertext']! as String)),
      );
    } catch (_) {
      return null;
    }
  }

  final String vkId;
  final SealedData sealed;

  String encode() =>
      jsonEncode({'v': 1, 'vk_id': vkId, 'iv': toBase64Url(sealed.iv), 'ciphertext': toBase64Url(sealed.ciphertext)});
}

/// 数据块里加密的内容：版本（1 字节）、Vault Key（32）、设备解锁凭据（32）、vk_id（UTF-8）。
/// vk_id 在里面再放一份，和外面的比，防止外面那份被换过
abstract final class DeviceSecret {
  static const _version = 1;
  static const _keyBytes = 32;

  static Uint8List encode({required Uint8List vaultKey, required Uint8List credential, required String vkId}) {
    if (vaultKey.length != _keyBytes || credential.length != _keyBytes) throw ArgumentError('keys must be 32 bytes');
    return Uint8List.fromList([_version, ...vaultKey, ...credential, ...utf8.encode(vkId)]);
  }

  /// 解开的明文拆成三样（复制出来，调用方把明文和拆出的两把钥匙都清零）。格式不对时抛 FormatException
  static ({Uint8List vaultKey, Uint8List credential, String vkId}) decode(Uint8List plain) {
    if (plain.length <= 1 + 2 * _keyBytes || plain[0] != _version) throw const FormatException('bad device secret');
    return (
      vaultKey: Uint8List.fromList(plain.sublist(1, 1 + _keyBytes)),
      credential: Uint8List.fromList(plain.sublist(1 + _keyBytes, 1 + 2 * _keyBytes)),
      vkId: utf8.decode(plain.sublist(1 + 2 * _keyBytes)),
    );
  }
}

/// 指纹解锁没成、打不开的原因
enum VaultDeviceProblem {
  /// 关掉了指纹框（按返回、切走了）：不算错
  canceled,

  /// 点了指纹框上的「改用二级密码」：不算错
  usePassword,

  /// 新增了指纹、去掉了锁屏密码等，Keystore 里的密钥失效了。数据块已删，用二级密码解锁后可以重新打开
  invalidated,

  /// 服务端不认这台手机的凭据了（在别处关掉了、会话换过、私密笔记本重建过）。数据块已删
  revoked,

  /// 错的次数太多，暂时不让验证
  lockout,

  /// 错的次数太多，要先用锁屏密码解开手机
  lockoutPermanent,

  /// 一个指纹都没录
  noBiometrics,

  /// 指纹识别暂时用不了
  unavailable,

  /// 没有指纹解锁的通道（Android 以外的平台还没做）
  unsupported,

  /// 这台手机上没有打开指纹解锁
  notSetUp,

  /// 别的错误
  failed,
}

class VaultDeviceException implements Exception {
  const VaultDeviceException(this.problem);

  final VaultDeviceProblem problem;

  @override
  String toString() => 'VaultDeviceException(${problem.name})';
}

/// 平台的错误换成界面上的说法
VaultDeviceProblem problemOf(VaultKeyError error) => switch (error) {
  VaultKeyError.invalidated || VaultKeyError.notFound => VaultDeviceProblem.invalidated,
  VaultKeyError.canceled => VaultDeviceProblem.canceled,
  VaultKeyError.negative => VaultDeviceProblem.usePassword,
  VaultKeyError.lockout => VaultDeviceProblem.lockout,
  VaultKeyError.lockoutPermanent => VaultDeviceProblem.lockoutPermanent,
  VaultKeyError.noBiometrics => VaultDeviceProblem.noBiometrics,
  VaultKeyError.hwUnavailable || VaultKeyError.noHardware => VaultDeviceProblem.unavailable,
  VaultKeyError.unsupported => VaultDeviceProblem.unsupported,
  VaultKeyError.failed => VaultDeviceProblem.failed,
};

/// 删掉一个实例在这台手机上的指纹解锁：数据块和 Keystore 里的密钥。尽力而为（平台那一侧不在时只删数据块）
Future<void> dropVaultDevice(InstanceSecretsStore secrets, VaultKeyPlatform platform, String instanceId) async {
  try {
    await secrets.dropVaultDevice(instanceId);
  } catch (_) {}
  try {
    await platform.delete(vaultKeyAlias(instanceId));
  } catch (_) {}
}
