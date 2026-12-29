// root 的信号（sn_device 插件，M13 阶段 1）的假的：测试设好要给的信号。默认是一台锁着 bootloader、系统校验通过、
// 什么都没找到的手机，原有的测试不会弹提醒框。
import 'package:sn_device/root_signals.dart';

/// 密钥证明算数：Google 的根、TEE、challenge 对得上、bootloader 锁着、系统校验通过
const lockedAttestation = AttestationFacts(
  chainLength: 3,
  signaturesValid: true,
  googleRoot: true,
  challengeMatches: true,
  attestationVersion: 300,
  securityLevel: 1,
  keymasterVersion: 300,
  deviceLocked: true,
  verifiedBootState: 0,
  millis: 120,
);

/// 模拟器：软件级的证明，根不是 Google 的
const emulatorAttestation = AttestationFacts(
  chainLength: 2,
  signaturesValid: true,
  challengeMatches: true,
  attestationVersion: 300,
  securityLevel: 0,
  keymasterVersion: 300,
  deviceLocked: false,
  verifiedBootState: 2,
);

class FakeRootSignals implements RootSignalSource {
  RootSignals? signals = const RootSignals(
    buildType: 'user',
    buildTags: 'release-keys',
    attestation: lockedAttestation,
  );

  int calls = 0;

  @override
  Future<RootSignals?> collect() async {
    calls++;
    return signals;
  }
}
