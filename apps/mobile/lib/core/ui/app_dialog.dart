// 全 App 的对话框：照 Cupertino 的提示框（CupertinoAlertDialog）画，只是宽一些。
// CupertinoAlertDialog 的宽度写死在 270，长一点的说明要折成很多行（2026-12-05 看移动的截图时说太窄）。这里是 320
// （和移动 Web 用的 Vant 对话框默认一样），屏幕窄时左右各留 24。其余照原来的：毛玻璃底、标题和正文的字号行距、
// 细分隔线、按下时变灰、内容太长时正文滚动而按钮一直在、键盘弹出时整个往上让。
// 按钮的排法也照 CupertinoAlertDialog（它的 _RenderAlertDialogActionsLayout）：正好两个、而且按现在的字号都能在半行里
// 放下一整行字时并排，否则上下排；按钮的字不缩小、不截断，一行放不下就折行，按钮跟着变高。手机里字号调大时按钮的字
// 照样完整（2026-12-05 问的）。
// 用法和 CupertinoAlertDialog 一样：showCupertinoDialog 的 builder 里返回它，按钮用 [AppDialogAction]
// （CupertinoDialogAction 只在 CupertinoAlertDialog 里点得动）。
import 'dart:math' as math;

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/rendering.dart';

/// 对话框的宽度
const double appDialogWidth = 320;

/// 和 Cupertino 的提示框同一个底色、按下时的颜色、分隔线的粗细
const _dialogColor = CupertinoDynamicColor.withBrightness(color: Color(0xCCF2F2F2), darkColor: Color(0xCC2D2D2D));
const _pressedColor = CupertinoDynamicColor.withBrightness(color: Color(0xFFE1E1E1), darkColor: Color(0xFF404040));
const _dividerThickness = 0.3;
const _edgePadding = 20.0;

const _titleStyle = TextStyle(
  fontFamily: 'CupertinoSystemText',
  inherit: false,
  fontSize: 17,
  fontWeight: FontWeight.w600,
  height: 1.3,
  letterSpacing: -0.5,
  textBaseline: TextBaseline.alphabetic,
);

const _contentStyle = TextStyle(
  fontFamily: 'CupertinoSystemText',
  inherit: false,
  fontSize: 13,
  fontWeight: FontWeight.w400,
  height: 1.35,
  letterSpacing: -0.2,
  textBaseline: TextBaseline.alphabetic,
);

const _actionStyle = TextStyle(
  fontFamily: 'CupertinoSystemText',
  inherit: false,
  fontSize: 16.8,
  fontWeight: FontWeight.w400,
  textBaseline: TextBaseline.alphabetic,
);

class AppDialog extends StatelessWidget {
  const AppDialog({super.key, this.title, this.content, this.actions = const []});

  final Widget? title;
  final Widget? content;

  /// 一般是 [AppDialogAction]。两个时并排，一个或三个以上时竖排
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    final background = CupertinoDynamicColor.resolve(_dialogColor, context);
    final divider = CupertinoDynamicColor.resolve(CupertinoColors.separator, context);
    final label = CupertinoDynamicColor.resolve(CupertinoColors.label, context);
    final hasText = title != null || content != null;
    return CupertinoUserInterfaceLevel(
      data: CupertinoUserInterfaceLevelData.elevated,
      // 和 iOS 一样：系统字号调小时对话框里的字不跟着缩
      child: MediaQuery.withClampedTextScaling(
        minScaleFactor: 1,
        child: AnimatedPadding(
          padding: MediaQuery.viewInsetsOf(context) + const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
          duration: const Duration(milliseconds: 100),
          curve: Curves.decelerate,
          child: MediaQuery.removeViewInsets(
            removeLeft: true,
            removeTop: true,
            removeRight: true,
            removeBottom: true,
            context: context,
            child: Center(
              child: SizedBox(
                width: appDialogWidth,
                child: CupertinoPopupSurface(
                  isSurfacePainted: false,
                  child: Semantics(
                    role: SemanticsRole.alertDialog,
                    namesRoute: true,
                    scopesRoute: true,
                    explicitChildNodes: true,
                    label: CupertinoLocalizations.of(context).alertDialogLabel,
                    child: ColoredBox(
                      color: background,
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (hasText)
                            Flexible(
                              child: CupertinoScrollbar(
                                child: SingleChildScrollView(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.stretch,
                                    children: [
                                      if (title case final title?)
                                        Padding(
                                          padding: EdgeInsets.fromLTRB(
                                            _edgePadding,
                                            _edgePadding,
                                            _edgePadding,
                                            content == null ? _edgePadding : 1,
                                          ),
                                          child: DefaultTextStyle(
                                            style: _titleStyle.copyWith(color: label),
                                            textAlign: TextAlign.center,
                                            child: title,
                                          ),
                                        ),
                                      if (content case final content?)
                                        Padding(
                                          padding: EdgeInsets.fromLTRB(
                                            _edgePadding,
                                            title == null ? _edgePadding : 1,
                                            _edgePadding,
                                            _edgePadding,
                                          ),
                                          child: DefaultTextStyle(
                                            style: _contentStyle.copyWith(color: label),
                                            textAlign: TextAlign.center,
                                            child: content,
                                          ),
                                        ),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                          if (actions.isNotEmpty) ...[
                            if (hasText) Container(height: _dividerThickness, color: divider),
                            _ActionsLayout(dividerColor: divider, children: actions),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// 对话框里的一个按钮（照 CupertinoDialogAction）：默认的加粗，删除之类的是红的，没有 [onPressed] 时是灰的点不了
class AppDialogAction extends StatefulWidget {
  const AppDialogAction({
    super.key,
    this.onPressed,
    this.isDefaultAction = false,
    this.isDestructiveAction = false,
    required this.child,
  });

  final VoidCallback? onPressed;
  final bool isDefaultAction;
  final bool isDestructiveAction;
  final Widget child;

  @override
  State<AppDialogAction> createState() => _AppDialogActionState();
}

class _AppDialogActionState extends State<AppDialogAction> {
  bool _pressed = false;

  bool get _enabled => widget.onPressed != null;

  void _press(bool pressed) {
    if (_pressed != pressed && mounted) setState(() => _pressed = pressed);
  }

  @override
  Widget build(BuildContext context) {
    var style = _actionStyle.copyWith(
      color: CupertinoDynamicColor.resolve(
        widget.isDestructiveAction ? CupertinoColors.systemRed : CupertinoTheme.of(context).primaryColor,
        context,
      ),
      fontWeight: widget.isDefaultAction ? FontWeight.w600 : FontWeight.w400,
    );
    if (!_enabled) style = style.copyWith(color: style.color!.withValues(alpha: 0.5));
    return Semantics(
      button: true,
      enabled: _enabled,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapDown: _enabled ? (_) => _press(true) : null,
        onTapUp: _enabled ? (_) => _press(false) : null,
        onTapCancel: _enabled ? () => _press(false) : null,
        onTap: widget.onPressed,
        child: ColoredBox(
          color: _pressed ? CupertinoDynamicColor.resolve(_pressedColor, context) : const Color(0x00000000),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 45),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
              child: Center(
                // 不缩小、不截断：放不下就折行（并排放不下时按钮区已经改成上下排）
                child: DefaultTextStyle(style: style, textAlign: TextAlign.center, child: widget.child),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// 按钮区：正好两个按钮、而且按现在的字号各自的一整行字都放得进半行时并排，否则上下排（和 CupertinoAlertDialog 的
/// 规则一样）。按钮之间画细分隔线
class _ActionsLayout extends MultiChildRenderObjectWidget {
  const _ActionsLayout({required this.dividerColor, required super.children});

  final Color dividerColor;

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderActionsLayout(dividerColor);

  @override
  void updateRenderObject(BuildContext context, _RenderActionsLayout renderObject) {
    renderObject.dividerColor = dividerColor;
  }
}

class _ActionParentData extends ContainerBoxParentData<RenderBox> {}

class _RenderActionsLayout extends RenderBox
    with
        ContainerRenderObjectMixin<RenderBox, _ActionParentData>,
        RenderBoxContainerDefaultsMixin<RenderBox, _ActionParentData> {
  _RenderActionsLayout(this._dividerColor);

  Color _dividerColor;
  set dividerColor(Color value) {
    if (value == _dividerColor) return;
    _dividerColor = value;
    markNeedsPaint();
  }

  /// 上一次排的是不是并排（画分隔线用）
  bool _sideBySide = false;

  @override
  void setupParentData(RenderBox child) {
    if (child.parentData is! _ActionParentData) child.parentData = _ActionParentData();
  }

  List<RenderBox> get _children {
    final out = <RenderBox>[];
    for (var child = firstChild; child != null; child = childAfter(child)) {
      out.add(child);
    }
    return out;
  }

  static double _slot(double width) => (width - _dividerThickness) / 2;

  /// 并排：正好两个按钮，各自不折行时的宽度都不超过半行。用的是现在的字号，字号调大之后放不下就上下排
  bool _fitsSideBySide(double width) =>
      childCount == 2 && _children.every((child) => child.getMaxIntrinsicWidth(double.infinity) <= _slot(width));

  double _height(double width, double Function(RenderBox child, double width) measure) {
    final children = _children;
    if (children.isEmpty) return 0;
    if (_fitsSideBySide(width)) return children.map((child) => measure(child, _slot(width))).reduce(math.max);
    return children.fold(0.0, (sum, child) => sum + measure(child, width)) + _dividerThickness * (children.length - 1);
  }

  @override
  double computeMinIntrinsicWidth(double height) =>
      _children.fold(0.0, (width, child) => math.max(width, child.getMinIntrinsicWidth(height)));

  @override
  double computeMaxIntrinsicWidth(double height) {
    final widest = _children.fold(0.0, (width, child) => math.max(width, child.getMaxIntrinsicWidth(height)));
    return childCount == 2 ? widest * 2 + _dividerThickness : widest;
  }

  @override
  double computeMinIntrinsicHeight(double width) => _height(width, (child, w) => child.getMinIntrinsicHeight(w));

  @override
  double computeMaxIntrinsicHeight(double width) => _height(width, (child, w) => child.getMaxIntrinsicHeight(w));

  @override
  Size computeDryLayout(covariant BoxConstraints constraints) =>
      constraints.constrain(Size(constraints.maxWidth, computeMaxIntrinsicHeight(constraints.maxWidth)));

  @override
  void performLayout() {
    final width = constraints.maxWidth;
    final children = _children;
    _sideBySide = _fitsSideBySide(width);
    if (_sideBySide) {
      final slot = _slot(width);
      // 两个一样高：按高的那个
      final height = children.map((child) => child.getMaxIntrinsicHeight(slot)).reduce(math.max);
      var x = 0.0;
      for (final child in children) {
        child.layout(BoxConstraints.tight(Size(slot, height)));
        (child.parentData! as _ActionParentData).offset = Offset(x, 0);
        x += slot + _dividerThickness;
      }
      size = constraints.constrain(Size(width, height));
      return;
    }
    var y = 0.0;
    for (final (index, child) in children.indexed) {
      if (index > 0) y += _dividerThickness;
      child.layout(BoxConstraints.tightFor(width: width), parentUsesSize: true);
      (child.parentData! as _ActionParentData).offset = Offset(0, y);
      y += child.size.height;
    }
    size = constraints.constrain(Size(width, y));
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    defaultPaint(context, offset);
    final paint = Paint()..color = _dividerColor;
    for (final child in _children.skip(1)) {
      final at = offset + (child.parentData! as _ActionParentData).offset;
      context.canvas.drawRect(
        _sideBySide
            ? Rect.fromLTWH(at.dx - _dividerThickness, at.dy, _dividerThickness, size.height)
            : Rect.fromLTWH(at.dx, at.dy - _dividerThickness, size.width, _dividerThickness),
        paint,
      );
    }
  }

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) =>
      defaultHitTestChildren(result, position: position);
}
