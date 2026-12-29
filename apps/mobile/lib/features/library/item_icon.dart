// 列表里一条东西的图标：文件夹黄色，富文本蓝色，Markdown 青色带 M，「最新」蓝色的钟。
// 和 Web 同一套（packages/shared/brand/items，assets/items/ 是它的副本，test/item_icon_test.dart 核对两边一样）。
import 'package:flutter/widgets.dart';
import 'package:flutter_svg/flutter_svg.dart';

enum ItemKind {
  folder,
  rich,
  markdown,
  recent;

  static ItemKind ofNote(String format) => format == 'markdown' ? markdown : rich;
}

class ItemIcon extends StatelessWidget {
  const ItemIcon(this.kind, {super.key, this.size = 20});

  final ItemKind kind;
  final double size;

  // 只是装饰：文件夹还是笔记，读屏从别处听得出来
  @override
  Widget build(BuildContext context) =>
      SvgPicture.asset('assets/items/${kind.name}.svg', width: size, height: size, excludeFromSemantics: true);
}
