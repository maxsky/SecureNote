// 圆角分组列表（D35：和移动 Web 最接近的样子），行是懒加载的：一个列表里的笔记可能有几千篇，
// CupertinoListSection 会一次建好所有的行，这里换成 SliverList。样子照 CupertinoListSection.insetGrouped。
import 'package:cupertino_ui/cupertino_ui.dart';

const _radius = Radius.circular(10);

/// 一组：可选的标题，下面是圆角的一块。页面左右的安全区由外面的 SliverSafeArea 管
class SliverInsetGroup extends StatelessWidget {
  const SliverInsetGroup({
    super.key,
    this.header,
    this.footer,
    required this.itemCount,
    required this.itemBuilder,
    this.dividerIndent = 16,
  });

  final String? header;
  final String? footer;
  final int itemCount;
  final IndexedWidgetBuilder itemBuilder;

  /// 分隔线从哪里开始（行首有图标时缩进到文字下面）
  final double dividerIndent;

  @override
  Widget build(BuildContext context) {
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    return SliverMainAxisGroup(
      slivers: [
        if (header case final text?)
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(36, 16, 20, 6),
              child: Semantics(
                header: true,
                child: Text(text, style: TextStyle(fontSize: 13, color: secondary)),
              ),
            ),
          )
        else
          const SliverToBoxAdapter(child: SizedBox(height: 16)),
        SliverPadding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          sliver: SliverList.builder(
            itemCount: itemCount,
            itemBuilder: (context, index) => GroupItem(
              first: index == 0,
              last: index == itemCount - 1,
              dividerIndent: dividerIndent,
              child: itemBuilder(context, index),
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

/// 组里的一行：第一行上面、最后一行下面是圆角，行之间有分隔线
class GroupItem extends StatelessWidget {
  const GroupItem({super.key, required this.first, required this.last, this.dividerIndent = 16, required this.child});

  final bool first;
  final bool last;
  final double dividerIndent;
  final Widget child;

  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.vertical(top: first ? _radius : Radius.zero, bottom: last ? _radius : Radius.zero),
    child: ColoredBox(
      color: CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          child,
          if (!last)
            Padding(
              padding: EdgeInsetsDirectional.only(start: dividerIndent),
              child: Container(height: 0.5, color: CupertinoColors.separator.resolveFrom(context)),
            ),
        ],
      ),
    ),
  );
}

/// 能点的一行：按下时变暗一点（CupertinoListTile 的样子），可以长按
class PressableRow extends StatefulWidget {
  const PressableRow({super.key, required this.child, this.onTap, this.onLongPress});

  final Widget child;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;

  @override
  State<PressableRow> createState() => _PressableRowState();
}

class _PressableRowState extends State<PressableRow> {
  bool _pressed = false;

  void _set(bool value) {
    if (_pressed != value) setState(() => _pressed = value);
  }

  @override
  Widget build(BuildContext context) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    onTapDown: (_) => _set(true),
    onTapUp: (_) => _set(false),
    onTapCancel: () => _set(false),
    onTap: widget.onTap,
    onLongPress: widget.onLongPress,
    child: ColoredBox(
      color: _pressed ? CupertinoColors.systemFill.resolveFrom(context) : const Color(0x00000000),
      child: widget.child,
    ),
  );
}

/// 列表空着时页面中间的图标和一句话
class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.text, this.textKey = const Key('empty-state')});

  final IconData icon;
  final String text;
  final Key textKey;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.all(32),
    child: MergeSemantics(
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(icon, size: 56, color: CupertinoColors.tertiaryLabel.resolveFrom(context)),
          const SizedBox(height: 12),
          Text(
            text,
            key: textKey,
            textAlign: TextAlign.center,
            style: TextStyle(color: CupertinoColors.secondaryLabel.resolveFrom(context)),
          ),
        ],
      ),
    ),
  );
}

/// 分组的标题、说明：灰色小字，和 [SliverInsetGroup] 的一样（CupertinoListSection 默认的标题是加粗的大字）
class SectionText extends StatelessWidget {
  const SectionText.header(this.text, {super.key}) : header = true;
  const SectionText.footer(this.text, {super.key}) : header = false;

  final String text;
  final bool header;

  @override
  Widget build(BuildContext context) => Semantics(
    header: header,
    child: Text(
      text,
      style: TextStyle(
        fontSize: 13,
        fontWeight: FontWeight.normal,
        height: 1.35,
        color: CupertinoColors.secondaryLabel.resolveFrom(context),
      ),
    ),
  );
}

/// 带开关的一行（设置页）：点整行和点开关一样会切换（2026-12-08 发布版走查时发现，原来点文字没有反应）。
/// [onChanged] 为 null 时整行都不响应，开关显示成禁用的样子。读屏时整行合成一个节点，读出标题和开关状态。
/// [switchKey] 给开关本身（测试点的是它），[key] 给整行
class SwitchTile extends StatelessWidget {
  const SwitchTile({
    super.key,
    this.switchKey,
    required this.leading,
    required this.title,
    required this.value,
    required this.onChanged,
    this.backgroundColor,
  });

  final Key? switchKey;
  final Widget leading;
  final Widget title;
  final bool value;
  final ValueChanged<bool>? onChanged;
  final Color? backgroundColor;

  @override
  Widget build(BuildContext context) {
    final onChanged = this.onChanged;
    return MergeSemantics(
      child: CupertinoListTile(
        backgroundColor: backgroundColor,
        leading: leading,
        title: title,
        onTap: onChanged == null ? null : () => onChanged(!value),
        trailing: CupertinoSwitch(key: switchKey, value: value, onChanged: onChanged),
      ),
    );
  }
}
