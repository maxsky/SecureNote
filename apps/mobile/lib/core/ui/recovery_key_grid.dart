// 恢复密钥的排法（2026-12-21 定的，验证码器和私密笔记本共用，网页照同一套）：11 组按放得下的列数排，默认 3 列
// （4 行：3、3、3、2），3 列一行放不下（大字号、窄屏）时 2 列（6 行，最后一组在左列），2 列也放不下才整体等比缩小，
// 不换行、不截断。放不放得下按实际量：每格不受限时的宽度（随字号缩放变），和这一列分到的宽度比。
// 各列等宽、铺满宽度，列间至少空 [RecoveryKeyGrid.columnGap]；每格是序号（小一号、次要颜色，在和最宽的序号一样宽的槽里
// 右对齐）加这一组，整格在列宽里居中，所以同一列的各组左边对齐。
// 序号就是核对时问的「第 N 组」。组与组之间不画短横线；复制、存成文件的照旧带短横线。
// 组里的字由调用方画：验证码器逐个画、不生成字符串（features/otp/glyphs.dart），私密笔记本用 Text。
// 输入恢复密钥时的回显（features/otp/recovery_key_entry.dart）也用它：正在输的那一组衬主色的浅底、序号用主色。
import 'dart:math' as math;

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/rendering.dart';

class RecoveryKeyGrid extends StatelessWidget {
  const RecoveryKeyGrid({super.key, required this.groups, required this.group, this.current});

  /// 每组字符的字号、字体。和下面几处空隙一起定的：正常字号下 360 宽的手机（卡片里 288）放得下 3 列
  static const groupStyle = TextStyle(fontFamily: 'monospace', fontSize: 18, height: 1.3);

  /// 列数从多到少试，一行放得下几列就排几列；最少的那种也放不下时整体缩小
  static const columnChoices = [3, 2];

  /// 列与列之间的空隙
  static const columnGap = 6.0;

  /// 行与行之间的空隙（每格上下另有 2 的留空）
  static const rowGap = 6.0;

  /// 组数
  final int groups;

  /// 第 [index] 组（从 0 开始）。和序号按基线对齐，要报得出基线（Text 自带；逐字画的 GlyphRun 自己报）
  final Widget Function(int index) group;

  /// 正在输入的那一组（从 0 开始；输入时的回显用，输满了、只是显示时为 null）
  final int? current;

  /// 每格四周留的空：衬底只给正在输入的那一格，但每格都留，衬不衬底排法都不变
  static const _cellPadding = EdgeInsets.symmetric(horizontal: 3, vertical: 2);

  @override
  Widget build(BuildContext context) {
    final numberStyle = TextStyle(
      fontSize: 13,
      height: 1.3,
      color: CupertinoColors.secondaryLabel.resolveFrom(context),
      fontFeatures: const [FontFeature.tabularFigures()],
    );
    final primary = CupertinoDynamicColor.resolve(CupertinoTheme.of(context).primaryColor, context);
    final widest = '8' * groups.toString().length;
    Widget cell(int index) {
      final isCurrent = index == current;
      return Container(
        key: ValueKey('recovery-key-cell-$index'),
        padding: _cellPadding,
        decoration: isCurrent
            ? BoxDecoration(color: primary.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(6))
            : null,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.baseline,
          textBaseline: TextBaseline.alphabetic,
          children: [
            Stack(
              alignment: AlignmentDirectional.centerEnd,
              children: [
                Visibility.maintain(visible: false, child: Text(widest, style: numberStyle)),
                Text('${index + 1}', style: isCurrent ? numberStyle.copyWith(color: primary) : numberStyle),
              ],
            ),
            const SizedBox(width: 6),
            group(index),
          ],
        ),
      );
    }

    return _GridLayout(children: [for (var index = 0; index < groups; index++) cell(index)]);
  }
}

/// 排几列、每格缩放多少
typedef RecoveryGridPlan = ({int columns, double columnWidth, double scale});

/// [width] 宽里放不受限时宽 [cellWidth] 的格子：从 [RecoveryKeyGrid.columnChoices] 里挑放得下的最多列数；
/// 都放不下时用最少的列数，格子等比缩小到列宽
RecoveryGridPlan planRecoveryGrid(double width, double cellWidth) {
  double columnWidth(int columns) => math.max(0, (width - (columns - 1) * RecoveryKeyGrid.columnGap) / columns);
  for (final columns in RecoveryKeyGrid.columnChoices) {
    final available = columnWidth(columns);
    if (cellWidth <= available + precisionErrorTolerance) return (columns: columns, columnWidth: available, scale: 1);
  }
  final columns = RecoveryKeyGrid.columnChoices.last;
  final available = columnWidth(columns);
  return (columns: columns, columnWidth: available, scale: available / cellWidth);
}

class _GridLayout extends MultiChildRenderObjectWidget {
  const _GridLayout({required super.children});

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderRecoveryGrid();
}

class _GridParentData extends ContainerBoxParentData<RenderBox> {}

/// 先把每格按不受限的大小排一遍，再按 [planRecoveryGrid] 定列数，格子在自己那一列里居中（缩小时按比例画）
class _RenderRecoveryGrid extends RenderBox
    with
        ContainerRenderObjectMixin<RenderBox, _GridParentData>,
        RenderBoxContainerDefaultsMixin<RenderBox, _GridParentData> {
  double _scale = 1;
  final _layers = <LayerHandle<TransformLayer>>[];

  @override
  void setupParentData(RenderBox child) {
    if (child.parentData is! _GridParentData) child.parentData = _GridParentData();
  }

  /// 各格不受限时的大小里最宽、最高的
  Size _cellSize(Size Function(RenderBox child) sizeOf) {
    var width = 0.0;
    var height = 0.0;
    for (var child = firstChild; child != null; child = childAfter(child)) {
      final size = sizeOf(child);
      width = math.max(width, size.width);
      height = math.max(height, size.height);
    }
    return Size(width, height);
  }

  Size _sizeFor(BoxConstraints constraints, Size cell) {
    assert(constraints.hasBoundedWidth, 'RecoveryKeyGrid 要放在宽度有限的地方');
    final plan = planRecoveryGrid(constraints.maxWidth, cell.width);
    final rows = (childCount + plan.columns - 1) ~/ plan.columns;
    final height = rows == 0 ? 0.0 : rows * cell.height * plan.scale + (rows - 1) * RecoveryKeyGrid.rowGap;
    return constraints.constrain(Size(constraints.maxWidth, height));
  }

  @override
  Size computeDryLayout(covariant BoxConstraints constraints) =>
      _sizeFor(constraints, _cellSize((child) => child.getDryLayout(const BoxConstraints())));

  @override
  void performLayout() {
    for (var child = firstChild; child != null; child = childAfter(child)) {
      child.layout(const BoxConstraints(), parentUsesSize: true);
    }
    final cell = _cellSize((child) => child.size);
    size = _sizeFor(constraints, cell);
    final plan = planRecoveryGrid(constraints.maxWidth, cell.width);
    _scale = plan.scale;
    final rowHeight = cell.height * plan.scale;
    var index = 0;
    for (var child = firstChild; child != null; child = childAfter(child), index++) {
      final row = index ~/ plan.columns;
      final column = index % plan.columns;
      final width = child.size.width * plan.scale;
      final height = child.size.height * plan.scale;
      (child.parentData! as _GridParentData).offset = Offset(
        column * (plan.columnWidth + RecoveryKeyGrid.columnGap) + (plan.columnWidth - width) / 2,
        row * (rowHeight + RecoveryKeyGrid.rowGap) + (rowHeight - height) / 2,
      );
    }
  }

  @override
  double computeMinIntrinsicWidth(double height) => 0;

  @override
  double computeMaxIntrinsicWidth(double height) {
    final cell = _cellSize((child) => Size(child.getMaxIntrinsicWidth(double.infinity), 0));
    final columns = RecoveryKeyGrid.columnChoices.first;
    return columns * cell.width + (columns - 1) * RecoveryKeyGrid.columnGap;
  }

  @override
  double computeMinIntrinsicHeight(double width) => computeDryLayout(BoxConstraints(maxWidth: width)).height;

  @override
  double computeMaxIntrinsicHeight(double width) => computeMinIntrinsicHeight(width);

  Matrix4 _transformOf(RenderBox child) {
    final offset = (child.parentData! as _GridParentData).offset;
    return Matrix4.translationValues(offset.dx, offset.dy, 0)..scaleByDouble(_scale, _scale, 1, 1);
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    var index = 0;
    for (var child = firstChild; child != null; child = childAfter(child), index++) {
      if (_layers.length <= index) _layers.add(LayerHandle<TransformLayer>());
      final childOffset = (child.parentData! as _GridParentData).offset;
      if (_scale == 1) {
        _layers[index].layer = null;
        context.paintChild(child, offset + childOffset);
        continue;
      }
      final current = child;
      _layers[index].layer = context.pushTransform(
        needsCompositing,
        offset + childOffset,
        Matrix4.diagonal3Values(_scale, _scale, 1),
        (context, offset) => context.paintChild(current, offset),
        oldLayer: _layers[index].layer,
      );
    }
  }

  @override
  void applyPaintTransform(covariant RenderBox child, Matrix4 transform) => transform.multiply(_transformOf(child));

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) {
    for (var child = lastChild; child != null; child = childBefore(child)) {
      final current = child;
      final hit = result.addWithPaintTransform(
        transform: _transformOf(current),
        position: position,
        hitTest: (result, transformed) => current.hitTest(result, position: transformed),
      );
      if (hit) return true;
    }
    return false;
  }

  @override
  void dispose() {
    for (final layer in _layers) {
      layer.layer = null;
    }
    super.dispose();
  }
}
