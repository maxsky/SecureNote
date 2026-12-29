// root 提示的界面（M13 阶段 1，features/device/root_warning.dart、settings/root_section.dart）：启动时弹一次、两种说法、
// 不再提醒、开着应用锁时等解锁之后、设置里的开关和检查结果。信号是假的（support/fake_root_signals.dart）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/device_auth.dart';
import 'package:securenote/data/settings/app_settings.dart';
import 'package:securenote/core/ui/text_join.dart';
import 'package:securenote/domain/device/root_check.dart';
import 'package:securenote/l10n/app_localizations.dart';
import 'package:sn_device/root_signals.dart';

import 'support/app_harness.dart';
import 'support/fake_root_signals.dart';
import 'support/library_helpers.dart';

const _rooted = RootSignals(
  su: [SuBinary('/system/bin/su', executable: true)],
  managers: [InstalledApp('com.topjohnwu.magisk', 'Magisk')],
  debuggable: '1',
  attestation: lockedAttestation,
);

const _tools = RootSignals(
  hooks: ['frida', 'lsposed'],
  hiders: [InstalledApp('org.frknkrc44.hma_oss', 'HMA-OSS')],
  attestation: lockedAttestation,
);

Finder get _dialog => find.byKey(const Key('root-warning'));

String _dialogText(WidgetTester tester) => [
  for (final text in tester.widgetList<Text>(find.descendant(of: _dialog, matching: find.byType(Text))))
    text.data ?? '',
].join('\n');

String _footer(WidgetTester tester) => tester
    .widget<Text>(find.descendant(of: find.byKey(const Key('settings-root-footer')), matching: find.byType(Text)))
    .data!;

void main() {
  testWidgets('什么都没找到：不弹；启动时检查了一次', (tester) async {
    final h = await pumpLoggedIn(tester);
    expect(_dialog, findsNothing);
    expect(h.root.calls, 1);
  });

  testWidgets('强信号：启动后弹「可能已被 root」，列出命中的各项（弱的也列）；知道了就关，这次启动不再弹', (tester) async {
    final h = await pumpLoggedIn(tester, prepare: (h) => h.root.signals = _rooted);
    expect(_dialog, findsOneWidget);
    final text = _dialogText(tester);
    expect(text, contains('这台手机可能已被 root'));
    expect(text, contains('发现：本 App 能执行的 su（/system/bin/su）、root 管理器（Magisk）、调试版的系统。'));
    expect(text, contains('拿到 root 权限的 App 能读取本 App 的数据'));
    await tapKey(tester, 'root-warning-ok');
    expect(_dialog, findsNothing);
    expect(h.container.read(rootWarningProvider), isTrue);
    // 切到设置再回来：不再弹
    await tapKey(tester, 'tab-settings');
    await tapKey(tester, 'tab-notes');
    expect(_dialog, findsNothing);
    expect(h.root.calls, 1);
  });

  testWidgets('只有中等信号：弹「发现了 root 工具的痕迹」', (tester) async {
    await pumpLoggedIn(tester, prepare: (h) => h.root.signals = _tools);
    final text = _dialogText(tester);
    expect(text, contains('发现了 root 工具的痕迹'));
    expect(text, contains('发现：本 App 里有注入框架的痕迹（Frida、LSPosed / Vector）、隐藏工具（HMA-OSS）。'));
    expect(text, isNot(contains('可能已被 root')));
  });

  testWidgets('只有弱信号、或者证明不算数：不弹', (tester) async {
    await pumpLoggedIn(
      tester,
      prepare: (h) => h.root.signals = const RootSignals(
        su: [SuBinary('/system/xbin/su', executable: false)],
        debuggable: '1',
        buildTags: 'test-keys',
        attestation: emulatorAttestation,
      ),
    );
    expect(_dialog, findsNothing);
  });

  testWidgets('不再提醒：关掉这一项，提示可以在设置里重新打开；设置里能重新打开', (tester) async {
    final h = await pumpLoggedIn(tester, prepare: (h) => h.root.signals = _rooted);
    await tapKey(tester, 'root-warning-mute');
    expect(_dialog, findsNothing);
    expect(find.text('之后不再提醒，可以在设置里重新打开'), findsOneWidget);
    expect(h.container.read(rootWarningProvider), isFalse);

    await openSettings(tester, 'security');
    final toggle = find.byKey(const Key('settings-root-warning'));
    await tester.scrollUntilVisible(toggle, 300, scrollable: find.byType(Scrollable).last);
    // scrollUntilVisible 最后一步只是跳过去，要再出一帧，点的位置才对
    await tester.pumpAndSettle();
    expect(tester.widget<CupertinoSwitch>(toggle).value, isFalse);
    await tester.tap(toggle);
    await tester.pumpAndSettle();
    expect(h.container.read(rootWarningProvider), isTrue);
    // 这次启动已经弹过，打开开关不会再弹
    expect(_dialog, findsNothing);
  });

  testWidgets('上次选了不再提醒：启动时不弹', (tester) async {
    await pumpLoggedIn(
      tester,
      settings: const AppSettings(rootWarning: false),
      prepare: (h) => h.root.signals = _rooted,
    );
    expect(_dialog, findsNothing);
  });

  testWidgets('开着应用锁：锁着时不弹，解锁之后才弹', (tester) async {
    await pumpLoggedIn(
      tester,
      settings: const AppSettings(appLock: true),
      prepare: (h) {
        h.root.signals = _rooted;
        // 启动时自动弹的指纹框取消了：还锁着
        h.auth.outcomes.add(AuthOutcome.canceled);
      },
    );
    expect(find.byKey(const Key('app-lock-screen')), findsOneWidget);
    expect(_dialog, findsNothing);
    await tapKey(tester, 'app-lock-unlock');
    expect(find.byKey(const Key('app-lock-screen')), findsNothing);
    expect(_dialog, findsOneWidget);
  });

  test('几句话、几项连起来：中文直接连、用顿号；英文句间空一格、用逗号', () {
    final zh = lookupAppLocalizations(const Locale('zh'));
    final en = lookupAppLocalizations(const Locale('en'));
    expect(zh.sentences(['甲。', '', '乙。']), '甲。乙。');
    expect(zh.items(['甲', '乙']), '甲、乙');
    expect(en.sentences(['One.', '', 'Two.']), 'One. Two.');
    expect(en.items(['a', 'b']), 'a, b');
  });

  group('设置 · root 检测', () {
    Future<void> openRootSection(WidgetTester tester) async {
      await openSettings(tester, 'security');
      await tester.scrollUntilVisible(
        find.byKey(const Key('settings-root-footer')),
        300,
        scrollable: find.byType(Scrollable).last,
      );
    }

    testWidgets('锁着的手机：没有发现；密钥证明说 bootloader 已锁定、系统校验通过；开关默认开', (tester) async {
      await pumpLoggedIn(tester);
      await openRootSection(tester);
      expect(
        _footer(tester),
        '每次启动 App 时检查一次，发现 root 的迹象就提醒，不影响使用。这次没有发现 root 的迹象。'
        '密钥证明：bootloader 已锁定，系统校验通过。',
      );
      expect(tester.widget<CupertinoSwitch>(find.byKey(const Key('settings-root-warning'))).value, isTrue);
    });

    testWidgets('模拟器：弱信号单列，密钥证明无法验证', (tester) async {
      await pumpLoggedIn(
        tester,
        prepare: (h) => h.root.signals = const RootSignals(
          su: [SuBinary('/system/xbin/su', executable: false)],
          attestation: emulatorAttestation,
        ),
      );
      await openRootSection(tester);
      expect(
        _footer(tester),
        '每次启动 App 时检查一次，发现 root 的迹象就提醒，不影响使用。这次没有发现 root 的迹象。'
        '另有本 App 不能执行的 su（/system/xbin/su），单凭这些不提醒。'
        '密钥证明无法验证（证书链不是 Google 的，模拟器一般是这样），只看本机的检查。',
      );
    });

    testWidgets('有强信号：列出来；密钥证明说 bootloader 已解锁', (tester) async {
      await pumpLoggedIn(
        tester,
        prepare: (h) {
          h.root.signals = const RootSignals(
            managers: [InstalledApp('me.weishu.kernelsu', 'KernelSU')],
            attestation: AttestationFacts(
              chainLength: 3,
              signaturesValid: true,
              googleRoot: true,
              challengeMatches: true,
              securityLevel: 1,
              deviceLocked: false,
              verifiedBootState: 2,
            ),
          );
        },
      );
      await tapKey(tester, 'root-warning-ok');
      await openRootSection(tester);
      expect(
        _footer(tester),
        '每次启动 App 时检查一次，发现 root 的迹象就提醒，不影响使用。这次发现：root 管理器（KernelSU）、bootloader 已解锁。'
        '密钥证明：bootloader 已解锁，系统没有校验。',
      );
    });
  });
}
