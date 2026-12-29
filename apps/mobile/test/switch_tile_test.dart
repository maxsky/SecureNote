// 设置页带开关的行（SwitchTile）：点文字和点开关一样会切换，只切一次；禁用时整行不响应；读屏时整行是一个节点
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:securenote/core/ui/grouped_list.dart';

void main() {
  Future<List<bool>> pumpTile(WidgetTester tester, {bool value = false, bool enabled = true}) async {
    final changes = <bool>[];
    await tester.pumpWidget(
      CupertinoApp(
        home: CupertinoPageScaffold(
          child: Center(
            child: SwitchTile(
              key: const Key('row'),
              switchKey: const Key('switch'),
              leading: const Icon(LucideIcons.lock),
              title: const Text('应用锁'),
              value: value,
              onChanged: enabled ? changes.add : null,
            ),
          ),
        ),
      ),
    );
    return changes;
  }

  testWidgets('点文字切换', (tester) async {
    final changes = await pumpTile(tester);
    await tester.tap(find.text('应用锁'));
    await tester.pump();
    expect(changes, [true]);
  });

  testWidgets('开着时点文字关掉', (tester) async {
    final changes = await pumpTile(tester, value: true);
    await tester.tap(find.text('应用锁'));
    await tester.pump();
    expect(changes, [false]);
  });

  testWidgets('点开关本身只切一次（行的点击不会再触发一次）', (tester) async {
    final changes = await pumpTile(tester);
    await tester.tap(find.byKey(const Key('switch')));
    await tester.pumpAndSettle();
    expect(changes, [true]);
  });

  testWidgets('禁用时点文字、点开关都没有反应', (tester) async {
    final changes = await pumpTile(tester, enabled: false);
    await tester.tap(find.text('应用锁'), warnIfMissed: false);
    await tester.tap(find.byKey(const Key('switch')), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(changes, isEmpty);
  });

  testWidgets('读屏：整行一个节点，读出标题和开关状态，能点', (tester) async {
    final semantics = tester.ensureSemantics();
    final changes = await pumpTile(tester, value: true);
    expect(
      tester.getSemantics(find.byKey(const Key('row'))),
      isSemantics(label: '应用锁', hasToggledState: true, isToggled: true, hasTapAction: true),
    );
    tester.semantics.tap(find.semantics.byLabel('应用锁'));
    await tester.pumpAndSettle();
    expect(changes, [false]);
    semantics.dispose();
  });
}
