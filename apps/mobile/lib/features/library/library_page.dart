// 列表这一屏（docs/15-mobile-client.md 第 4 节），和移动 Web 的 NoteListView 一样逐级进入，一屏一层：
// - 首页：「最新」的入口，最外层的文件夹、「新建文件夹」，下面是没放进文件夹的笔记；导航栏左边是进私密笔记本的盾牌；
//   顶上是要重新登录、同步的问题和通知；
// - 最新（[recent]）：所有文件夹里的笔记，最近编辑的在前，不看置顶。私密笔记本里没有（D60）；
// - 某个文件夹：它的子文件夹，下面是它里面的笔记。
// 导航栏右边是搜索、新建笔记、更多。搜索在哪一层点都搜这个空间的全部文件夹：普通区只搜普通区，私密笔记本只搜私密的。
// 文件夹始终排在笔记前面；文件夹里置顶的笔记在前，排序方式跟服务器上的偏好。下拉马上同步。
// 私密笔记本（M11）解锁后也是这一页（[space] 是 vault）：顶上是私密笔记本的那一条（上锁、解不开的条目），
// 菜单里没有切换实例、「文件夹」里没有「私密笔记本」。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/instances/instances_controller.dart';
import '../../domain/library/library_actions.dart';
import '../../domain/library/library_providers.dart';
import '../../domain/library/space.dart';
import '../../domain/sync/sync_controller.dart';
import '../../l10n/app_localizations.dart';
import '../vault/vault_banner.dart';
import '../vault/vault_entry.dart';
import 'item_icon.dart';
import 'library_banners.dart';
import 'library_widgets.dart';

class LibraryPage extends ConsumerWidget {
  const LibraryPage({super.key, this.space = Space.normal, this.folderId}) : recent = false;

  /// 「最新」
  const LibraryPage.recent({super.key}) : space = Space.normal, folderId = null, recent = true;

  final Space space;

  /// null 是首页（最外层），或者「最新」
  final String? folderId;
  final bool recent;

  NoteScope get _scope => recent ? const RecentNotes() : FolderNotes(folderId);

  Future<void> _createNote(BuildContext context, WidgetRef ref, {String? format}) async {
    final l10n = AppLocalizations.of(context);
    final String id;
    try {
      id = await ref.read(libraryActionsProvider(space)).createNote(folderId: folderId, format: format);
    } on LibraryActionException catch (error) {
      // 私密笔记本里连不上服务器：说明，不打开编辑页（D46）
      Toast.post(describeLibraryFailure(l10n, error.reason));
      return;
    }
    // 新建的笔记直接进编辑
    if (context.mounted) await context.push(spacePath(space, '/notes/$id?edit=1'));
  }

  void _openMenu(BuildContext context, WidgetRef ref, String title) {
    final l10n = AppLocalizations.of(context);
    final create = [
      SheetAction(
        l10n.libraryNewRichNote,
        LucideIcons.fileText,
        () => _createNote(context, ref, format: 'rich'),
        key: const Key('library-new-rich'),
      ),
      SheetAction(
        l10n.libraryNewMarkdownNote,
        LucideIcons.fileCode,
        () => _createNote(context, ref, format: 'markdown'),
        key: const Key('library-new-markdown'),
      ),
    ];
    if (recent) {
      showActionSheet(context, title: title, actions: create);
      return;
    }
    final id = folderId;
    if (id != null) {
      // 上移下移是在上一级的列表里调顺序用的，在文件夹自己这一屏里没有意义（和 Web 一样）
      showActionSheet(context, title: title, actions: [...create, ...folderActions(context, ref, id)]);
      return;
    }
    showActionSheet(
      context,
      actions: [
        ...create,
        SheetAction(
          l10n.folderNew,
          LucideIcons.folderPlus,
          () => createFolderFlow(context, ref),
          key: const Key('library-new-folder'),
        ),
        SheetAction(
          l10n.libraryTrash,
          LucideIcons.trash2,
          () => context.push(spacePath(space, '/trash')),
          key: const Key('library-trash'),
        ),
        if (space == Space.normal)
          SheetAction(
            l10n.librarySwitchInstance,
            LucideIcons.server,
            () => context.push('/instances'),
            key: const Key('library-instances'),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final tree = ref.watch(folderTreeProvider(space)).value;
    final folder = folderId == null ? null : tree?.byId[folderId];
    final gone = folderId != null && tree != null && folder == null;
    final listKey = noteListKey(space, _scope);
    final list = ref.watch(noteListProvider(space, _scope)).value;
    final limit = ref.watch(listLimitProvider(listKey));
    final subfolders = gone || recent ? const [] : (tree?.childrenOf(folderId) ?? const []);
    final title = recent
        ? l10n.libraryRecent
        : folderId != null
        ? (folder?.name ?? '')
        : space == Space.vault
        ? l10n.vaultName
        : (ref.watch(instancesProvider.select((s) => s.current))?.title ?? l10n.appTitle);
    final items = list?.items ?? const [];
    final empty = list != null && tree != null && items.isEmpty && subfolders.isEmpty;
    final primary = CupertinoTheme.of(context).primaryColor;
    // 首页：「文件夹」那一组最后是「新建文件夹」；普通区的首页最上面是「最新」，导航栏左边是进私密笔记本的盾牌
    final home = folderId == null && !recent;
    final vaultEntry = home && space == Space.normal;

    return CupertinoPageScaffold(
      backgroundColor: CupertinoColors.systemGroupedBackground,
      child: CustomScrollView(
        slivers: [
          CupertinoSliverNavigationBar(
            // 标题变了就换一个新的导航栏：页面被盖住（实例列表在上面）时切换了实例，Cupertino 的大标题导航栏回来后
            // 还显示旧的标题（它的头部只在布局时更新，盖住的页面不布局）
            key: ValueKey('library-$listKey-$title'),
            largeTitle: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
            leading: vaultEntry ? const VaultEntryButton() : null,
            trailing: gone
                ? null
                : Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      CupertinoButton(
                        key: const Key('library-search'),
                        padding: EdgeInsets.zero,
                        minimumSize: const Size(44, 44),
                        onPressed: () => context.push(spacePath(space, '/search')),
                        child: Icon(LucideIcons.search, semanticLabel: l10n.searchTitle),
                      ),
                      CupertinoButton(
                        key: const Key('library-new-note'),
                        padding: EdgeInsets.zero,
                        minimumSize: const Size(44, 44),
                        onPressed: () => _createNote(context, ref),
                        child: Icon(LucideIcons.squarePen, semanticLabel: l10n.libraryNewNote),
                      ),
                      CupertinoButton(
                        key: const Key('library-more'),
                        padding: EdgeInsets.zero,
                        minimumSize: const Size(44, 44),
                        onPressed: () => _openMenu(context, ref, title),
                        child: Icon(LucideIcons.ellipsis, semanticLabel: l10n.libraryMore),
                      ),
                    ],
                  ),
          ),
          CupertinoSliverRefreshControl(
            onRefresh: () => ref.read(syncControllerProvider.notifier).syncNow(refreshPreferences: true),
          ),
          SliverSafeArea(
            top: false,
            sliver: SliverMainAxisGroup(
              slivers: [
                if (folderId == null && space == Space.vault) const VaultBanner(),
                if (home) LibraryBanners(space: space),
                if (gone)
                  SliverFillRemaining(
                    hasScrollBody: false,
                    child: EmptyState(icon: LucideIcons.folderX, text: l10n.folderMissing),
                  )
                else ...[
                  if (vaultEntry)
                    SliverInsetGroup(
                      itemCount: 1,
                      itemBuilder: (context, _) => MergeSemantics(
                        child: PressableRow(
                          key: const Key('library-recent'),
                          onTap: () => context.push('/recent'),
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(minHeight: 48),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                              child: Row(
                                children: [
                                  const ItemIcon(ItemKind.recent),
                                  const SizedBox(width: 8),
                                  Expanded(child: Text(l10n.libraryRecent, style: itemTitleStyle)),
                                  Icon(
                                    LucideIcons.chevronRight,
                                    size: 18,
                                    color: CupertinoColors.tertiaryLabel.resolveFrom(context),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  if (home || subfolders.isNotEmpty)
                    SliverInsetGroup(
                      header: l10n.libraryFolders,
                      dividerIndent: 44,
                      itemCount: subfolders.length + (home ? 1 : 0),
                      itemBuilder: (context, index) {
                        if (index < subfolders.length) return FolderTile(folder: subfolders[index]);
                        return MergeSemantics(
                          child: PressableRow(
                            key: const Key('library-new-folder-row'),
                            onTap: () => createFolderFlow(context, ref),
                            child: ConstrainedBox(
                              constraints: const BoxConstraints(minHeight: 48),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                                child: Row(
                                  children: [
                                    Icon(LucideIcons.folderPlus, size: 20, color: primary),
                                    const SizedBox(width: 8),
                                    Text(l10n.folderNew, style: TextStyle(color: primary)),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                  if (empty)
                    SliverFillRemaining(
                      hasScrollBody: false,
                      child: EmptyState(
                        icon: LucideIcons.files,
                        text: l10n.libraryEmpty,
                        textKey: const Key('library-empty'),
                      ),
                    )
                  else if (items.isNotEmpty)
                    SliverInsetGroup(
                      header: recent ? null : l10n.libraryNotes,
                      itemCount: items.length,
                      itemBuilder: (context, index) {
                        // 滚到最后一篇时多显示一页（这一页满了才要：刚加过、还没查回来时不再加）
                        if (index == items.length - 1 && list!.hasMore && items.length >= limit) {
                          WidgetsBinding.instance.addPostFrameCallback(
                            (_) => ref.read(listLimitProvider(listKey).notifier).more(),
                          );
                        }
                        return NoteTile(note: items[index]);
                      },
                    ),
                  if (list?.hasMore ?? false)
                    const SliverToBoxAdapter(
                      child: Padding(padding: EdgeInsets.all(16), child: CupertinoActivityIndicator()),
                    ),
                  const SliverToBoxAdapter(child: SizedBox(height: 24)),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
