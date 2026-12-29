// 目录（D49）：编辑器报上来的标题，和怎么摆。显示的规则和网页一样（apps/web/app/utils/helper/outline.ts）。
import 'dart:math' as math;

/// 一个标题。id 只在拿到它的那一版目录里有效
typedef OutlineItem = ({String id, int level, String text});

/// 摆出来的一行。depth：缩进几级，这篇里最高的那一级是 0
typedef OutlineRow = ({String id, int depth, String text});

/// 编辑器的 `outline` 消息里的 items
List<OutlineItem> outlineItemsOf(Object? items) => [
  for (final item in items is List ? items : const [])
    if (item case {'id': final String id, 'level': final int level, 'text': final String text})
      (id: id, level: level, text: text),
];

/// 从这篇里最高的一级算起缩进：只有二、三级标题的笔记不空出一级。空标题的 text 是空串，由界面显示占位
List<OutlineRow> outlineRows(List<OutlineItem> items) {
  if (items.isEmpty) return const [];
  final top = items.map((item) => item.level).reduce(math.min);
  return [for (final item in items) (id: item.id, depth: item.level - top, text: item.text.trim())];
}
