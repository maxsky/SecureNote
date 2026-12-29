// 进私密笔记本（D53）：底部没有它的标签，入口是笔记首页导航栏左边的盾牌。各集成测试共用；compat_test.dart、
// upgrade_seed_test.dart 要和旧版本的 App 一起编译，不引用这里，各自写。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';

/// 在笔记首页点导航栏左边的盾牌（「私密笔记本」）
Future<void> openVault(WidgetTester tester) async {
  final entry = find.byKey(const Key('library-vault'));
  await tester.scrollUntilVisible(entry, 200, scrollable: find.byType(Scrollable).first);
  await tester.pumpAndSettle();
  await tester.tap(entry);
  await tester.pumpAndSettle();
}
