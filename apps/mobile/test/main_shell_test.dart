// 底部的标签（D53）：笔记、验证码、设置，实例不支持验证码器时没有「验证码」；私密笔记本、搜索没有自己的标签，入口是笔记首页
// 导航栏左边的盾牌、右边的放大镜（library_test.dart）。私密笔记本的进出、上锁见 vault_test.dart，自动弹指纹框见 vault_device_test.dart。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/app_harness.dart';
import 'support/otp_helpers.dart';

void main() {
  /// 标签栏上自左往右的标签（按图标的 key）
  List<String> tabsInOrder(WidgetTester tester) {
    final icons = find.descendant(
      of: find.byKey(const Key('tabbar')),
      matching: find.byWidgetPredicate((w) => w is Icon && w.key is ValueKey<String>),
    );
    final keys = icons.evaluate().map((e) => ((e.widget as Icon).key! as ValueKey<String>).value).toList();
    keys.sort((a, b) => tester.getCenter(find.byKey(Key(a))).dx.compareTo(tester.getCenter(find.byKey(Key(b))).dx));
    return keys;
  }

  /// 读屏时这个标签的提示（「第 N 个标签，共 M 个」）
  String? hintOf(WidgetTester tester, String key) {
    final semantics = find.ancestor(
      of: find.byKey(Key(key)),
      matching: find.byWidgetPredicate((w) => w is Semantics && w.properties.hint != null),
    );
    return tester.widget<Semantics>(semantics.first).properties.hint;
  }

  testWidgets('实例支持验证码器：笔记、验证码、设置，读屏念第几个、共 3 个；没有「私密」「搜索」', (tester) async {
    await pumpOtp(tester);
    expect(tabsInOrder(tester), ['tab-notes', 'tab-otp', 'tab-settings']);
    expect(find.byKey(const Key('tab-vault')), findsNothing);
    expect(find.text('私密'), findsNothing);
    expect(find.text('搜索'), findsNothing);
    final localizations = CupertinoLocalizations.of(tester.element(find.byKey(const Key('tabbar'))));
    expect(hintOf(tester, 'tab-notes'), localizations.tabSemanticsLabel(tabIndex: 1, tabCount: 3));
    expect(hintOf(tester, 'tab-otp'), localizations.tabSemanticsLabel(tabIndex: 2, tabCount: 3));
    expect(hintOf(tester, 'tab-settings'), localizations.tabSemanticsLabel(tabIndex: 3, tabCount: 3));

    // 各标签点得到：验证码、设置，回到笔记还是首页
    await tapKey(tester, 'tab-otp');
    expect(find.byKey(const Key('otp-intro')), findsOneWidget);
    await tapKey(tester, 'tab-settings');
    expect(find.byKey(const Key('settings-instances')), findsOneWidget);
    await tapKey(tester, 'tab-notes');
    expect(find.byKey(const Key('library-vault')), findsOneWidget);
  });

  testWidgets('实例不支持验证码器：笔记、设置，共 2 个', (tester) async {
    await pumpOtp(tester, capable: false);
    expect(tabsInOrder(tester), ['tab-notes', 'tab-settings']);
    final localizations = CupertinoLocalizations.of(tester.element(find.byKey(const Key('tabbar'))));
    expect(hintOf(tester, 'tab-notes'), localizations.tabSemanticsLabel(tabIndex: 1, tabCount: 2));
    expect(hintOf(tester, 'tab-settings'), localizations.tabSemanticsLabel(tabIndex: 2, tabCount: 2));
    // 私密笔记本的入口照样在
    expect(find.byKey(const Key('library-vault')), findsOneWidget);
  });
}
