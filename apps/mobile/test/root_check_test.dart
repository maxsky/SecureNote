// root 提示的判断（M13 阶段 1，domain/device/root_check.dart）：三档信号、密钥证明什么时候算数、通道结果的解析。
// 真 root 的手机靠真机走查，强信号、中等信号的各条路径在这里覆盖。
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/device/root_check.dart';
import 'package:sn_device/root_signals.dart';

import 'support/fake_root_signals.dart';

AttestationFacts _attested({bool locked = true, int boot = 0}) => AttestationFacts(
  chainLength: 3,
  signaturesValid: true,
  googleRoot: true,
  challengeMatches: true,
  attestationVersion: 300,
  securityLevel: 1,
  keymasterVersion: 300,
  deviceLocked: locked,
  verifiedBootState: boot,
);

List<RootHitKind> _kinds(RootAssessment assessment) => [for (final hit in assessment.hits) hit.kind];

void main() {
  test('锁着的手机、系统校验通过、什么都没找到：不提醒，密钥证明算数', () {
    final result = assessRoot(
      const RootSignals(buildType: 'user', buildTags: 'release-keys', attestation: lockedAttestation),
    );
    expect(result.hits, isEmpty);
    expect(result.warn, isFalse);
    expect(result.attested, isTrue);
    expect(result.deviceLocked, isTrue);
    expect(result.verifiedBootState, 0);
  });

  test('模拟器（google_apis）：证明不是 Google 的，自带的 su 本 App 执行不了，调试版、测试密钥都是弱信号，不提醒', () {
    final result = assessRoot(
      const RootSignals(
        su: [SuBinary('/system/xbin/su', executable: false)],
        debuggable: '1',
        buildType: 'userdebug',
        buildTags: 'dev-keys,test-keys',
        attestation: emulatorAttestation,
      ),
    );
    expect(result.issue, AttestationIssue.notGoogle);
    // 证明不算数时它说的「bootloader 解锁」不作数
    expect(result.deviceLocked, isNull);
    expect(_kinds(result), [RootHitKind.suNotExecutable, RootHitKind.debuggable, RootHitKind.testKeys]);
    expect(result.warn, isFalse);
  });

  test('调试版的系统：ro.debuggable 为 1，或者读不到时看 Build.TYPE（Android 17 的模拟器上读到空的）', () {
    expect(_kinds(assessRoot(const RootSignals(debuggable: '', buildType: 'userdebug'))), [RootHitKind.debuggable]);
    expect(_kinds(assessRoot(const RootSignals(debuggable: '1', buildType: 'user'))), [RootHitKind.debuggable]);
    expect(assessRoot(const RootSignals(debuggable: '0', buildType: 'user')).weakHits, isEmpty);
  });

  group('强信号：提醒「可能已被 root」', () {
    test('本 App 能执行的 su、root 管理器', () {
      final result = assessRoot(
        const RootSignals(
          su: [SuBinary('/system/bin/su', executable: true)],
          managers: [InstalledApp('com.topjohnwu.magisk', 'Magisk')],
          attestation: lockedAttestation,
        ),
      );
      expect(result.hits, const [
        RootHit(RootHitKind.suExecutable, '/system/bin/su'),
        RootHit(RootHitKind.rootManager, 'Magisk'),
      ]);
      expect(result.rooted, isTrue);
      expect(result.warn, isTrue);
    });

    test('密钥证明：bootloader 解锁只列一项（系统必然没有校验）；锁着但系统没有通过校验另列', () {
      expect(_kinds(assessRoot(RootSignals(attestation: _attested(locked: false, boot: 2)))), [
        RootHitKind.bootloaderUnlocked,
      ]);
      expect(_kinds(assessRoot(RootSignals(attestation: _attested(boot: 3)))), [RootHitKind.bootNotVerified]);
      expect(_kinds(assessRoot(RootSignals(attestation: _attested(boot: 2)))), [RootHitKind.bootNotVerified]);
    });

    test('bootloader 锁着、系统用自己的密钥签名（GrapheneOS 这类）：不算', () {
      final result = assessRoot(RootSignals(attestation: _attested(boot: 1)));
      expect(result.hits, isEmpty);
      expect(result.attested, isTrue);
      expect(result.verifiedBootState, 1);
    });

    test('证明不算数的各种情况：说的 bootloader 状态都不作数', () {
      AttestationFacts unlocked({
        bool signatures = true,
        bool google = true,
        bool revoked = false,
        String? parseError,
        bool? challenge = true,
        int? level = 1,
        bool? locked = false,
        int? boot = 2,
        String? error,
      }) => AttestationFacts(
        error: error,
        chainLength: 3,
        signaturesValid: signatures,
        googleRoot: google,
        revoked: revoked,
        challengeMatches: challenge,
        securityLevel: level,
        deviceLocked: locked,
        verifiedBootState: boot,
        parseError: parseError,
      );
      final cases = {
        AttestationIssue.error: unlocked(error: 'ProviderException'),
        AttestationIssue.badChain: unlocked(signatures: false),
        AttestationIssue.notGoogle: unlocked(google: false),
        AttestationIssue.revoked: unlocked(revoked: true),
        AttestationIssue.unreadable: unlocked(parseError: 'indefinite length'),
        AttestationIssue.challenge: unlocked(challenge: false),
        AttestationIssue.software: unlocked(level: 0),
        AttestationIssue.noRootOfTrust: unlocked(locked: null, boot: null),
      };
      for (final MapEntry(key: issue, value: facts) in cases.entries) {
        final result = assessRoot(RootSignals(attestation: facts));
        expect(result.issue, issue, reason: issue.name);
        expect(result.hits, isEmpty, reason: issue.name);
      }
      expect(assessRoot(const RootSignals()).issue, AttestationIssue.error);
    });
  });

  group('中等信号：也单独提醒，说法是「发现了 root 工具的痕迹」', () {
    test('本进程里的注入痕迹、注入框架和隐藏工具的管理器', () {
      final result = assessRoot(
        const RootSignals(
          hooks: ['frida', 'lsposed', 'kernelsu'],
          frameworks: [InstalledApp('org.matrix.vector.manager', 'Vector')],
          hiders: [InstalledApp('org.frknkrc44.hma_oss')],
          attestation: lockedAttestation,
        ),
      );
      expect(result.hits, const [
        RootHit(RootHitKind.injection, 'frida,lsposed,kernelsu'),
        RootHit(RootHitKind.framework, 'Vector'),
        RootHit(RootHitKind.hider, 'org.frknkrc44.hma_oss'),
      ]);
      expect(result.warn, isTrue);
      expect(result.rooted, isFalse);
    });

    test('证明的证书因为密钥泄露被吊销：算一项；因为软件缺陷被吊销：只是无法验证', () {
      AttestationFacts revoked(String reason) => AttestationFacts(
        chainLength: 3,
        signaturesValid: true,
        googleRoot: true,
        revoked: true,
        revokedReason: reason,
        challengeMatches: true,
        securityLevel: 1,
        deviceLocked: true,
        verifiedBootState: 0,
      );
      for (final reason in ['KEY_COMPROMISE', 'CA_COMPROMISE']) {
        final result = assessRoot(RootSignals(attestation: revoked(reason)));
        expect(_kinds(result), [RootHitKind.revokedAttestation], reason: reason);
        expect(result.issue, AttestationIssue.revoked);
        expect(result.warn, isTrue);
      }
      final flaw = assessRoot(RootSignals(attestation: revoked('SOFTWARE_FLAW')));
      expect(flaw.hits, isEmpty);
      expect(flaw.issue, AttestationIssue.revoked);
    });
  });

  test('排序：强的在前、中等其次、弱的在后', () {
    final result = assessRoot(
      const RootSignals(
        su: [SuBinary('/system/xbin/su', executable: false), SuBinary('/debug_ramdisk/su', executable: true)],
        hooks: ['zygisk'],
        managers: [InstalledApp('me.weishu.kernelsu', 'KernelSU')],
        debuggable: '1',
        attestation: lockedAttestation,
      ),
    );
    expect(_kinds(result), [
      RootHitKind.suExecutable,
      RootHitKind.rootManager,
      RootHitKind.injection,
      RootHitKind.suNotExecutable,
      RootHitKind.debuggable,
    ]);
    expect(result.warnHits, hasLength(3));
    expect(result.weakHits, hasLength(2));
  });

  test('通道的结果读成类型（RootSignals.kt 交来的 Map）', () {
    final signals = RootSignals.fromMap({
      'su': [
        {'path': '/system/xbin/su', 'executable': false},
      ],
      'managers': [
        {'package': 'com.topjohnwu.magisk', 'label': 'Magisk'},
      ],
      'frameworks': <Object?>[],
      'hiders': [
        {'package': 'com.tsng.hidemyapplist', 'label': null},
      ],
      'debuggable': '0',
      'buildType': 'user',
      'buildTags': 'release-keys',
      'hooks': ['frida', 'adb'],
      'attestation': {
        'chainLength': 4,
        'signaturesValid': true,
        'googleRoot': true,
        'revoked': false,
        'revokedReason': null,
        'challengeMatches': true,
        'attestationVersion': 400,
        'securityLevel': 2,
        'keymasterVersion': 400,
        'deviceLocked': true,
        'verifiedBootState': 0,
        'parseError': null,
        'millis': 85,
      },
    });
    expect(signals.su.single.path, '/system/xbin/su');
    expect(signals.su.single.executable, isFalse);
    expect(signals.managers.single.name, 'Magisk');
    expect(signals.hiders.single.name, 'com.tsng.hidemyapplist');
    expect(signals.hooks, ['frida', 'adb']);
    expect(signals.attestation!.securityLevel, 2);
    expect(signals.attestation!.millis, 85);
    expect(assessRoot(signals).attested, isTrue);
    // 生成密钥失败时只有 error 和 millis
    final failed = RootSignals.fromMap({
      'attestation': {'error': 'ProviderException', 'millis': 40},
    });
    expect(failed.attestation!.error, 'ProviderException');
    expect(assessRoot(failed).issue, AttestationIssue.error);
  });
}
