import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/ui/ui_kit.dart';

void main() {
  Future<Color?> labelColor(WidgetTester tester, Brightness brightness, {VoidCallback? onPressed}) async {
    await tester.pumpWidget(
      CupertinoApp(
        theme: CupertinoThemeData(brightness: brightness),
        home: CupertinoPageScaffold(
          child: PrimaryButton(label: '下一步', onPressed: onPressed),
        ),
      ),
    );
    final style = DefaultTextStyle.of(tester.element(find.text('下一步'))).style
        .merge(tester.widget<Text>(find.text('下一步')).style);
    return style.color == null ? null : Color(style.color!.toARGB32());
  }

  testWidgets('不能点的主按钮：字用淡色，深色模式下不再是亮白字（看着像能点）', (tester) async {
    final dark = await labelColor(tester, Brightness.dark);
    expect(dark, Color(CupertinoColors.tertiaryLabel.darkColor.toARGB32()));
    final light = await labelColor(tester, Brightness.light);
    expect(light, Color(CupertinoColors.tertiaryLabel.color.toARGB32()));
    // 能点的照旧是系统给的白字
    final enabled = await labelColor(tester, Brightness.dark, onPressed: () {});
    expect(enabled, isNot(Color(CupertinoColors.tertiaryLabel.darkColor.toARGB32())));
  });
}
