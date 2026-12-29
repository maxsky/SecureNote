// 恢复密钥按放得下的列数排（core/ui/recovery_key_grid.dart）：验证码器逐字画的、输入时的回显、私密笔记本的都一样。
// 一行放得下 3 格就 3 列（4 行：3、3、3、2），刚好放不下就 2 列（6 行，第 11 组在最后一行的左列），2 列也放不下才缩小；
// 各列等宽、铺满卡片里的宽度，每格在列宽里居中；序号和这一组按基线对齐，第 N 个序号旁边就是第 N 组；不溢出。
// 输入时的回显，正在输的那一组序号用主色（衬底）。
//
// 部件测试的字体每个字都是一个字号宽（手机上的等宽字体约 0.6 个），同样的屏幕宽度这里格子宽得多：360 宽、正常字号
// 在手机上是 3 列，这里是 2 列。所以 3 列和 2 列的分界按这里量出来的格子宽度算屏幕宽度来测；手机上各宽度、字号下几列
// 由电脑上用真字体渲染的截图核对（docs/15-mobile-client.md 第 6.7 节）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/ui/recovery_key_grid.dart';
import 'package:securenote/domain/otp/otp_ward.dart';
import 'package:securenote/features/otp/glyphs.dart';
import 'package:securenote/features/otp/recovery_key_entry.dart';
import 'package:securenote/features/otp/recovery_key_steps.dart';
import 'package:securenote/features/vault/recovery_key_panel.dart';
import 'package:securenote/l10n/app_localizations.dart';

import 'support/fake_otp.dart';

/// 卡片的外边距（20）和内边距（16），两边各一份
const cardInsets = 2 * 20 + 2 * 16;

/// 卡片里的宽度
double innerWidth(double screen) => screen - cardInsets;

Future<void> pumpPage(
  WidgetTester tester,
  Widget page, {
  double width = 320,
  double textScale = 1,
  List<Override> overrides = const [],
}) async {
  tester.view.physicalSize = Size(width * 3, 900 * 3);
  tester.view.devicePixelRatio = 3;
  tester.platformDispatcher.textScaleFactorTestValue = textScale;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  await tester.pumpWidget(
    ProviderScope(
      overrides: overrides,
      child: CupertinoApp(
        locale: const Locale('zh', 'CN'),
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        home: CupertinoPageScaffold(child: page),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> pumpGlyphs(WidgetTester tester, {double width = 320, double textScale = 1}) {
  final ward = FakeOtpWard()..holdingRecovery = true;
  return pumpPage(
    tester,
    RecoveryKeyShow(glyphs: ward.recoveryGlyphs(), title: '恢复密钥', intro: '抄下来', onNext: () {}),
    width: width,
    textScale: textScale,
  );
}

const recoveryKey = 'ABCDE-FGHJK-MNPQR-STVWX-YZ012-34567-89ABC-DEFGH-JKMNP-QRSTV-WXYZ0';

Future<void> pumpPanel(WidgetTester tester, {double width = 320, double textScale = 1}) => pumpPage(
  tester,
  ListView(children: const [RecoveryKeyPanel(recoveryKey: recoveryKey)]),
  width: width,
  textScale: textScale,
);

/// 第 [n] 个序号（从 1 开始）
Finder number(Finder grid, int n) => find.descendant(of: grid, matching: find.text('$n'));

/// 第 [n] 格：序号和这一组
Finder cell(Finder grid, int n) =>
    find.descendant(of: grid, matching: find.byKey(ValueKey('recovery-key-cell-${n - 1}')));

/// 按基线对齐时那条基线在屏幕上的高度
double baselineOf(WidgetTester tester, Finder finder) {
  final box = tester.renderObject<RenderBox>(finder);
  return box.localToGlobal(Offset(0, box.getDryBaseline(box.constraints, TextBaseline.alphabetic)!)).dy;
}

/// 这时排成了几列（第一行有几格）
int columnsOf(WidgetTester tester, Finder grid) {
  final top = tester.getRect(cell(grid, 1)).top;
  var columns = 0;
  while (columns < 11 && (tester.getRect(cell(grid, columns + 1)).top - top).abs() < 0.01) {
    columns++;
  }
  return columns;
}

/// 一行刚好放得下 [columns] 个宽 [cell] 的格子的屏幕宽度
double screenFitting(int columns, double cell) =>
    columns * cell + (columns - 1) * RecoveryKeyGrid.columnGap + cardInsets;

/// 排成 [columns] 列、铺满 [width]；[group] 找第 n 格里的那一组
void expectGrid(
  WidgetTester tester,
  Finder grid,
  double width,
  Finder Function(Finder cell, int n) group, {
  required int columns,
}) {
  expect(tester.takeException(), isNull);
  final box = tester.getRect(grid);
  expect(box.width, width);
  expect(cell(grid, 12), findsNothing);
  expect(columnsOf(tester, grid), columns);
  const gap = RecoveryKeyGrid.columnGap;
  final columnWidth = (box.width - (columns - 1) * gap) / columns;
  for (var n = 1; n <= 11; n++) {
    final row = (n - 1) ~/ columns;
    final column = (n - 1) % columns;
    final rect = tester.getRect(cell(grid, n));
    // 在自己那一列里居中，不超出列宽
    expect(
      rect.center.dx,
      moreOrLessEquals(box.left + column * (columnWidth + gap) + columnWidth / 2, epsilon: 0.5),
      reason: '第 $n 组',
    );
    expect(rect.width, lessThanOrEqualTo(columnWidth + 0.01), reason: '第 $n 组');
    // 同一行的上沿对齐；同一列的各格左边对齐、一格比一格低
    if (column > 0) {
      expect(rect.top, moreOrLessEquals(tester.getRect(cell(grid, n - 1)).top, epsilon: 0.01), reason: '第 $n 组');
    }
    if (row > 0) {
      final above = tester.getRect(cell(grid, n - columns));
      expect(rect.left, moreOrLessEquals(above.left, epsilon: 0.01), reason: '第 $n 组');
      expect(rect.top, greaterThan(above.bottom), reason: '第 $n 组');
    }
    // 第 n 个序号旁边是第 n 组，和它按基线对齐
    final groupFinder = group(cell(grid, n), n);
    expect(groupFinder, findsOneWidget, reason: '第 $n 组');
    expect(
      baselineOf(tester, groupFinder),
      moreOrLessEquals(baselineOf(tester, number(grid, n)), epsilon: 0.01),
      reason: '第 $n 组',
    );
  }
}

/// 格子不受限时的宽度：放在很宽的屏幕上量（3 列、不缩小）
Future<double> naturalCell(WidgetTester tester, Finder grid, Future<void> Function(double width) pump) async {
  await pump(2000);
  expect(columnsOf(tester, grid), 3);
  return tester.getRect(cell(grid, 1)).width;
}

/// 三处共用的几条：3 列和 2 列的分界、窄屏和大字号
void layoutCases(
  Finder grid,
  Finder Function(Finder cell, int n) group,
  Future<void> Function(WidgetTester tester, {double width, double textScale}) pump,
) {
  testWidgets('一行放得下 3 格就 3 列（3、3、3、2），刚好放不下就 2 列，都铺满、不缩小', (tester) async {
    final width = await naturalCell(tester, grid, (width) => pump(tester, width: width));
    final three = screenFitting(3, width);
    await pump(tester, width: three);
    expectGrid(tester, grid, innerWidth(three), group, columns: 3);
    expect(tester.getRect(cell(grid, 1)).width, moreOrLessEquals(width, epsilon: 0.01));
    await pump(tester, width: three - 1);
    expectGrid(tester, grid, innerWidth(three - 1), group, columns: 2);
    expect(tester.getRect(cell(grid, 1)).width, moreOrLessEquals(width, epsilon: 0.01));
  });

  testWidgets('2 列也放不下时 2 列、等比缩小；320 宽、字号 1.3 和 2 倍都不溢出', (tester) async {
    final width = await naturalCell(tester, grid, (width) => pump(tester, width: width));
    final two = screenFitting(2, width);
    await pump(tester, width: two - 10);
    expectGrid(tester, grid, innerWidth(two - 10), group, columns: 2);
    expect(tester.getRect(cell(grid, 1)).width, lessThan(width));
    for (final (screen, scale) in [(320.0, 1.0), (320.0, 1.3), (320.0, 2.0), (412.0, 1.3), (412.0, 2.0)]) {
      await pump(tester, width: screen, textScale: scale);
      expectGrid(tester, grid, innerWidth(screen), group, columns: 2);
    }
  });
}

void main() {
  group('列数', () {
    test('从 3 列试起，放得下就用；都放不下时 2 列、缩到列宽', () {
      // 360 宽的手机，卡片里 288：3 列时每列 (288 - 2 × 6) / 3 = 92
      expect(planRecoveryGrid(288, 92), (columns: 3, columnWidth: 92.0, scale: 1.0));
      expect(planRecoveryGrid(288, 92.5).columns, 2);
      // 320 宽，卡片里 248：3 列时每列不到 79，2 列时每列 (248 - 6) / 2 = 121
      expect(planRecoveryGrid(248, 88), (columns: 2, columnWidth: 121.0, scale: 1.0));
      expect(planRecoveryGrid(248, 151.25), (columns: 2, columnWidth: 121.0, scale: 0.8));
    });
  });

  group('验证码器（逐字画的）', () {
    final grid = find.byKey(const Key('otp-recovery-key'));
    Finder glyphRun(Finder cell, int n) => find.descendant(
      of: cell,
      matching: find.byWidgetPredicate(
        (w) => w is GlyphRun && w.from == (n - 1) * RecoveryGlyphs.groupLength && w.count == RecoveryGlyphs.groupLength,
      ),
    );
    layoutCases(grid, glyphRun, pumpGlyphs);
  });

  group('验证码器：输入恢复密钥时的回显', () {
    final grid = find.byKey(const Key('otp-recovery-entry'));
    Finder glyphRun(Finder cell, int n) => find.descendant(
      of: cell,
      matching: find.byWidgetPredicate((w) => w is GlyphRun && w.from == (n - 1) * RecoveryGlyphs.groupLength),
    );
    final ward = FakeOtpWard();

    Future<void> pumpEntry(WidgetTester tester, {double width = 320, double textScale = 1}) => pumpPage(
      tester,
      RecoveryKeyEntry(
        controller: RecoveryKeyEntryController(),
        builder: (context, echo, keyboard) => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(child: ListView(children: [echo])),
            keyboard,
          ],
        ),
      ),
      width: width,
      textScale: textScale,
      overrides: [otpWardProvider.overrideWithValue(ward)],
    );

    Future<void> type(WidgetTester tester, int count) async {
      for (var i = 0; i < count; i++) {
        await tester.tap(find.byKey(Key('otp-key-${RecoveryGlyphs.alphabet[i % 32]}')));
        await tester.pump();
      }
    }

    /// 序号用主色的那几组（正在输的）
    List<int> highlighted(WidgetTester tester) {
      final context = tester.element(grid);
      final primary = CupertinoDynamicColor.resolve(CupertinoTheme.of(context).primaryColor, context);
      return [
        for (var n = 1; n <= RecoveryGlyphs.groups; n++)
          if (tester.widget<Text>(number(grid, n)).style?.color == primary) n,
      ];
    }

    layoutCases(grid, glyphRun, pumpEntry);

    testWidgets('和显示的一样排；正在输的那一组看得出来，输满了就不标', (tester) async {
      await pumpEntry(tester);
      expectGrid(tester, grid, innerWidth(320), glyphRun, columns: 2);
      expect(highlighted(tester), [1]);
      await type(tester, 7);
      expect(highlighted(tester), [2]);
      await type(tester, 3);
      expect(highlighted(tester), [3]);
      await tester.tap(find.byKey(const Key('otp-key-backspace')));
      await tester.pump();
      expect(highlighted(tester), [2]);
      await type(tester, RecoveryGlyphs.length - 9);
      expect(highlighted(tester), isEmpty);
      // 衬底不改排法：输满之后各格的位置和刚才一样
      expectGrid(tester, grid, innerWidth(320), glyphRun, columns: 2);
    });
  });

  group('私密笔记本', () {
    final grid = find.byKey(const Key('recovery-key'));
    final groups = recoveryKey.split('-');
    Finder text(Finder cell, int n) =>
        find.descendant(of: cell, matching: find.byKey(Key('recovery-key-group-${n - 1}')));

    testWidgets('第 N 个序号旁边是第 N 段，不带短横线', (tester) async {
      await pumpPanel(tester);
      expect([for (var i = 0; i < groups.length; i++) tester.widget<Text>(text(grid, i + 1)).data], groups);
      expect(find.textContaining('-'), findsNothing);
    });

    layoutCases(grid, text, pumpPanel);
  });
}
