// 列表里的行和菜单：首页、文件夹、搜索结果、笔记页共用。菜单项和 Web 的一样（useNoteListPane、useFolderPane）：
// 笔记是置顶、移动、删除；文件夹是新建子文件夹、重命名、移到…、上移下移、删除。
// 行可以点开、长按弹出菜单、左滑；读屏时菜单里的操作也挂在行上（customSemanticsActions）。
// 普通区和私密笔记本共用：读写哪一边看页面所在的空间（SpaceScope），地址也按空间换（/vault 下面）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/library/library_actions.dart';
import '../../domain/library/library_providers.dart';
import '../../domain/library/space.dart';
import '../../domain/sync/upload_hold.dart';
import '../../l10n/app_localizations.dart';
import '../vault/zone_move_dialog.dart';
import 'item_icon.dart';

String noteTitle(AppLocalizations l10n, String title) => title.isEmpty ? l10n.libraryUntitled : title;

/// 把操作的失败换成一句话
String describeLibraryFailure(AppLocalizations l10n, LibraryActionFailure reason) => switch (reason) {
  LibraryActionFailure.cycle => l10n.folderCycle,
  LibraryActionFailure.tooDeep => l10n.folderTooDeep,
  LibraryActionFailure.missing => l10n.folderMissing,
  LibraryActionFailure.offline => l10n.folderShiftOffline,
  LibraryActionFailure.sortOffline => l10n.settingsSortOffline,
  LibraryActionFailure.preferenceOffline => l10n.settingsPreferenceOffline,
  LibraryActionFailure.vaultOffline => l10n.vaultNewOffline,
  LibraryActionFailure.vaultUnavailable => l10n.vaultNewFailed,
  LibraryActionFailure.vaultChangeOffline => l10n.vaultChangeOffline,
  LibraryActionFailure.vaultChangeFailed => l10n.vaultChangeFailed,
};

/// 做一项操作，没做成（私密笔记本断网时这类）就提示原因。返回做成了没有
Future<bool> runLibraryAction(AppLocalizations l10n, Future<void> Function() action) async {
  try {
    await action();
    return true;
  } on LibraryActionException catch (error) {
    Toast.post(describeLibraryFailure(l10n, error.reason));
    return false;
  }
}

/// 置顶、取消置顶
Future<void> togglePinFlow(BuildContext context, WidgetRef ref, NoteItem note) => runLibraryAction(
  AppLocalizations.of(context),
  () => ref.read(libraryActionsProvider(SpaceScope.of(context))).setPinned(note.id, !note.pinned),
);

// ---------------------------------------------------------------- 笔记

/// 列表里一条的标题：文件夹、笔记、「最新」一样大
const itemTitleStyle = TextStyle(fontSize: 17, fontWeight: FontWeight.w600);

/// 列表里的一篇笔记：标题、两行摘要，下面是置顶、时间、类型；被服务端拒绝的标出「没存上」
class NoteTile extends ConsumerWidget {
  const NoteTile({super.key, required this.note, this.swipe = true});

  final NoteItem note;

  /// 左滑出置顶、移动、删除（回收站、搜索里不要时关掉）
  final bool swipe;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final space = SpaceScope.of(context);
    final rejected = ref.watch(rejectedIdsProvider.select((ids) => ids.value?.contains(note.id) ?? false));
    // 断网时新建、服务端还没收到过的（D46，和 Web 一样）：连不上、暂停写入时标出来。私密笔记本不标（不能离线新建）
    final unsent =
        space == Space.normal &&
        ref.watch(unsentNoteIdsProvider.select((ids) => ids.value?.contains(note.id) ?? false));
    final hold = unsent && !rejected ? ref.watch(uploadHoldProvider) : null;
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final actions = noteActions(context, ref, note);
    final row = PressableRow(
      key: Key('note-${note.id}'),
      onTap: () => context.push(spacePath(space, '/notes/${note.id}')),
      onLongPress: () => showActionSheet(context, title: noteTitle(l10n, note.title), actions: actions),
      // 撑满一行：标题、摘要很短时，右边的空白也能点
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                ItemIcon(ItemKind.ofNote(note.format)),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    noteTitle(l10n, note.title),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: itemTitleStyle,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 2),
            Text(
              note.excerpt.isEmpty ? l10n.libraryEmptyExcerpt : note.excerpt,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 15, height: 1.35, color: secondary),
            ),
            const SizedBox(height: 4),
            Wrap(
              spacing: 8,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (note.pinned)
                  Icon(LucideIcons.pin, size: 14, color: secondary, semanticLabel: l10n.libraryPinnedLabel),
                Text(
                  ref.watch(timeFormatProvider).list(note.updatedAt),
                  style: TextStyle(fontSize: 13, color: secondary),
                ),
                if (note.format == 'markdown') Tag(l10n.libraryMarkdownTag, color: CupertinoColors.systemGrey),
                if (rejected) Tag(l10n.libraryRejectedTag, color: CupertinoColors.systemRed),
                if (hold != null)
                  Tag(
                    hold == UploadHold.offline ? l10n.libraryUnsentOffline : l10n.libraryUnsentPaused,
                    key: Key('note-unsent-${note.id}'),
                    color: CupertinoColors.systemOrange,
                  ),
              ],
            ),
          ],
        ),
      ),
    );
    return Semantics(
      container: true,
      customSemanticsActions: {for (final action in actions) CustomSemanticsAction(label: action.label): action.onTap},
      child: swipe
          ? SwipeRow(
              groupTag: 'notes',
              actions: [
                SwipeAction(
                  note.pinned ? l10n.noteUnpin : l10n.notePin,
                  note.pinned ? LucideIcons.pinOff : LucideIcons.pin,
                  CupertinoColors.systemOrange,
                  () => togglePinFlow(context, ref, note),
                ),
                SwipeAction(
                  l10n.noteMoveShort,
                  LucideIcons.folderInput,
                  CupertinoColors.systemIndigo,
                  () => moveNoteFlow(context, ref, note.id, note.folderId),
                ),
                SwipeAction(
                  l10n.noteDelete,
                  LucideIcons.trash2,
                  CupertinoColors.systemRed,
                  () => deleteNoteFlow(context, ref, note.id),
                ),
              ],
              child: row,
            )
          : row,
    );
  }
}

/// 一篇笔记的菜单
List<SheetAction> noteActions(BuildContext context, WidgetRef ref, NoteItem note) {
  final l10n = AppLocalizations.of(context);
  return [
    SheetAction(
      note.pinned ? l10n.noteUnpin : l10n.notePin,
      note.pinned ? LucideIcons.pinOff : LucideIcons.pin,
      () => togglePinFlow(context, ref, note),
      key: const Key('note-action-pin'),
    ),
    SheetAction(
      l10n.noteMove,
      LucideIcons.folderInput,
      () => moveNoteFlow(context, ref, note.id, note.folderId),
      key: const Key('note-action-move'),
    ),
    // 移入私密笔记本，或者（在私密笔记本里）移出到普通区（M11 阶段 8）
    zoneAction(
      context,
      ref,
      folder: false,
      id: note.id,
      name: noteTitle(l10n, note.title),
      key: const Key('note-action-zone'),
    ),
    SheetAction(
      l10n.noteDelete,
      LucideIcons.trash2,
      () => deleteNoteFlow(context, ref, note.id),
      destructive: true,
      key: const Key('note-action-delete'),
    ),
  ];
}

Future<void> moveNoteFlow(BuildContext context, WidgetRef ref, String id, String? folderId) async {
  final l10n = AppLocalizations.of(context);
  final space = SpaceScope.of(context);
  final tree = ref.read(folderTreeProvider(space)).value;
  if (tree == null) return;
  final target = await showFolderPicker(
    context,
    title: l10n.noteMoveTitle,
    targets: tree.flatten(l10n.noteMoveRoot),
    current: folderId,
  );
  if (target == null || target.id == folderId) return;
  if (await runLibraryAction(l10n, () => ref.read(libraryActionsProvider(space)).moveNote(id, target.id))) {
    Toast.post(l10n.noteMoved);
  }
}

Future<void> deleteNoteFlow(BuildContext context, WidgetRef ref, String id) async {
  final l10n = AppLocalizations.of(context);
  final actions = ref.read(libraryActionsProvider(SpaceScope.of(context)));
  if (await runLibraryAction(l10n, () => actions.deleteNote(id))) Toast.post(l10n.noteDeleted);
}

// ---------------------------------------------------------------- 文件夹

/// 列表里的一个文件夹：点开进去，长按或右边的「更多」弹出菜单，左滑删除
class FolderTile extends ConsumerWidget {
  const FolderTile({super.key, required this.folder});

  final FolderRow folder;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final rejected = ref.watch(rejectedIdsProvider.select((ids) => ids.value?.contains(folder.id) ?? false));
    final actions = folderActions(context, ref, folder.id, reorder: true);
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    return Semantics(
      container: true,
      customSemanticsActions: {for (final action in actions) CustomSemanticsAction(label: action.label): action.onTap},
      child: SwipeRow(
        groupTag: 'folders',
        actions: [
          SwipeAction(
            l10n.folderDelete,
            LucideIcons.trash2,
            CupertinoColors.systemRed,
            () => deleteFolderFlow(context, ref, folder),
          ),
        ],
        child: PressableRow(
          key: Key('folder-${folder.id}'),
          onTap: () => context.push(spacePath(SpaceScope.of(context), '/folders/${folder.id}')),
          onLongPress: () => showActionSheet(context, title: folder.name, actions: actions),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 48),
            child: Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(16, 8, 4, 8),
              child: Row(
                children: [
                  const ItemIcon(ItemKind.folder),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(folder.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: itemTitleStyle),
                  ),
                  if (rejected) Tag(l10n.libraryRejectedTag, color: CupertinoColors.systemRed),
                  CupertinoButton(
                    key: Key('folder-more-${folder.id}'),
                    padding: EdgeInsets.zero,
                    minimumSize: const Size(44, 44),
                    onPressed: () => showActionSheet(context, title: folder.name, actions: actions),
                    child: Icon(LucideIcons.ellipsis, size: 20, color: secondary, semanticLabel: l10n.libraryMore),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// 一个文件夹的菜单。[reorder]：加上「移到…」和上移下移（已经在最上面、最下面时没有对应的那一项）
List<SheetAction> folderActions(BuildContext context, WidgetRef ref, String id, {bool reorder = false}) {
  final l10n = AppLocalizations.of(context);
  final tree = ref.read(folderTreeProvider(SpaceScope.of(context))).value;
  final folder = tree?.byId[id];
  if (tree == null || folder == null) return const [];
  final siblings = tree.childrenOf(tree.contains(folder.parentId ?? '') ? folder.parentId : null);
  final index = siblings.indexWhere((item) => item.id == id);
  return [
    SheetAction(
      l10n.folderNewChild,
      LucideIcons.folderPlus,
      () => createFolderFlow(context, ref, parentId: id),
      key: const Key('folder-action-child'),
    ),
    SheetAction(
      l10n.folderRename,
      LucideIcons.pencil,
      () => renameFolderFlow(context, ref, folder),
      key: const Key('folder-action-rename'),
    ),
    if (reorder) ...[
      SheetAction(
        l10n.folderMoveTo,
        LucideIcons.folderInput,
        () => moveFolderFlow(context, ref, folder),
        key: const Key('folder-action-move'),
      ),
      if (index > 0)
        SheetAction(
          l10n.folderMoveUp,
          LucideIcons.arrowUp,
          () => shiftFolderFlow(context, ref, id, -1),
          key: const Key('folder-action-up'),
        ),
      if (index >= 0 && index < siblings.length - 1)
        SheetAction(
          l10n.folderMoveDown,
          LucideIcons.arrowDown,
          () => shiftFolderFlow(context, ref, id, 1),
          key: const Key('folder-action-down'),
        ),
    ],
    zoneAction(context, ref, folder: true, id: id, name: folder.name, key: const Key('folder-action-zone')),
    SheetAction(
      l10n.folderDelete,
      LucideIcons.trash2,
      () => deleteFolderFlow(context, ref, folder),
      destructive: true,
      key: const Key('folder-action-delete'),
    ),
  ];
}

/// 「移入私密笔记本」（普通区里）或者「移出到普通区」（私密笔记本里）
SheetAction zoneAction(
  BuildContext context,
  WidgetRef ref, {
  required bool folder,
  required String id,
  required String name,
  required Key key,
}) {
  final l10n = AppLocalizations.of(context);
  final inward = SpaceScope.of(context) == Space.normal;
  return SheetAction(
    inward ? l10n.zoneMoveIn : l10n.zoneMoveOut,
    inward ? LucideIcons.lockKeyhole : LucideIcons.lockKeyholeOpen,
    () => zoneMoveFlow(context, ref, folder: folder, id: id, name: name),
    key: key,
  );
}

String? _folderNameError(AppLocalizations l10n, String value) => switch (validateFolderName(value)) {
  FolderNameError.empty => l10n.folderNameRequired,
  FolderNameError.tooLong => l10n.folderNameTooLong,
  null => null,
};

Future<void> createFolderFlow(BuildContext context, WidgetRef ref, {String? parentId}) async {
  final l10n = AppLocalizations.of(context);
  final name = await showNameDialog(
    context,
    title: parentId == null ? l10n.folderNew : l10n.folderNewChild,
    placeholder: l10n.folderNamePlaceholder,
    confirmText: l10n.dialogCreate,
    validate: (value) => _folderNameError(l10n, value),
    private: SpaceScope.of(context) == Space.vault,
  );
  if (name == null || !context.mounted) return;
  try {
    await ref.read(libraryActionsProvider(SpaceScope.of(context))).createFolder(name, parentId: parentId);
  } on LibraryActionException catch (error) {
    Toast.post(describeLibraryFailure(l10n, error.reason));
  }
}

Future<void> renameFolderFlow(BuildContext context, WidgetRef ref, FolderRow folder) async {
  final l10n = AppLocalizations.of(context);
  final name = await showNameDialog(
    context,
    title: l10n.folderRename,
    initial: folder.name,
    placeholder: l10n.folderNamePlaceholder,
    confirmText: l10n.dialogSave,
    validate: (value) => _folderNameError(l10n, value),
    private: SpaceScope.of(context) == Space.vault,
  );
  if (name == null || name == folder.name || !context.mounted) return;
  final actions = ref.read(libraryActionsProvider(SpaceScope.of(context)));
  await runLibraryAction(l10n, () => actions.renameFolder(folder.id, name));
}

Future<void> moveFolderFlow(BuildContext context, WidgetRef ref, FolderRow folder) async {
  final l10n = AppLocalizations.of(context);
  final space = SpaceScope.of(context);
  final tree = ref.read(folderTreeProvider(space)).value;
  if (tree == null) return;
  final target = await showFolderPicker(
    context,
    title: l10n.folderMoveTitle,
    targets: tree.moveTargets(folder.id, l10n.folderMoveRoot),
    current: folder.parentId,
  );
  if (target == null || target.id == folder.parentId) return;
  try {
    await ref.read(libraryActionsProvider(space)).moveFolder(folder.id, target.id);
    Toast.post(l10n.folderMoved);
  } on LibraryActionException catch (error) {
    Toast.post(describeLibraryFailure(l10n, error.reason));
  }
}

Future<void> shiftFolderFlow(BuildContext context, WidgetRef ref, String id, int by) async {
  final l10n = AppLocalizations.of(context);
  try {
    final result = await ref.read(libraryActionsProvider(SpaceScope.of(context))).shiftFolder(id, by);
    if (result == ShiftResult.switchedToManual) Toast.post(l10n.folderSwitchedToManual);
  } on LibraryActionException catch (error) {
    Toast.post(describeLibraryFailure(l10n, error.reason));
  }
}

Future<void> deleteFolderFlow(BuildContext context, WidgetRef ref, FolderRow folder) async {
  final l10n = AppLocalizations.of(context);
  final space = SpaceScope.of(context);
  final confirmed = await showConfirm(
    context,
    title: l10n.folderDeleteTitle,
    message: l10n.folderDeleteMessage(folder.name),
    confirmText: l10n.folderDelete,
    destructive: true,
    confirmKey: const Key('folder-delete-confirm'),
  );
  if (!confirmed) return;
  if (!await runLibraryAction(l10n, () => ref.read(libraryActionsProvider(space)).deleteFolder(folder.id))) return;
  Toast.post(l10n.folderDeleted);
  if (!context.mounted) return;
  // 正在看的文件夹（或者它的上级）被删了：回到首页
  final location = GoRouterState.of(context).uri.path;
  final prefix = spacePath(space, '/folders/');
  if (location.startsWith(prefix)) {
    final tree = ref.read(folderTreeProvider(space)).value;
    final current = location.substring(prefix.length);
    if (tree == null || tree.pathOf(current).any((item) => item.id == folder.id) || current == folder.id) {
      context.go(spacePath(space, '/'));
    }
  }
}

// ---------------------------------------------------------------- 选择文件夹

/// 选中的位置。[id] 为 null 是最外层
typedef PickedFolder = ({String? id});

/// 「移到…」：列出能选的位置（按树的顺序缩进），点一项就选定；取消时返回 null
Future<PickedFolder?> showFolderPicker(
  BuildContext context, {
  required String title,
  required List<MoveTarget> targets,
  String? current,
}) => showCupertinoModalPopup<PickedFolder>(
  context: context,
  builder: (context) => _FolderPicker(title: title, targets: targets, current: current),
);

class _FolderPicker extends StatelessWidget {
  const _FolderPicker({required this.title, required this.targets, required this.current});

  final String title;
  final List<MoveTarget> targets;
  final String? current;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final media = MediaQuery.of(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final disabled = CupertinoColors.tertiaryLabel.resolveFrom(context);
    return Container(
      key: const Key('folder-picker'),
      height: media.size.height * 0.75,
      decoration: BoxDecoration(
        color: CupertinoColors.systemGroupedBackground.resolveFrom(context),
        borderRadius: const BorderRadius.vertical(top: Radius.circular(12)),
      ),
      child: Column(
        children: [
          // 面板在屏幕下面：导航栏不用再让出状态栏的高度
          MediaQuery.removePadding(
            context: context,
            removeTop: true,
            child: CupertinoNavigationBar(
              automaticallyImplyLeading: false,
              backgroundColor: const Color(0x00000000),
              border: null,
              middle: Text(title),
              trailing: CupertinoButton(
                padding: EdgeInsets.zero,
                onPressed: () => Navigator.of(context).pop(),
                child: Text(l10n.cancel),
              ),
            ),
          ),
          Expanded(
            child: CustomScrollView(
              slivers: [
                SliverSafeArea(
                  top: false,
                  sliver: SliverInsetGroup(
                    itemCount: targets.length,
                    itemBuilder: (context, index) {
                      final target = targets[index];
                      final selected = target.id == current;
                      return MergeSemantics(
                        child: Semantics(
                          selected: selected,
                          enabled: !target.disabled,
                          button: true,
                          child: PressableRow(
                            key: Key('folder-picker-${target.id ?? 'root'}'),
                            onTap: target.disabled ? null : () => Navigator.of(context).pop((id: target.id)),
                            child: ConstrainedBox(
                              constraints: const BoxConstraints(minHeight: 44),
                              child: Padding(
                                padding: EdgeInsetsDirectional.fromSTEB(16.0 + 16 * target.depth, 10, 16, 10),
                                child: Row(
                                  children: [
                                    Icon(
                                      target.id == null ? LucideIcons.house : LucideIcons.folder,
                                      size: 18,
                                      color: target.disabled ? disabled : primary,
                                    ),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: Text(
                                        target.label,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(color: target.disabled ? disabled : null),
                                      ),
                                    ),
                                    if (selected) Icon(LucideIcons.check, size: 18, color: primary),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ),
                      );
                    },
                  ),
                ),
                SliverToBoxAdapter(child: SizedBox(height: media.viewPadding.bottom + 16)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// 不要被服务端拒绝的改动（2026-12-01 定的，D37）：新建、从没存上的叫「丢弃」，整个删掉；修改已有的叫「放弃改动」，
/// 还原成服务器上的版本，这次的改动不保存。先确认，两种情况的说法不一样。返回是否做了
Future<bool> discardRejectedFlow(
  BuildContext context,
  WidgetRef ref, {
  required String id,
  required bool folder,
  required String title,
}) async {
  final l10n = AppLocalizations.of(context);
  final actions = ref.read(libraryActionsProvider(SpaceScope.of(context)));
  final fresh = await actions.isNeverSaved(id, folder: folder);
  if (!context.mounted) return false;
  final confirmed = await showConfirm(
    context,
    title: fresh ? l10n.noticeDiscardNewTitle(title) : l10n.noticeDiscardEditTitle,
    message: fresh ? l10n.noticeDiscardNewMessage : l10n.noticeDiscardEditMessage(title),
    confirmText: fresh ? l10n.noticeDiscardNew : l10n.noticeDiscardEdit,
    destructive: true,
    confirmKey: const Key('notice-discard-confirm'),
  );
  if (!confirmed) return false;
  await actions.discardRejected(id);
  return true;
}
