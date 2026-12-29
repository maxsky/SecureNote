// 设置的两级菜单（D54）：最上一层是一列入口，设置项在各自的页面里。各集成测试共用；compat_test.dart、
// upgrade_seed_test.dart 要和旧版本的 App 一起编译，不引用这里。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';

/// 切到「设置」，回到最上一层（停在某一页里的话再点一下「设置」）
Future<void> openSettingsTop(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('tab-settings')));
  await tester.pumpAndSettle();
  if (find.byKey(const Key('settings-instances')).evaluate().isEmpty) {
    await tester.tap(find.byKey(const Key('tab-settings')));
    await tester.pumpAndSettle();
  }
}

/// 进设置的某一页：[section] 是 preferences、security、otp、sync、shares、about
Future<void> openSettings(WidgetTester tester, String section) async {
  await openSettingsTop(tester);
  final entry = find.byKey(Key('settings-section-$section'));
  await tester.scrollUntilVisible(entry, 200, scrollable: find.byType(Scrollable).first);
  await tester.pumpAndSettle();
  await tester.tap(entry);
  await tester.pumpAndSettle();
}
