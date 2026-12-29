// 回收站（docs/08-data-model.md 第 10 节，和移动 Web 的 TrashPage 一样）：直接进了回收站的文件夹和笔记，最近删的在前；
// 每一项可以恢复、彻底删除，导航栏上可以清空。都是本地操作，离线也能做，联网后推上去。
// 保留几天要问服务端（实例设置），读不到时不显示那句说明。私密笔记本的回收站（[space] 是 vault）也是这一页。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/instances/instance_api.dart';
import '../../domain/library/library_actions.dart';
import '../../domain/library/library_providers.dart';
import '../../domain/library/space.dart';
import '../../l10n/app_localizations.dart';
import '../library/item_icon.dart';
import '../library/library_widgets.dart';

part 'trash_page.g.dart';

/// 回收站保留多少天（实例设置）。读不到时为 null
@riverpod
Future<int?> trashRetentionDays(Ref ref) async {
  try {
    final settings = await ref.read(instanceApiProvider)((api) => api.instance.getInstanceSettings());
    return settings.limits.trashRetentionDays;
  } catch (_) {
    return null;
  }
}

class TrashPage extends ConsumerWidget {
  const TrashPage({super.key, this.space = Space.normal});

  final Space space;

  Future<void> _restore(BuildContext context, WidgetRef ref, {String? folderId, String? noteId}) async {
    final l10n = AppLocalizations.of(context);
    final actions = ref.read(libraryActionsProvider(space));
    var toRoot = false;
    final done = await runLibraryAction(l10n, () async {
      toRoot = folderId != null ? await actions.restoreFolder(folderId) : await actions.restoreNote(noteId!);
    });
    if (done) Toast.post(toRoot ? l10n.trashRestoredToRoot : l10n.trashRestored);
  }

  Future<void> _purge(
    BuildContext context,
    WidgetRef ref, {
    String? folderId,
    String? noteId,
    required String label,
  }) async {
    final l10n = AppLocalizations.of(context);
    final confirmed = await showConfirm(
      context,
      title: l10n.trashPurgeTitle,
      message: folderId != null ? l10n.trashPurgeFolder(label) : l10n.trashPurgeNote(label),
      confirmText: l10n.trashPurge,
      destructive: true,
      confirmKey: const Key('trash-purge-confirm'),
    );
    if (!confirmed) return;
    final actions = ref.read(libraryActionsProvider(space));
    final done = await runLibraryAction(
      l10n,
      () => folderId != null ? actions.purgeFolder(folderId) : actions.purgeNote(noteId!),
    );
    if (done) Toast.post(l10n.trashPurged);
  }

  Future<void> _emptyAll(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context);
    final confirmed = await showConfirm(
      context,
      title: l10n.trashEmptyTitle,
      message: l10n.trashEmptyMessage,
      confirmText: l10n.trashEmptyAll,
      destructive: true,
      confirmKey: const Key('trash-empty-confirm'),
    );
    if (!confirmed) return;
    if (await runLibraryAction(l10n, () => ref.read(libraryActionsProvider(space)).emptyTrash())) {
      Toast.post(l10n.trashEmptied);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final trash = ref.watch(trashListProvider(space)).value;
    final days = ref.watch(trashRetentionDaysProvider).value;
    final listKey = '${space.name}:trash';
    final limit = ref.watch(listLimitProvider(listKey));
    final empty = trash != null && trash.folders.isEmpty && trash.notes.isEmpty;
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);

    Widget row({
      required Key key,
      required ItemKind icon,
      required String title,
      required int? deletedAt,
      required VoidCallback onRestore,
      required VoidCallback onPurge,
    }) => Semantics(
      container: true,
      child: Padding(
        key: key,
        padding: const EdgeInsetsDirectional.fromSTEB(16, 10, 8, 10),
        child: Row(
          children: [
            ItemIcon(icon),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, maxLines: 2, overflow: TextOverflow.ellipsis),
                  if (deletedAt != null)
                    Text(
                      l10n.trashDeletedAt(ref.watch(timeFormatProvider).list(deletedAt)),
                      style: TextStyle(fontSize: 13, color: secondary),
                    ),
                ],
              ),
            ),
            CupertinoButton(
              key: const Key('trash-restore'),
              padding: const EdgeInsets.symmetric(horizontal: 8),
              minimumSize: const Size(44, 44),
              onPressed: onRestore,
              child: Text(l10n.trashRestore),
            ),
            CupertinoButton(
              key: const Key('trash-purge'),
              padding: const EdgeInsets.symmetric(horizontal: 8),
              minimumSize: const Size(44, 44),
              onPressed: onPurge,
              child: Text(l10n.trashPurge, style: TextStyle(color: CupertinoColors.systemRed.resolveFrom(context))),
            ),
          ],
        ),
      ),
    );

    return CupertinoPageScaffold(
      backgroundColor: CupertinoColors.systemGroupedBackground,
      child: CustomScrollView(
        slivers: [
          CupertinoSliverNavigationBar(
            key: const Key('trash-page'),
            largeTitle: Text(space == Space.vault ? l10n.vaultTrashTitle : l10n.trashTitle),
            trailing: trash == null || empty
                ? null
                : CupertinoButton(
                    key: const Key('trash-empty-all'),
                    padding: EdgeInsets.zero,
                    onPressed: () => _emptyAll(context, ref),
                    child: Text(
                      l10n.trashEmptyAll,
                      style: TextStyle(color: CupertinoColors.systemRed.resolveFrom(context)),
                    ),
                  ),
          ),
          SliverSafeArea(
            top: false,
            sliver: SliverMainAxisGroup(
              slivers: [
                if (days != null)
                  SliverToBoxAdapter(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
                      child: Text(l10n.trashHint(days), style: TextStyle(fontSize: 13, color: secondary)),
                    ),
                  ),
                if (empty)
                  SliverFillRemaining(
                    hasScrollBody: false,
                    child: EmptyState(
                      icon: LucideIcons.trash2,
                      text: l10n.trashEmpty,
                      textKey: const Key('trash-empty'),
                    ),
                  )
                else if (trash != null) ...[
                  if (trash.folders.isNotEmpty)
                    SliverInsetGroup(
                      header: l10n.trashFolders,
                      dividerIndent: 48,
                      itemCount: trash.folders.length,
                      itemBuilder: (context, index) {
                        final folder = trash.folders[index];
                        return row(
                          key: Key('trash-folder-${folder.id}'),
                          icon: ItemKind.folder,
                          title: folder.name,
                          deletedAt: folder.deletedAt,
                          onRestore: () => _restore(context, ref, folderId: folder.id),
                          onPurge: () => _purge(context, ref, folderId: folder.id, label: folder.name),
                        );
                      },
                    ),
                  if (trash.notes.isNotEmpty)
                    SliverInsetGroup(
                      header: l10n.trashNotes,
                      dividerIndent: 48,
                      itemCount: trash.notes.length,
                      itemBuilder: (context, index) {
                        final note = trash.notes[index];
                        if (index == trash.notes.length - 1 && trash.hasMoreNotes && trash.notes.length >= limit) {
                          WidgetsBinding.instance.addPostFrameCallback(
                            (_) => ref.read(listLimitProvider(listKey).notifier).more(),
                          );
                        }
                        final title = noteTitle(l10n, note.title);
                        return row(
                          key: Key('trash-note-${note.id}'),
                          icon: ItemKind.ofNote(note.format),
                          title: title,
                          deletedAt: note.deletedAt,
                          onRestore: () => _restore(context, ref, noteId: note.id),
                          onPurge: () => _purge(context, ref, noteId: note.id, label: title),
                        );
                      },
                    ),
                ],
                const SliverToBoxAdapter(child: SizedBox(height: 24)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
