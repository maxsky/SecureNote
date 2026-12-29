// Cupertino 里没有、App 要用的几个小组件，自己写，放在一处（docs/15-mobile-client.md 第 2.1 节）。
// 对应移动 Web 用到的 Vant 组件：showToast、van-notice-bar、van-stepper、van-tag、van-swipe-cell、编辑页的底部工具栏。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_slidable/flutter_slidable.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// 提示条：屏幕下方一条深色圆角的文字，两秒后消失。同一时间只有一条，新的替换旧的；读屏会念出来（liveRegion）
class Toast {
  static OverlayEntry? _entry;
  static Timer? _timer;

  /// 根导航器（路由里设置）。发起操作的那一行已经不在了（比如左滑删掉的笔记从列表里消失了）时，提示条放在它上面
  static GlobalKey<NavigatorState>? rootNavigator;

  static void show(BuildContext context, String message, {Duration duration = const Duration(seconds: 2)}) =>
      _insert(Overlay.of(context, rootOverlay: true), message, duration, false);

  /// 异步操作做完之后的提示：放在根导航器上，不依赖发起操作的那一行还在不在。
  /// [aboveClipboard]：刚复制过、系统会在左下角弹剪贴板的预览（Android 13 起）时为 true，提示条抬到预览上面
  static void post(String message, {Duration duration = const Duration(seconds: 2), bool aboveClipboard = false}) {
    final overlay = rootNavigator?.currentState?.overlay;
    if (overlay != null) _insert(overlay, message, duration, aboveClipboard);
  }

  static void _insert(OverlayState overlay, String message, Duration duration, bool aboveClipboard) {
    _timer?.cancel();
    _entry?.remove();
    final entry = OverlayEntry(builder: (_) => _ToastView(message, aboveClipboard: aboveClipboard));
    overlay.insert(entry);
    _entry = entry;
    _timer = Timer(duration, () {
      entry.remove();
      if (identical(_entry, entry)) _entry = null;
    });
  }
}

class _ToastView extends StatelessWidget {
  const _ToastView(this.message, {required this.aboveClipboard});

  final String message;
  final bool aboveClipboard;

  @override
  Widget build(BuildContext context) {
    final media = MediaQuery.of(context);
    // 键盘弹出时浮在键盘上面；没有键盘时浮在主界面悬浮的标签栏上面（手势条上方 8 加标签栏 64，再空 16；
    // features/shell/main_shell.dart），盖住标签栏的页面上也一样高。
    // 系统的剪贴板预览在手势条上方约 100 高，复制后的提示条再抬高 52，和预览之间留出空隙
    final bottom = media.viewInsets.bottom > 0
        ? media.viewInsets.bottom + 32
        : media.viewPadding.bottom + (aboveClipboard ? 140 : 88);
    return Positioned(
      left: 24,
      right: 24,
      bottom: bottom,
      child: IgnorePointer(
        child: Center(
          child: TweenAnimationBuilder<double>(
            tween: Tween(begin: 0, end: 1),
            duration: const Duration(milliseconds: 150),
            builder: (context, t, child) => Opacity(opacity: t, child: child),
            child: Semantics(
              liveRegion: true,
              child: Container(
                constraints: const BoxConstraints(maxWidth: 420),
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                decoration: BoxDecoration(color: const Color(0xE6202124), borderRadius: BorderRadius.circular(12)),
                child: Text(
                  message,
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: CupertinoColors.white, fontSize: 15, height: 1.35),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// 通知栏：页面顶部或卡片里的一条提示（对应 van-notice-bar，不滚动、可换行）
class NoticeBar extends StatelessWidget {
  const NoticeBar(
    this.text, {
    super.key,
    this.icon = LucideIcons.info,
    this.color = CupertinoColors.systemOrange,
    this.action,
  });

  final String text;
  final IconData icon;
  final Color color;

  /// 放在右边的按钮（「全部加载」「丢弃」这类）
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final c = CupertinoDynamicColor.resolve(color, context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      color: c.withValues(alpha: 0.12),
      // 背景铺满整行，内容让开左右的安全区（横屏时的摄像头开孔）
      child: SafeArea(
        top: false,
        bottom: false,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Icon(icon, size: 16, color: c),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Text(text, style: TextStyle(fontSize: 14, color: c, height: 1.4)),
            ),
            if (action case final action?) ...[const SizedBox(width: 8), action],
          ],
        ),
      ),
    );
  }
}

/// 数量：减、数字、加（对应 van-stepper）
class NumberStepper extends StatelessWidget {
  const NumberStepper({super.key, required this.value, this.min = 0, this.max = 99, required this.onChanged});

  final int value;
  final int min;
  final int max;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      CupertinoButton(
        padding: EdgeInsets.zero,
        minimumSize: const Size(36, 36),
        onPressed: value > min ? () => onChanged(value - 1) : null,
        child: const Icon(LucideIcons.minus, size: 18),
      ),
      SizedBox(
        width: 36,
        child: Text(
          '$value',
          textAlign: TextAlign.center,
          style: const TextStyle(fontFeatures: [FontFeature.tabularFigures()]),
        ),
      ),
      CupertinoButton(
        padding: EdgeInsets.zero,
        minimumSize: const Size(36, 36),
        onPressed: value < max ? () => onChanged(value + 1) : null,
        child: const Icon(LucideIcons.plus, size: 18),
      ),
    ],
  );
}

/// 标签（对应 van-tag）
class Tag extends StatelessWidget {
  const Tag(this.text, {super.key, this.color = CupertinoColors.systemBlue});

  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final c = CupertinoDynamicColor.resolve(color, context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(color: c.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(4)),
      child: Text(text, style: TextStyle(fontSize: 12, color: c)),
    );
  }
}

/// 底部工具栏：贴着屏幕底部，键盘弹出时贴在键盘上面；底下留出手势条的高度（键盘弹出时为 0）
class BottomToolbar extends StatelessWidget {
  const BottomToolbar({super.key, required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: BoxDecoration(
      color: CupertinoTheme.of(context).barBackgroundColor,
      border: Border(top: BorderSide(color: CupertinoColors.separator.resolveFrom(context), width: 0)),
    ),
    child: SafeArea(
      top: false,
      child: SizedBox(
        height: 44,
        child: Row(mainAxisAlignment: MainAxisAlignment.spaceAround, children: children),
      ),
    ),
  );
}

/// 左滑操作的一个按钮
class SwipeAction {
  const SwipeAction(this.label, this.icon, this.color, this.onTap);

  final String label;
  final IconData icon;
  final Color color;
  final VoidCallback onTap;
}

/// 左滑操作：用 flutter_slidable 的 Slidable 管手势和动画，按钮自己画（不用它基于 Material 的 SlidableAction）
class SwipeRow extends StatelessWidget {
  const SwipeRow({
    super.key,
    required this.groupTag,
    required this.actions,
    required this.child,
    this.actionExtent = 0.2,
  });

  final Object groupTag;
  final List<SwipeAction> actions;
  final Widget child;

  /// 每个按钮占这一行宽度的几成
  final double actionExtent;

  @override
  Widget build(BuildContext context) => Slidable(
    groupTag: groupTag,
    endActionPane: ActionPane(
      motion: const BehindMotion(),
      extentRatio: actionExtent * actions.length,
      children: [
        for (final a in actions)
          Expanded(
            child: Builder(
              builder: (context) => Semantics(
                button: true,
                label: a.label,
                child: GestureDetector(
                  onTap: () {
                    Slidable.of(context)?.close();
                    a.onTap();
                  },
                  child: ColoredBox(
                    color: CupertinoDynamicColor.resolve(a.color, context),
                    child: LayoutBuilder(
                      builder: (context, box) {
                        // 只有一行字的矮行：图标和字小一号，上下才留得出空
                        final compact = box.maxHeight < 56;
                        // 放不下时整个缩小，不换行，也不顶到上下边
                        return Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
                          child: Center(
                            child: FittedBox(
                              fit: BoxFit.scaleDown,
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(a.icon, color: CupertinoColors.white, size: compact ? 18 : 20),
                                  SizedBox(height: compact ? 2 : 4),
                                  Text(
                                    a.label,
                                    style: TextStyle(color: CupertinoColors.white, fontSize: compact ? 11 : 13),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                ),
              ),
            ),
          ),
      ],
    ),
    child: child,
  );
}

/// 页面上唯一的主按钮（2026-12-03 定的）：居中，中等高度，至少 200 宽、随文字变宽，不横向拉满。
/// [busyLabel] 不为 null 时在忙：按钮点不了，显示转圈和这句话
class PrimaryButton extends StatelessWidget {
  const PrimaryButton({
    super.key,
    required this.label,
    this.onPressed,
    this.busyLabel,
    this.padding = const EdgeInsets.fromLTRB(16, 12, 16, 0),
  });

  final String label;
  final VoidCallback? onPressed;
  final String? busyLabel;

  /// 按钮外面留的空
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final busy = busyLabel;
    return Padding(
      padding: padding,
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(minWidth: 200),
          child: CupertinoButton.filled(
            sizeStyle: CupertinoButtonSize.medium,
            padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 10),
            onPressed: busy == null ? onPressed : null,
            child: busy == null
                // 不能点时字用淡色：深色模式下系统给的是亮白字配深灰底，看着像能点的次要按钮
                ? Text(
                    label,
                    style: onPressed == null
                        ? TextStyle(color: CupertinoColors.tertiaryLabel.resolveFrom(context))
                        : null,
                  )
                : Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const CupertinoActivityIndicator(color: CupertinoColors.white),
                      const SizedBox(width: 8),
                      Flexible(child: Text(busy)),
                    ],
                  ),
          ),
        ),
      ),
    );
  }
}
