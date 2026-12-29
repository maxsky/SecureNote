// root 提示（M13 阶段 1，docs/05-threat-model.md 第 8.6 节，D45）：整个 App 生效，只检测、提醒，不阻止使用。
//
// Kotlin（sn_device 的 RootSignals.kt）只给原始信号，这里分三档判断：
// - 强信号，提醒「可能已被 root」：密钥证明逐级验到 Google 的根、链上没有吊销的证书、challenge 对得上、证明来自 TEE
//   或 StrongBox，并且 bootloader 已解锁或系统没有通过校验；或者有本 App 能执行的 su；或者装着 root 管理器。
// - 中等信号，也单独提醒，说法是「发现了 root 工具的痕迹」（2026-12-10 定的）：本进程的内存映射里有 Frida、
//   LSPosed（Vector）、KernelSU 这类注入框架的痕迹；装着注入框架的管理器、隐藏工具（Hide My Applist）；密钥证明的证书
//   因为密钥泄露被 Google 吊销（伪造证明的工具常用泄露的密钥）。本进程里出现这些名字基本不会误报。
// - 弱信号（调试版或测试密钥签名的系统、本 App 不能执行的 su）不单独提醒，提醒时一起列出来。
// - 证明不了的（模拟器、软件级的证明、证书链不是 Google 的、证书被吊销）当作「无法验证」，它说的 bootloader 状态不算数；
//   其中因为密钥泄露被吊销的另算一项中等信号，因为软件缺陷（SOFTWARE_FLAW）被吊销的是机型本身的问题，不算。
// - bootloader 锁着、系统用自己的密钥签名（GrapheneOS 这类重新上锁的第三方系统）不算。
//
// 每次启动 App 检查一次（生成密钥要几十到几百毫秒，在插件的后台线程里），结果整个进程共用。
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_device/root_signals.dart';

import '../../core/theme/theme_providers.dart';

part 'root_check.g.dart';

/// 信号的分量
enum RootLevel { strong, medium, weak }

/// 命中的一项
enum RootHitKind {
  /// 本 App 能执行的 su
  suExecutable(RootLevel.strong),

  /// 装着 root 管理器
  rootManager(RootLevel.strong),

  /// 密钥证明：bootloader 已解锁
  bootloaderUnlocked(RootLevel.strong),

  /// 密钥证明：系统没有通过校验（没有校验、校验失败）
  bootNotVerified(RootLevel.strong),

  /// 本进程的内存映射里有注入框架的痕迹（detail 是命中的类别，逗号分隔，见 RootSignals.hooks）
  injection(RootLevel.medium),

  /// 装着注入框架的管理器（Xposed、LSPosed、Vector）
  framework(RootLevel.medium),

  /// 装着隐藏工具（Hide My Applist 一类）
  hider(RootLevel.medium),

  /// 密钥证明的证书因为密钥泄露被吊销
  revokedAttestation(RootLevel.medium),

  /// 本 App 不能执行的 su（调试版系统自带的那种）
  suNotExecutable(RootLevel.weak),

  /// 调试版的系统（ro.debuggable 为 1，或者 Build.TYPE 是 userdebug、eng）
  debuggable(RootLevel.weak),

  /// 测试密钥签名的系统
  testKeys(RootLevel.weak);

  const RootHitKind(this.level);

  final RootLevel level;
}

class RootHit {
  const RootHit(this.kind, [this.detail]);

  final RootHitKind kind;

  /// su 的路径、App 的名字、命中的框架
  final String? detail;

  @override
  bool operator ==(Object other) => other is RootHit && other.kind == kind && other.detail == detail;

  @override
  int get hashCode => Object.hash(kind, detail);

  @override
  String toString() => detail == null ? kind.name : '${kind.name}($detail)';
}

/// 密钥证明为什么不算数（按检查的先后）
enum AttestationIssue {
  /// 生成密钥、取证书链失败
  error,

  /// 证书链验签不通过
  badChain,

  /// 根不是 Google 的（模拟器、软件级的证明一般是这种）
  notGoogle,

  /// 链上有证书被吊销
  revoked,

  /// 证明的内容读不懂
  unreadable,

  /// challenge 对不上
  challenge,

  /// 证明来自软件，不是 TEE、StrongBox
  software,

  /// 硬件的证明里没有启动状态（RootOfTrust）
  noRootOfTrust,
}

class RootAssessment {
  const RootAssessment({required this.hits, this.issue, this.deviceLocked, this.verifiedBootState, this.millis});

  /// 命中的各项：强的在前、弱的在后
  final List<RootHit> hits;

  /// 密钥证明不算数的原因；算数时为 null
  final AttestationIssue? issue;

  /// 密钥证明算数时：bootloader 锁着、系统的校验状态（AttestationFacts.verifiedBootState）
  final bool? deviceLocked;
  final int? verifiedBootState;

  /// 密钥证明用了多久（毫秒）
  final int? millis;

  bool get attested => issue == null;

  /// 有强信号：提醒「可能已被 root」
  bool get rooted => hits.any((hit) => hit.kind.level == RootLevel.strong);

  /// 要提醒：有强信号或中等信号
  bool get warn => hits.any((hit) => hit.kind.level != RootLevel.weak);

  /// 单独就会提醒的（强、中等）
  List<RootHit> get warnHits => [
    for (final hit in hits)
      if (hit.kind.level != RootLevel.weak) hit,
  ];

  List<RootHit> get weakHits => [
    for (final hit in hits)
      if (hit.kind.level == RootLevel.weak) hit,
  ];
}

/// 密钥证明不算数的原因；算数时为 null
AttestationIssue? attestationIssue(AttestationFacts? facts) {
  if (facts == null || facts.error != null) return AttestationIssue.error;
  if (!facts.signaturesValid) return AttestationIssue.badChain;
  if (!facts.googleRoot) return AttestationIssue.notGoogle;
  if (facts.revoked) return AttestationIssue.revoked;
  if (facts.parseError != null) return AttestationIssue.unreadable;
  if (facts.challengeMatches != true) return AttestationIssue.challenge;
  if (facts.securityLevel != 1 && facts.securityLevel != 2) return AttestationIssue.software;
  if (facts.deviceLocked == null || facts.verifiedBootState == null) return AttestationIssue.noRootOfTrust;
  return null;
}

/// 吊销原因里表示密钥泄露的（伪造证明的工具用的是泄露的密钥）
const compromiseReasons = {'KEY_COMPROMISE', 'CA_COMPROMISE'};

RootAssessment assessRoot(RootSignals signals) {
  final facts = signals.attestation;
  final issue = attestationIssue(facts);
  final hits = <RootHit>[
    for (final su in signals.su)
      if (su.executable) RootHit(RootHitKind.suExecutable, su.path),
    for (final app in signals.managers) RootHit(RootHitKind.rootManager, app.name),
    if (issue == null && facts!.deviceLocked == false)
      const RootHit(RootHitKind.bootloaderUnlocked)
    // 解锁之后系统必然是「没有校验」，只列一项
    else if (issue == null && (facts!.verifiedBootState == 2 || facts.verifiedBootState == 3))
      const RootHit(RootHitKind.bootNotVerified),
    if (signals.hooks.isNotEmpty) RootHit(RootHitKind.injection, signals.hooks.join(',')),
    for (final app in signals.frameworks) RootHit(RootHitKind.framework, app.name),
    for (final app in signals.hiders) RootHit(RootHitKind.hider, app.name),
    if (facts != null && facts.revoked && compromiseReasons.contains(facts.revokedReason))
      const RootHit(RootHitKind.revokedAttestation),
    for (final su in signals.su)
      if (!su.executable) RootHit(RootHitKind.suNotExecutable, su.path),
    // 新的系统不一定让普通 App 读 ro.debuggable（Android 17 的模拟器上读到空的），Build.TYPE 一起看
    if (signals.debuggable == '1' || signals.buildType == 'userdebug' || signals.buildType == 'eng')
      const RootHit(RootHitKind.debuggable),
    if (signals.buildTags?.split(',').contains('test-keys') ?? false) const RootHit(RootHitKind.testKeys),
  ];
  return RootAssessment(
    hits: hits,
    issue: issue,
    deviceLocked: issue == null ? facts!.deviceLocked : null,
    verifiedBootState: issue == null ? facts!.verifiedBootState : null,
    millis: facts?.millis,
  );
}

/// 取信号（sn_device 插件）。部件测试里换成假的
@Riverpod(keepAlive: true)
RootSignalSource rootSignalSource(Ref ref) => const ChannelRootSignals();

/// 这次启动的检查结果；检查不了（没有插件、通道出错）时为 null
@Riverpod(keepAlive: true)
Future<RootAssessment?> rootAssessment(Ref ref) async {
  final signals = await ref.watch(rootSignalSourceProvider).collect();
  return signals == null ? null : assessRoot(signals);
}

/// 「检测到 root 时提醒」，默认开；提醒框上点「不再提醒」时关掉，设置里能重新打开。只在这台手机上
@Riverpod(keepAlive: true)
class RootWarning extends _$RootWarning {
  @override
  bool build() => ref.watch(initialAppSettingsProvider).rootWarning;

  Future<void> set(bool value) async {
    state = value;
    final store = ref.read(appSettingsStoreProvider);
    if (store == null) return;
    await store.save((await store.load()).copyWith(rootWarning: value));
  }
}
