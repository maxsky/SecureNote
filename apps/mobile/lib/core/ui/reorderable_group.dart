// 能拖动排序的圆角分组（验证码器的「调整顺序」、分组管理，M13 阶段 7）：样子和 SliverInsetGroup 一样，
// 每行右边的把手按住拖动。用 widgets 层的 SliverReorderableList，放在页面的 CustomScrollView 里，拖到边上时整页跟着滚。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import 'grouped_list.dart';

class SliverReorderableGroup extends StatelessWidget {
  const SliverReorderableGroup({
    super.key,
    this.header,
    this.footer,
    required this.itemCount,
    required this.itemKey,
    required this.itemBuilder,
    required this.onReorder,
    this.dividerIndent = 16,
  });

  final Widget? header;
  final String? footer;
  final int itemCount;

  /// 每行的 key（拖动时靠它认行）
  final Key Function(int index) itemKey;

  /// 一行的内容，不含把手
  final IndexedWidgetBuilder itemBuilder;

  /// 第 [from] 行挪到了第 [to] 行（已经换算成挪走之后的位置）
  final void Function(int from, int to) onReorder;
  final double dividerIndent;

  @override
  Widget build(BuildContext context) {
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    return SliverMainAxisGroup(
      slivers: [
        SliverToBoxAdapter(child: header ?? const SizedBox(height: 16)),
        SliverPadding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          sliver: SliverReorderableList(
            itemCount: itemCount,
            // onReorderItem 给的已经是挪走之后的位置
            onReorderItem: onReorder,
            proxyDecorator: (child, index, animation) => _Lifted(animation: animation, child: child),
            itemBuilder: (context, index) => GroupItem(
              key: itemKey(index),
              first: index == 0,
              last: index == itemCount - 1,
              dividerIndent: dividerIndent,
              child: Row(
                children: [
                  Expanded(child: itemBuilder(context, index)),
                  ReorderableDragStartListener(index: index, child: const DragHandle()),
                ],
              ),
            ),
          ),
        ),
        if (footer case final text?)
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(36, 6, 20, 0),
              child: Text(text, style: TextStyle(fontSize: 13, color: secondary)),
            ),
          ),
      ],
    );
  }
}

/// 拖动的把手：按住就能拖
class DragHandle extends StatelessWidget {
  const DragHandle({super.key});

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(8, 14, 16, 14),
    child: Icon(LucideIcons.gripVertical, size: 20, color: CupertinoColors.tertiaryLabel.resolveFrom(context)),
  );
}

/// 拖起来的那一行：圆角、带阴影，看得出是拿在手里
class _Lifted extends StatelessWidget {
  const _Lifted({required this.animation, required this.child});

  final Animation<double> animation;
  final Widget child;

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: animation,
    builder: (context, child) => DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(10),
        boxShadow: [
          BoxShadow(
            color: const Color(0x33000000).withValues(alpha: 0.2 * animation.value),
            blurRadius: 12,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      child: ClipRRect(borderRadius: BorderRadius.circular(10), child: child),
    ),
    child: child,
  );
}
