// 模拟器、真机上的集成测试：平台通道（MainActivity）和 App 的启动。CI 不跑，提交前在本机跑：
//   flutter test integration_test -d <设备> --dart-define=SN_BASE_URL=...（connect_test.dart 要一个本地实例，见那里的说明）
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:securenote/app.dart';
import 'package:securenote/core/platform/app_icon.dart';
import 'package:securenote/core/platform/system_accent.dart';
import 'package:securenote/core/platform/webview_info.dart';
import 'package:securenote/core/platform/window_guard.dart';
import 'package:securenote/domain/device/root_check.dart';
import 'package:sn_device/root_signals.dart';

/// 在真机上跑（--dart-define=SN_PHYSICAL=true）：root 的信号看手机本身，不按模拟器核对
const _physical = bool.fromEnvironment('SN_PHYSICAL');

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('读得到系统 WebView 的包名和版本', (tester) async {
    final info = await readWebViewInfo();
    expect(info, isNotNull);
    expect(info!.packageName, isNotEmpty);
    expect(info.major, isNotNull, reason: info.versionName);
    // 达不达得到门槛看设备：Android 14 的模拟器上 WebView 停在 113，正好用来看门槛以下的样子
    debugPrint('WebView ${info.packageName} ${info.versionName} supported=${info.supported}');
  });

  testWidgets('跟随手机配色的取色：Android 12 起有，两档颜色不透明', (tester) async {
    final accent = await readSystemAccent();
    // Android 11 及以下读不到，是 null；Android 12 起读得到
    if (accent != null) {
      expect(accent.light.a, 1.0);
      expect(accent.dark.a, 1.0);
      expect(accent.light, isNot(accent.dark));
    }
  });

  testWidgets('窗口的截屏保护可以开关', (tester) async {
    final window = ChannelWindowPlatform();
    await window.setSecure(true);
    await window.setSecure(false);
    expect(await window.setRecentsScreenshotEnabled(true), isA<bool>());
    // 息屏的通道跟着引擎登记，回一个数
    await window.flush();
  });

  testWidgets('启动图标：默认笔尖，换成便签再换回来，引擎一直在；两套都画得出预览', (tester) async {
    addTearDown(() => AppIconSwitcher.set(AppIcon.nib));
    expect(await AppIconSwitcher.current(), AppIcon.nib);
    for (final icon in AppIcon.values) {
      final png = await AppIconSwitcher.preview(icon, 192);
      expect(png, isNotNull);
      final image = await decodeImageFromList(png!);
      expect([image.width, image.height], [192, 192]);
    }
    // 当前界面是从笔尖那个入口打开的。切换后从新入口重新打开，接上的还是这个引擎，测试能接着跑
    await AppIconSwitcher.set(AppIcon.noteLock);
    expect(await AppIconSwitcher.current(), AppIcon.noteLock);
    await tester.pump(const Duration(seconds: 2));
    await AppIconSwitcher.set(AppIcon.nib);
    expect(await AppIconSwitcher.current(), AppIcon.nib);
  });

  testWidgets('root 的信号（M13 阶段 1）：通道通，密钥证明取得到证书链、读得懂；模拟器上不提醒', (tester) async {
    final signals = await const ChannelRootSignals().collect();
    expect(signals, isNotNull);
    final facts = signals!.attestation!;
    final assessment = assessRoot(signals);
    // 各机型的原始结果和耗时记在输出里（计划里待查的「密钥证明在真机上的耗时」）
    debugPrint(
      'SNROOT su=${[for (final su in signals.su) '${su.path}:${su.executable}']} '
      'managers=${[for (final app in signals.managers) app.package]} '
      'frameworks=${[for (final app in signals.frameworks) app.package]} '
      'hiders=${[for (final app in signals.hiders) app.package]} hooks=${signals.hooks} '
      'debuggable=${signals.debuggable} type=${signals.buildType} tags=${signals.buildTags}',
    );
    debugPrint(
      'SNROOT attestation error=${facts.error} chain=${facts.chainLength} signatures=${facts.signaturesValid} '
      'google=${facts.googleRoot} revoked=${facts.revoked}/${facts.revokedReason} challenge=${facts.challengeMatches} '
      'version=${facts.attestationVersion} level=${facts.securityLevel} keymaster=${facts.keymasterVersion} '
      'locked=${facts.deviceLocked} boot=${facts.verifiedBootState} parse=${facts.parseError} ms=${facts.millis}',
    );
    debugPrint('SNROOT assessment hits=${assessment.hits} issue=${assessment.issue} warn=${assessment.warn}');
    expect(facts.error, isNull);
    expect(facts.signaturesValid, isTrue);
    expect(facts.parseError, isNull);
    expect(facts.challengeMatches, isTrue);
    if (!_physical) {
      // google_apis 镜像：软件级的证明、根不是 Google 的；自带的 su 本 App 执行不了
      expect(facts.googleRoot, isFalse);
      expect(assessment.issue, isNot(isNull));
      expect([
        for (final su in signals.su)
          if (su.executable) su.path,
      ], isEmpty);
      expect(assessment.warn, isFalse);
    }
  });

  testWidgets('App 启动后（还没有登记实例）显示连接页', (tester) async {
    await tester.pumpWidget(const ProviderScope(child: SecureNoteApp()));
    await tester.pumpAndSettle();
    expect(find.byType(CupertinoSliverNavigationBar), findsOneWidget);
    expect(find.byKey(const Key('connect-address')), findsOneWidget);
  });
}
