// 搜索（docs/15-mobile-client.md 第 4.3 节）：在本地库里搜标题和正文，最近编辑的在前。
// 和 Web 一样按回车才搜（2026-12-01 定的）；清空搜索框时回到提示，留在搜索页。
// 从首页、「最新」、文件夹的导航栏进来，光标直接在搜索框里；不管从哪一层进来都搜全部文件夹。
// 私密笔记本的搜索（[space] 是 vault）从它的首页、文件夹进来，只搜私密的：在内存里搜标题和正文，正文逐篇解开、比完就丢，
// 关键词只在这一页里（离开、上锁就没了）。输入框关掉输入法的个性化学习。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/grouped_list.dart';
import '../../domain/library/library_providers.dart';
import '../../domain/library/space.dart';
import '../../l10n/app_localizations.dart';
import '../library/library_widgets.dart';

/// 关键词的长度上限，和服务端的搜索一致
const maxKeywordChars = 100;

class SearchPage extends ConsumerStatefulWidget {
  const SearchPage({super.key, this.space = Space.normal});

  final Space space;

  @override
  ConsumerState<SearchPage> createState() => _SearchPageState();
}

class _SearchPageState extends ConsumerState<SearchPage> {
  final _controller = TextEditingController();
  String _keyword = '';

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  /// 按了回车：搜这个关键词（空的就回到提示）
  void _submit(String value) {
    final keyword = value.trim().runes.take(maxKeywordChars).map(String.fromCharCode).join();
    if (keyword != _keyword) setState(() => _keyword = keyword);
  }

  /// 输入时不搜；搜索框清空了（包括点了右边的清除）才回到提示
  void _changed(String value) {
    if (value.trim().isEmpty && _keyword.isNotEmpty) setState(() => _keyword = '');
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final space = widget.space;
    final vault = space == Space.vault;
    final results = _keyword.isEmpty ? null : ref.watch(searchResultsProvider(space, _keyword)).value;
    final listKey = '${space.name}:search:$_keyword';
    final limit = ref.watch(listLimitProvider(listKey));
    final items = results?.items ?? const [];
    return CupertinoPageScaffold(
      backgroundColor: CupertinoColors.systemGroupedBackground,
      child: CustomScrollView(
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        slivers: [
          CupertinoSliverNavigationBar(largeTitle: Text(vault ? l10n.vaultSearchTitle : l10n.searchTitle)),
          SliverSafeArea(
            top: false,
            sliver: SliverMainAxisGroup(
              slivers: [
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 4, 16, 0),
                    child: CupertinoSearchTextField(
                      key: const Key('search-field'),
                      controller: _controller,
                      autofocus: true,
                      placeholder: vault ? l10n.vaultSearchPlaceholder : l10n.searchPlaceholder,
                      enableIMEPersonalizedLearning: !vault,
                      onChanged: _changed,
                      onSubmitted: _submit,
                    ),
                  ),
                ),
                if (_keyword.isEmpty)
                  SliverFillRemaining(
                    hasScrollBody: false,
                    child: EmptyState(
                      icon: LucideIcons.search,
                      text: l10n.searchHint,
                      textKey: const Key('search-hint'),
                    ),
                  )
                else if (results != null && items.isEmpty)
                  SliverFillRemaining(
                    hasScrollBody: false,
                    child: EmptyState(
                      icon: LucideIcons.searchX,
                      text: l10n.searchEmpty,
                      textKey: const Key('search-empty'),
                    ),
                  )
                else
                  SliverInsetGroup(
                    itemCount: items.length,
                    itemBuilder: (context, index) {
                      if (index == items.length - 1 && results!.hasMore && items.length >= limit) {
                        WidgetsBinding.instance.addPostFrameCallback(
                          (_) => ref.read(listLimitProvider(listKey).notifier).more(),
                        );
                      }
                      return NoteTile(note: items[index]);
                    },
                  ),
                const SliverToBoxAdapter(child: SizedBox(height: 24)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
