// 验证码器在这台手机上的设备槽（docs/06-crypto-spec.md 第 9.7 节，docs/15-mobile-client.md 第 6.9 节）：Keystore 里的
// 密钥包好的根密钥，存在安全存储里（InstanceSecretsStore.writeOtpDevice）。otp_id 在外面也放一份：不用验证就知道它是不是
// 服务端现在这个验证码器的。附加数据绑定实例和验证码器，换到别处解不开。
// 阶段 8：还留一份这台手机自己核对过的恢复密钥槽（启用、换密钥时生成的，用恢复密钥解开过的），写加密备份时用：
// 服务端给的那份，恶意的服务端可以换成解不开的，备份就成了废的。扫码换过来的手机没有，写备份时才向服务端要。
import 'dart:convert';
import 'dart:typed_data';

import 'package:sn_crypto/sn_crypto.dart' show fromBase64Url, toBase64Url;

import '../../core/platform/otp_platform.dart';
import '../../core/platform/vault_key.dart' show SealedData;
import '../../data/instances/instance_store.dart';

/// Keystore 里密钥的别名：每个实例一把
String otpKeyAlias(String instanceId) => 'securenote.otp.$instanceId';

/// 设备槽的附加数据：`securenote/v1|otp-device|<instance_id>|<otp_id>`
Uint8List otpDeviceAad(String instanceId, String otpId) =>
    Uint8List.fromList(utf8.encode('securenote/v1|otp-device|$instanceId|$otpId'));

class OtpDeviceSlot {
  const OtpDeviceSlot({
    required this.otpId,
    required this.sealed,
    required this.strongBox,
    this.recoverySlot,
    this.rootPublicKey,
  });

  /// 解析存着的 JSON。坏了、版本不认识时返回 null（当作没有）
  static OtpDeviceSlot? tryParse(String? text) {
    if (text == null) return null;
    try {
      final json = jsonDecode(text) as Map<String, Object?>;
      if (json['v'] != 1) return null;
      return OtpDeviceSlot(
        otpId: json['otp_id']! as String,
        sealed: SealedData(fromBase64Url(json['iv']! as String), fromBase64Url(json['ciphertext']! as String)),
        strongBox: json['strong_box'] == true,
        recoverySlot: switch (json['recovery_slot']) {
          final String slot => fromBase64Url(slot),
          _ => null,
        },
        rootPublicKey: switch (json['root_public_key']) {
          final String key => fromBase64Url(key),
          _ => null,
        },
      );
    } catch (_) {
      return null;
    }
  }

  final String otpId;
  final SealedData sealed;

  /// 包它的密钥在不在 StrongBox 里。D52 起新包的都在 TEE（false），以前包的可能是 true
  final bool strongBox;

  /// 这台手机核对过的恢复密钥槽（不是秘密）；没有时为 null
  final Uint8List? recoverySlot;

  /// 包着的那把根密钥的签名公钥（不是秘密，阶段 8 起记）：和服务端登记的不一样，就是别的手机换过恢复密钥，
  /// 不用弹验证框就知道。旧的设备槽没有，解锁时才发现
  final Uint8List? rootPublicKey;

  String encode() => jsonEncode({
    'v': 1,
    'otp_id': otpId,
    'iv': toBase64Url(sealed.iv),
    'ciphertext': toBase64Url(sealed.ciphertext),
    'strong_box': strongBox,
    if (recoverySlot case final slot?) 'recovery_slot': toBase64Url(slot),
    if (rootPublicKey case final key?) 'root_public_key': toBase64Url(key),
  });
}

/// 删掉设备槽和 Keystore 里的密钥（移除实例、确认放弃这台手机上的验证码器时）
Future<void> dropOtpDevice(InstanceSecretsStore secrets, OtpPlatform platform, String instanceId) async {
  await secrets.dropOtpDevice(instanceId);
  try {
    await platform.delete(otpKeyAlias(instanceId));
  } on OtpKeyException {
    // 没有这个通道、密钥本来就没有
  }
}
