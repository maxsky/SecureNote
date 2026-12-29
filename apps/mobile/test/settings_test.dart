// 设置的两级菜单（D54）：最上一层只有一列入口（当前实例、偏好、安全、验证码器、同步和缓存、分享、关于、登出），
// 点一项进到它的页面，返回回到设置。各页里的设置项怎么用见各自的测试（library_test、app_lock_test、vault_device_test……）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/app_harness.dart';
import 'support/fake_instance.dart';
import 'support/library_helpers.dart';
import 'support/otp_helpers.dart';

void main() {
  /// 自上而下的顺序（按 key）
  List<String> keysInOrder(WidgetTester tester, List<String> keys) =>
      [...keys]
        ..sort((a, b) => tester.getTopLeft(find.byKey(Key(a))).dy.compareTo(tester.getTopLeft(find.byKey(Key(b))).dy));

  const sections = [
    'settings-section-preferences',
    'settings-section-security',
    'settings-section-otp',
    'settings-section-sync',
    'settings-section-shares',
    'settings-section-about',
  ];

  testWidgets('最上一层：当前实例、偏好、安全、验证码器、同步和缓存（行尾是上次同步的时间）、分享、关于、登出；没有别的设置项', (tester) async {
    await pumpOtp(tester);
    await tapKey(tester, 'tab-settings');
    // 当前实例：名称和地址
    expect(find.descendant(of: find.byKey(const Key('settings-instances')), matching: find.text('Personal')), findsOne);
    expect(find.descendant(of: find.byKey(const Key('settings-instances')), matching: find.text(origin)), findsOne);
    expect(keysInOrder(tester, ['settings-instances', ...sections, 'settings-logout']), [
      'settings-instances',
      ...sections,
      'settings-logout',
    ]);
    expect(find.text('偏好'), findsOne);
    expect(find.text('安全'), findsOne);
    expect(find.text('验证码器'), findsOne);
    expect(find.text('同步和缓存'), findsOne);
    // 同步过了：行尾是简短的时间（今天的只写时:分）
    final detail = tester.widget<Text>(find.byKey(const Key('settings-section-sync-detail'))).data!;
    expect(detail, matches(RegExp(r'^\d{2}:\d{2}$|^\d{2}-\d{2}$|^\d{4}-\d{2}-\d{2}$')));
    // 原来平铺在这一页上的设置项都进了各自的页面
    for (final key in [
      'settings-folder-sort',
      'settings-app-lock',
      'settings-otp-show-codes',
      'settings-sync-now',
      'settings-licenses',
    ]) {
      expect(find.byKey(Key(key)), findsNothing, reason: key);
    }
  });

  testWidgets('实例不支持验证码器：没有「验证码器」这一项', (tester) async {
    await pumpOtp(tester, capable: false);
    await tapKey(tester, 'tab-settings');
    expect(find.byKey(const Key('settings-section-otp')), findsNothing);
    expect(find.byKey(const Key('settings-section-security')), findsOne);
    expect(find.byKey(const Key('settings-section-sync')), findsOne);
  });

  testWidgets('各页的内容：偏好、安全、验证码器、同步和缓存、分享、关于；返回、点「设置」都回到最上一层', (tester) async {
    await pumpOtp(tester);

    await openSettings(tester, 'preferences');
    expect(find.byKey(const Key('settings-preferences-page')), findsOne);
    for (final key in ['settings-folder-sort', 'settings-note-sort', 'settings-time-display', 'settings-end-space']) {
      expect(find.byKey(Key(key)), findsOne, reason: key);
    }
    await tester.scrollUntilVisible(
      find.byKey(const Key('settings-follow-accent')),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.byKey(const Key('settings-icon-nib')), findsOne);
    // 导航栏的返回：回到最上一层
    await back(tester);
    expect(find.byKey(const Key('settings-section-preferences')), findsOne);
    expect(find.byKey(const Key('settings-folder-sort')), findsNothing);

    await openSettings(tester, 'security');
    expect(find.byKey(const Key('settings-security-page')), findsOne);
    expect(find.byKey(const Key('settings-app-lock')), findsOne);
    expect(find.byKey(const Key('settings-unlocked-only')), findsOne);
    await tester.scrollUntilVisible(
      find.byKey(const Key('settings-root-warning')),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('私密笔记本'), findsWidgets);
    // 系统的返回键：也回到最上一层
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('settings-security-page')), findsNothing);
    expect(find.byKey(const Key('settings-section-security')), findsOne);

    await openSettings(tester, 'otp');
    expect(find.byKey(const Key('settings-otp-page')), findsOne);
    for (final key in [
      'settings-otp-show-codes',
      'settings-otp-show-next',
      'settings-otp-icons-entry',
      'settings-otp-retention',
    ]) {
      expect(find.byKey(Key(key)), findsOne, reason: key);
    }
    // 切到别的标签再回来：还在这一页；点亮着的「设置」回到最上一层
    await tapKey(tester, 'tab-notes');
    await tapKey(tester, 'tab-settings');
    expect(find.byKey(const Key('settings-otp-page')), findsOne);
    await tapKey(tester, 'tab-settings');
    expect(find.byKey(const Key('settings-otp-page')), findsNothing);
    expect(find.byKey(const Key('settings-section-otp')), findsOne);

    await openSettings(tester, 'sync');
    expect(find.byKey(const Key('settings-sync-page')), findsOne);
    for (final key in [
      'settings-last-synced',
      'settings-pending',
      'settings-sync-now',
      'settings-cache-limit',
      'settings-clear-cache',
      'settings-prefetch-images',
    ]) {
      expect(find.byKey(Key(key)), findsOne, reason: key);
    }

    await openSettings(tester, 'shares');
    expect(find.byKey(const Key('shares-page')), findsOne);

    await openSettings(tester, 'about');
    expect(find.byKey(const Key('settings-about-page')), findsOne);
    expect(find.byKey(const Key('settings-version')), findsOne);
    expect(find.byKey(const Key('settings-licenses')), findsOne);
    expect(find.byKey(const Key('settings-help')), findsOne);
    expect(find.byKey(const Key('settings-download-page')), findsOne);
  });

  testWidgets('从设置的某一页再往下一层：返回落回那一页（开源许可回到关于、图标回到验证码器）；当前实例进实例列表', (tester) async {
    await pumpOtp(tester);
    await openSettings(tester, 'about');
    await tapKey(tester, 'settings-licenses');
    expect(find.byKey(const Key('settings-about-page')), findsNothing);
    await back(tester);
    expect(find.byKey(const Key('settings-about-page')), findsOne);

    await openSettings(tester, 'otp');
    await tapKey(tester, 'settings-otp-icons-entry');
    expect(find.byKey(const Key('settings-otp-page')), findsNothing);
    await back(tester);
    expect(find.byKey(const Key('settings-otp-page')), findsOne);

    await tapKey(tester, 'tab-settings');
    await tapKey(tester, 'settings-instances');
    // 实例列表盖在标签栏上面
    expect(find.text('实例'), findsWidgets);
    expect(find.byKey(const Key('tabbar')), findsNothing);
  });
}
