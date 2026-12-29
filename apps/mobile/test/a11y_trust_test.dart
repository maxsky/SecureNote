// M11 阶段 7：无障碍服务可不可信（lib/domain/vault/a11y_trust.dart，docs/15-mobile-client.md 第 6.3 节）
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/accessibility.dart';
import 'package:securenote/domain/vault/a11y_trust.dart';

import 'support/fake_guard.dart';

void main() {
  test('来源可信：预装的、从预装的可信商店装的、签名是已知读屏的', () {
    expect(trustedSource(talkBack), isTrue);
    const fromPlay = A11yService(id: 'a/.S', tool: true, initiator: 'com.android.vending', initiatorSystem: true);
    expect(trustedSource(fromPlay), isTrue);
    expect(trustedTool(fromPlay), isTrue);
    // 商店的包名对，但它不是预装的（有人给自己的 App 起了商店的名字）
    const fakeStore = A11yService(id: 'b/.S', tool: true, initiator: 'com.xiaomi.market', initiatorSystem: false);
    expect(trustedSource(fakeStore), isFalse);
    expect(impostor(fakeStore), isTrue);
    // adb 装的、手动点安装包装的：发起安装的是预装的系统程序，但不在商店的名单里
    expect(trustedSource(probe), isFalse);
    const sideloaded = A11yService(id: 'c/.S', initiator: 'com.google.android.packageinstaller', initiatorSystem: true);
    expect(trustedSource(sideloaded), isFalse);
    const signed = A11yService(
      id: 'd/.S',
      tool: true,
      certs: ['7b5ad55180a48a1f30f35377c0f9e5f911bf942fb4cf83eba255a0ebf580beef'],
    );
    expect(trustedTool(signed), isTrue);
  });

  test('冒充：声明了辅助工具、来源不可信；没声明的不算冒充（「继续」之后要验证）', () {
    expect(impostor(impostorTool), isTrue);
    expect(impostor(probe), isFalse);
    expect(impostor(talkBack), isFalse);
    expect(needsVerification([talkBack]), isFalse);
    expect(needsVerification([talkBack, probe]), isTrue);
    expect(needsVerification(const []), isFalse);
  });

  test('Android 10、11 读不到声明：认不出冒充，开着任何服务都要验证', () {
    const old = A11yService(id: 'com.google.android.marvin.talkback/.TalkBackService', system: true);
    expect(impostor(old), isFalse);
    expect(trustedTool(old), isFalse);
    expect(needsVerification([old]), isTrue);
  });

  test('给人看的名字：服务的名字，和 App 的名字不一样时带上', () {
    expect(probe.name, '探针（普通服务）（无障碍探针）');
    expect(const A11yService(id: 'x/.S', label: 'Same', appLabel: 'Same').name, 'Same');
    expect(const A11yService(id: 'x/.S', appLabel: 'App').name, 'App');
    expect(const A11yService(id: 'x/.S').name, 'x/.S');
  });
}
