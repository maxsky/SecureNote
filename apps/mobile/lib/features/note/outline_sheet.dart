// 目录（D49）：从底部弹出，列出标题，点一项收起并返回它的 id，由调用的地方跳过去。编辑、阅读、全屏阅读共用。
// 各项按级别缩进；正在看的那一项是主色、左边一道竖线，打开时滚到它。返回先收起它，不离开这一页。和手机网页一样。
import 'dart:math' as math;

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../domain/editor/outline.dart';
import '../../l10n/app_localizations.dart';

const _rowHeight = 46.0;

/// 返回点了的那个标题的 id，没点是 null
Future<String?> showOutlineSheet(BuildContext context, {required List<OutlineItem> items, required String? activeId}) =>
    showCupertinoModalPopup<String>(
      context: context,
      builder: (context) => _OutlineSheet(rows: outlineRows(items), activeId: activeId),
    );

class _OutlineSheet extends StatefulWidget {
  const _OutlineSheet({required this.rows, required this.activeId});

  final List<OutlineRow> rows;
  final String? activeId;

  @override
  State<_OutlineSheet> createState() => _OutlineSheetState();
}

class _OutlineSheetState extends State<_OutlineSheet> {
  final _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    // 打开时把正在看的那一项滚到中间。行高固定，直接算
    final active = widget.rows.indexWhere((row) => row.id == widget.activeId);
    if (active < 0) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_scroll.hasClients) return;
      final position = _scroll.position;
      final wanted = active * _extent(context) - (position.viewportDimension - _extent(context)) / 2;
      _scroll.jumpTo(wanted.clamp(0, position.maxScrollExtent));
    });
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  /// 系统字号调大时行跟着变高
  static double _extent(BuildContext context) => math.max(_rowHeight, MediaQuery.textScalerOf(context).scale(16) + 26);

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final label = CupertinoColors.label.resolveFrom(context);
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final tertiary = CupertinoColors.tertiaryLabel.resolveFrom(context);
    final bottom = MediaQuery.paddingOf(context).bottom;
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.7, maxWidth: 640),
      child: CupertinoPopupSurface(
        child: Column(
          key: const Key('outline-sheet'),
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 6, 4, 2),
              child: Row(
                children: [
                  Expanded(
                    child: Text(l10n.outlineTitle, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                  ),
                  CupertinoButton(
                    key: const Key('outline-close'),
                    padding: EdgeInsets.zero,
                    minimumSize: const Size(44, 44),
                    onPressed: () => Navigator.pop(context),
                    child: Icon(LucideIcons.x, size: 20, color: secondary, semanticLabel: l10n.shareClose),
                  ),
                ],
              ),
            ),
            if (widget.rows.isEmpty)
              Padding(
                padding: EdgeInsets.fromLTRB(16, 8, 16, bottom + 28),
                child: Text(
                  l10n.outlineEmpty,
                  key: const Key('outline-empty'),
                  style: TextStyle(fontSize: 16, color: secondary),
                ),
              )
            else
              Flexible(
                child: ListView.builder(
                  controller: _scroll,
                  shrinkWrap: true,
                  padding: EdgeInsets.only(bottom: bottom + 8),
                  itemExtent: _extent(context),
                  itemCount: widget.rows.length,
                  itemBuilder: (context, index) {
                    final row = widget.rows[index];
                    final active = row.id == widget.activeId;
                    // 合成一个：按钮自己带一层语义，不合并的话读屏读不到「已选中」
                    return MergeSemantics(
                      child: Semantics(
                        selected: active,
                        child: CupertinoButton(
                          key: Key('outline-${row.id}'),
                          padding: EdgeInsets.zero,
                          borderRadius: BorderRadius.zero,
                          onPressed: () => Navigator.pop(context, row.id),
                          child: Container(
                            alignment: AlignmentDirectional.centerStart,
                            padding: EdgeInsetsDirectional.only(start: 13.0 + row.depth * 14, end: 16),
                            decoration: BoxDecoration(
                              border: BorderDirectional(
                                start: BorderSide(color: active ? primary : const Color(0x00000000), width: 3),
                              ),
                            ),
                            child: Text(
                              row.text.isEmpty ? l10n.outlineUntitled : row.text,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 16,
                                color: active ? primary : (row.text.isEmpty ? tertiary : label),
                                fontWeight: active ? FontWeight.w500 : FontWeight.w400,
                              ),
                            ),
                          ),
                        ),
                      ),
                    );
                  },
                ),
              ),
          ],
        ),
      ),
    );
  }
}
