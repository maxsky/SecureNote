// 设置的二级页面共用的样子（D54）：大标题导航栏（左边返回设置）、下面一组组的设置，最后留一点空。
// 各页的内容是原来设置页上的那几组，说明文字和行为照旧。
import 'package:cupertino_ui/cupertino_ui.dart';

import '../../../core/ui/grouped_list.dart';

class SettingsSubpage extends StatelessWidget {
  const SettingsSubpage({super.key, required this.title, required this.children});

  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => CupertinoPageScaffold(
    backgroundColor: CupertinoColors.systemGroupedBackground,
    child: CustomScrollView(
      slivers: [
        CupertinoSliverNavigationBar(largeTitle: Text(title)),
        SliverSafeArea(top: false, sliver: SliverList.list(children: [...children, const SizedBox(height: 24)])),
      ],
    ),
  );
}

/// 一页最后单独的一段说明（不属于哪一组），和分组下面的说明一样的字和边距
class SettingsNote extends StatelessWidget {
  const SettingsNote(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) =>
      Padding(padding: const EdgeInsetsDirectional.fromSTEB(20, 0, 20, 10), child: SectionText.footer(text));
}
