// 全 App 的对话框（core/ui/app_dialog.dart）：宽 320，屏幕窄时左右各留 24；两个按钮按现在的字号都放得进半行时并排，
// 手机字号调大、放不下时上下排；按钮的字不缩小、不截断，太长就折行；两种排法都点得动；字号调大时正文滚动、不溢出。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/ui/app_dialog.dart';

void main() {
  /// 手机屏幕（1080×2400，411 宽）上画一个对话框。[scale] 是系统字号的倍数。返回点过的按钮
  Future<List<String>> pumpDialog(
    WidgetTester tester, {
    double scale = 1,
    double width = 1080,
    required List<String> labels,
    String content = '把这篇笔记移入私密笔记本之后，原来的那份随后彻底删除，不进回收站。',
  }) async {
    final tapped = <String>[];
    tester.view.physicalSize = Size(width, 2400);
    tester.view.devicePixelRatio = 2.625;
    addTearDown(tester.view.reset);
    tester.platformDispatcher.textScaleFactorTestValue = scale;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await tester.pumpWidget(
      CupertinoApp(
        home: CupertinoPageScaffold(
          child: AppDialog(
            title: const Text('把这篇笔记移入私密笔记本'),
            content: Text(content),
            actions: [
              for (final (index, label) in labels.indexed)
                AppDialogAction(
                  key: Key('action-$index'),
                  isDefaultAction: index == labels.length - 1,
                  onPressed: () => tapped.add(label),
                  child: Text(label),
                ),
            ],
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    return tapped;
  }

  double surfaceWidth(WidgetTester tester) => tester.getSize(find.byType(CupertinoPopupSurface)).width;

  testWidgets('平常的字号：宽 320，两个按钮并排、一样宽', (tester) async {
    final tapped = await pumpDialog(tester, labels: ['取消', '移入私密笔记本']);
    expect(surfaceWidth(tester), appDialogWidth);
    final cancel = tester.getRect(find.byKey(const Key('action-0')));
    final confirm = tester.getRect(find.byKey(const Key('action-1')));
    expect(cancel.top, confirm.top);
    expect(cancel.width, closeTo(confirm.width, 0.01));
    expect(cancel.right, lessThanOrEqualTo(confirm.left));
    await tester.tap(find.text('移入私密笔记本'));
    await tester.tap(find.text('取消'));
    expect(tapped, ['移入私密笔记本', '取消']);
  });

  testWidgets('字号调到 200%：并排放不下就上下排，每个按钮占满一行，字是一整行、没被截断；照样点得动', (tester) async {
    final tapped = await pumpDialog(tester, scale: 2, labels: ['取消', '移入私密笔记本']);
    final cancel = tester.getRect(find.byKey(const Key('action-0')));
    final confirm = tester.getRect(find.byKey(const Key('action-1')));
    expect(confirm.top, greaterThanOrEqualTo(cancel.bottom), reason: '上下排');
    expect(cancel.width, appDialogWidth);
    expect(confirm.width, appDialogWidth);
    final paragraph = tester.renderObject<RenderParagraph>(find.text('移入私密笔记本'));
    expect(paragraph.didExceedMaxLines, isFalse);
    // 一整行：高度不超过一行字（17 号左右的字放大两倍）
    expect(tester.getSize(find.text('移入私密笔记本')).height, lessThan(16.8 * 2 * 1.6));
    await tester.tap(find.text('移入私密笔记本'));
    await tester.tap(find.text('取消'));
    expect(tapped, ['移入私密笔记本', '取消']);
  });

  testWidgets('按钮的字比整行还长：折行显示全部，按钮跟着变高，不截断', (tester) async {
    const long = '这是一个特别特别长的按钮文字，用来看手机字号调大之后会不会被截断成省略号';
    await pumpDialog(tester, scale: 2, labels: ['取消', long]);
    final paragraph = tester.renderObject<RenderParagraph>(find.text(long));
    expect(paragraph.didExceedMaxLines, isFalse);
    final lines = paragraph.getBoxesForSelection(TextSelection(baseOffset: 0, extentOffset: long.length));
    final rows = {for (final box in lines) box.top.round()};
    expect(rows.length, greaterThan(1), reason: '折成了几行');
    expect(tester.getSize(find.byKey(const Key('action-1'))).height, greaterThan(45));
  });

  testWidgets('三个按钮：上下排；字号调大时正文滚动，不溢出', (tester) async {
    await pumpDialog(
      tester,
      scale: 2,
      labels: ['继续', '去关闭', '取消'],
      content: List.filled(20, '下面的服务能读取屏幕上的内容，私密笔记本里的文字可能被它们读到。').join(),
    );
    final rects = [for (var i = 0; i < 3; i++) tester.getRect(find.byKey(Key('action-$i')))];
    expect(rects[1].top, greaterThanOrEqualTo(rects[0].bottom));
    expect(rects[2].top, greaterThanOrEqualTo(rects[1].bottom));
    // 按钮都在屏幕里（正文太长时滚动，按钮一直看得见）
    final screen = tester.view.physicalSize.height / tester.view.devicePixelRatio;
    expect(rects[2].bottom, lessThanOrEqualTo(screen));
    expect(tester.takeException(), isNull);
  });

  testWidgets('屏幕窄（360 宽）：左右各留 24', (tester) async {
    await pumpDialog(tester, width: 360 * 2.625, labels: ['取消', '好']);
    expect(surfaceWidth(tester), 360 - 48);
  });
}
