// root 的原始信号（android/…/RootSignals.kt、KeyAttestation.kt，M13 阶段 1，docs/05-threat-model.md 第 8.6 节）。
// 这里只把通道的结果读成类型；哪些算强信号、要不要提醒，在 App 的 lib/domain/device/root_check.dart 里判断。
// 部件测试里换成假的。
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

/// 找到的 su
@immutable
class SuBinary {
  const SuBinary(this.path, {required this.executable});

  final String path;

  /// 本 App 能执行（调试版系统自带的 su 只有 root 和 shell 组能执行）
  final bool executable;
}

/// 装着的 root 管理器、注入框架的管理器、隐藏工具
@immutable
class InstalledApp {
  const InstalledApp(this.package, [this.label]);

  final String package;

  /// App 的名字
  final String? label;

  String get name => label?.trim().isNotEmpty == true ? label!.trim() : package;
}

/// 密钥证明的核对结果（KeyAttestation.check）：只是事实，没有结论
@immutable
class AttestationFacts {
  const AttestationFacts({
    this.error,
    this.chainLength = 0,
    this.signaturesValid = false,
    this.googleRoot = false,
    this.revoked = false,
    this.revokedReason,
    this.challengeMatches,
    this.attestationVersion,
    this.securityLevel,
    this.keymasterVersion,
    this.deviceLocked,
    this.verifiedBootState,
    this.parseError,
    this.millis,
  });

  factory AttestationFacts.fromMap(Map<Object?, Object?> map) => AttestationFacts(
    error: map['error'] as String?,
    chainLength: map['chainLength'] as int? ?? 0,
    signaturesValid: map['signaturesValid'] as bool? ?? false,
    googleRoot: map['googleRoot'] as bool? ?? false,
    revoked: map['revoked'] as bool? ?? false,
    revokedReason: map['revokedReason'] as String?,
    challengeMatches: map['challengeMatches'] as bool?,
    attestationVersion: map['attestationVersion'] as int?,
    securityLevel: map['securityLevel'] as int?,
    keymasterVersion: map['keymasterVersion'] as int?,
    deviceLocked: map['deviceLocked'] as bool?,
    verifiedBootState: map['verifiedBootState'] as int?,
    parseError: map['parseError'] as String?,
    millis: map['millis'] as int?,
  );

  /// 生成密钥、取证书链失败时异常的类型
  final String? error;

  final int chainLength;

  /// 每一张都能用上一级的公钥验签，根是自签的
  final bool signaturesValid;

  /// 根的公钥是内置的 Google 根公钥之一
  final bool googleRoot;

  /// 链上有证书在吊销列表快照里
  final bool revoked;

  /// 吊销的原因（Google 列表里的 reason：KEY_COMPROMISE、SOFTWARE_FLAW……）；没吊销时为 null
  final String? revokedReason;

  final bool? challengeMatches;
  final int? attestationVersion;

  /// 证明来自哪里：0 软件、1 TEE、2 StrongBox
  final int? securityLevel;

  final int? keymasterVersion;

  /// RootOfTrust（只认硬件里的）：bootloader 锁着
  final bool? deviceLocked;

  /// RootOfTrust：0 校验通过（Verified）、1 用自己的密钥签名（SelfSigned）、2 没有校验（Unverified）、3 校验失败（Failed）
  final int? verifiedBootState;

  /// 证明的内容读不懂（缺扩展、DER 不合规范）
  final String? parseError;

  /// 这一步用了多久（毫秒）
  final int? millis;
}

@immutable
class RootSignals {
  const RootSignals({
    this.su = const [],
    this.managers = const [],
    this.frameworks = const [],
    this.hiders = const [],
    this.debuggable,
    this.buildType,
    this.buildTags,
    this.hooks = const [],
    this.attestation,
  });

  factory RootSignals.fromMap(Map<Object?, Object?> map) {
    List<Map<Object?, Object?>> list(String key) => [
      for (final item in map[key] as List<Object?>? ?? const []) item! as Map<Object?, Object?>,
    ];
    List<InstalledApp> apps(String key) => [
      for (final item in list(key)) InstalledApp(item['package']! as String, item['label'] as String?),
    ];
    final attestation = map['attestation'] as Map<Object?, Object?>?;
    return RootSignals(
      su: [for (final item in list('su')) SuBinary(item['path']! as String, executable: item['executable']! as bool)],
      managers: apps('managers'),
      frameworks: apps('frameworks'),
      hiders: apps('hiders'),
      debuggable: map['debuggable'] as String?,
      buildType: map['buildType'] as String?,
      buildTags: map['buildTags'] as String?,
      hooks: [for (final item in map['hooks'] as List<Object?>? ?? const []) item! as String],
      attestation: attestation == null ? null : AttestationFacts.fromMap(attestation),
    );
  }

  final List<SuBinary> su;
  final List<InstalledApp> managers;
  final List<InstalledApp> frameworks;

  /// 隐藏工具（Hide My Applist 一类）
  final List<InstalledApp> hiders;

  /// 系统属性 ro.debuggable（读不到时为 null）
  final String? debuggable;

  /// Build.TYPE：user、userdebug、eng
  final String? buildType;

  /// Build.TAGS：release-keys、test-keys……
  final String? buildTags;

  /// 本进程的内存映射里注入框架的痕迹：命中的类别（frida、lsposed、kernelsu、adb……，RootSignals.kt 的 INJECTION_MARKERS）
  final List<String> hooks;

  final AttestationFacts? attestation;
}

abstract interface class RootSignalSource {
  /// 取一次信号；没有这个插件（Android 以外的平台）或者通道出错时为 null
  Future<RootSignals?> collect();
}

class ChannelRootSignals implements RootSignalSource {
  const ChannelRootSignals();

  static const _channel = MethodChannel('securenote/device');

  @override
  Future<RootSignals?> collect() async {
    try {
      final map = await _channel.invokeMapMethod<Object?, Object?>('rootSignals');
      return map == null ? null : RootSignals.fromMap(map);
    } on MissingPluginException {
      return null;
    } on PlatformException catch (error) {
      debugPrint('rootSignals failed: ${error.code}');
      return null;
    }
  }
}
