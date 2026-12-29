// 界面上的文件夹、笔记、回收站操作（docs/15-mobile-client.md 第 4 节）：检查之后写进本地库，推送交给同步。
// 规则照 Web（useFolderPane、useNoteListPane、useTrashPage）：名称的长度、层数上限、恢复时原文件夹不在了放到最外层。
// 按空间分（space.dart）：私密笔记本的写进库之前先加密（VaultLibrary），上着锁时不能写；断网时也不能改（D46，和 Web 一样），
// 改之前先探测一次服务器。普通区离线也能做。
import 'dart:math' as math;

import 'package:drift/drift.dart' show Value;
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_api/sn_api.dart'
    show
        ApiException,
        ApiFailureKind,
        ExternalMediaPolicy,
        FolderSort,
        NoteSort,
        Preferences,
        PreferencesPatch,
        SecureNoteApiNames,
        TimeDisplay,
        VaultExternalMediaPolicy;
import 'package:sn_store/sn_store.dart';

import '../../data/instances/instance_store.dart' show normalizeEndSpace;
import '../instances/connect_service.dart' show libraryPreferencesOf;
import '../instances/instance_api.dart';
import '../instances/instances_controller.dart';
import '../sync/sync_controller.dart';
import '../vault/vault_session.dart';
import 'fresh_notes.dart';
import 'library_providers.dart';
import 'space.dart';

part 'library_actions.g.dart';

/// 文件夹名称的长度上限，和服务端一致
const maxFolderNameChars = 200;

/// 空的富文本文档：只有一个空段落（和 Web 的 EMPTY_RICH_DOC 一样）
const emptyRichDoc = '{"type":"doc","content":[{"type":"paragraph"}]}';

enum FolderNameError { empty, tooLong }

FolderNameError? validateFolderName(String name) {
  if (name.trim().isEmpty) return FolderNameError.empty;
  if (name.runes.length > maxFolderNameChars) return FolderNameError.tooLong;
  return null;
}

/// 操作没做成的原因，界面据此提示
class LibraryActionException implements Exception {
  const LibraryActionException(this.reason);

  final LibraryActionFailure reason;
}

enum LibraryActionFailure {
  /// 放到自己下面
  cycle,

  /// 超过 16 层
  tooDeep,

  /// 文件夹不在了
  missing,

  /// 要改服务器上的排序方式，但连不上（上移下移时排序方式不是「手动」）
  offline,

  /// 在设置里改排序方式，但连不上
  sortOffline,

  /// 在设置里改别的偏好（时间显示），但连不上
  preferenceOffline,

  /// 私密笔记本里新建，但连不上服务器（不能离线写私密笔记，D46）
  vaultOffline,

  /// 私密笔记本里新建，问服务器时出了别的错
  vaultUnavailable,

  /// 私密笔记本里置顶、移动、整理文件夹、删除、回收站里的操作，但连不上服务器（断网时不能改私密笔记本，D46）
  vaultChangeOffline,

  /// 同上，问服务器时出了别的错
  vaultChangeFailed,
}

/// 上移下移的结果
enum ShiftResult {
  done,

  /// 排序方式从别的改成了「手动」（和 Web 拖拽时一样，提示一句）
  switchedToManual,
}

/// 一直留着：操作里有 await，之后还要用 ref（自动销毁的话，读完就没了）
@Riverpod(keepAlive: true)
LibraryActions libraryActions(Ref ref, Space space) => LibraryActions(ref, space);

/// 被服务端拒绝的条目是不是新建、从没存上的：按钮叫「丢弃」还是「放弃改动」（D37）
@riverpod
Future<bool> neverSaved(Ref ref, Space space, String id, {required bool folder}) =>
    ref.read(libraryActionsProvider(space)).isNeverSaved(id, folder: folder);

/// 写这个空间的地方：普通区的本地库，或者解锁着的私密笔记本。没有当前实例、私密笔记本上着锁时为 null
Future<LibraryWriter?> _spaceWriter(Ref ref, Space space) async => switch (space) {
  Space.normal => await ref.read(localLibraryProvider.future),
  Space.vault => ref.read(vaultSessionProvider).handle?.library,
};

class LibraryActions {
  LibraryActions(this._ref, this.space);

  final Ref _ref;
  final Space space;

  bool get _vault => space == Space.vault;

  Future<LibraryWriter> get _library async {
    final library = await _spaceWriter(_ref, space);
    if (library == null) throw StateError(_vault ? 'the vault is locked' : 'no current instance');
    return library;
  }

  /// 写这个空间（笔记页存正文、改标题、另存副本）。上着锁、没有当前实例时抛出 StateError
  Future<LibraryWriter> writer() => _library;

  Future<FolderTree> get _tree async {
    final tree = await _ref.read(folderTreeProvider(space).future);
    if (tree == null) throw StateError(_vault ? 'the vault is locked' : 'no current instance');
    return tree;
  }

  // ---------------------------------------------------------------- 文件夹

  Future<String> createFolder(String name, {String? parentId}) async {
    final tree = await _tree;
    if (parentId != null && !tree.contains(parentId)) throw const LibraryActionException(LibraryActionFailure.missing);
    if (!tree.canCreateIn(parentId)) throw const LibraryActionException(LibraryActionFailure.tooDeep);
    final library = await _library;
    await _vaultOnline();
    return library.createFolder(name: name.trim(), parentId: parentId);
  }

  Future<void> renameFolder(String id, String name) async {
    final library = await _library;
    await _vaultOnline();
    await library.renameFolder(id, name.trim());
  }

  /// 移到 [parentId] 下面（null 是最外层），排在最后
  Future<void> moveFolder(String id, String? parentId) async {
    final plan = (await _tree).planMoveInto(id, parentId);
    switch (plan.error) {
      case MovePlanError.cycle:
        throw const LibraryActionException(LibraryActionFailure.cycle);
      case MovePlanError.tooDeep:
        throw const LibraryActionException(LibraryActionFailure.tooDeep);
      case MovePlanError.unknown:
        throw const LibraryActionException(LibraryActionFailure.missing);
      case null:
        final library = await _library;
        await _vaultOnline();
        await library.moveFolder(id, parentId: plan.parentId, sortKey: plan.sortKey);
    }
  }

  /// 和同一层的上一个（[by] 为 -1）或下一个（1）换位置。排序方式不是「手动」时，和 Web 一样先把服务器上的排序方式
  /// 改成「手动」，再按看到的顺序记下这一层（要联网）
  Future<ShiftResult> shiftFolder(String id, int by) async {
    final tree = await _tree;
    final library = await _library;
    await _vaultOnline();
    if (_ref.read(libraryPreferencesProvider).folderSort == 'manual') {
      for (final step in tree.planShiftManual(id, by)) {
        await library.moveFolder(step.id, parentId: step.parentId, sortKey: step.sortKey);
      }
      return ShiftResult.done;
    }
    final steps = tree.planShift(id, by);
    if (steps.isEmpty) return ShiftResult.done;
    // 先改排序方式：连不上时什么都不动。排序键写完之前列表还按原来的方式排，顺序不会跳
    final manual = await _patchPreferences(
      const PreferencesPatch(folderSort: FolderSort.manual),
      failure: LibraryActionFailure.offline,
    );
    for (final step in steps) {
      await library.moveFolder(step.id, parentId: step.parentId, sortKey: step.sortKey);
    }
    await _remember(manual);
    return ShiftResult.switchedToManual;
  }

  /// 在设置里改排序方式（服务器上的偏好，所有设备共用，要联网）。改好后列表马上按新的排
  Future<void> updateSort({String? folderSort, String? noteSort}) async {
    final preferences = await _patchPreferences(
      PreferencesPatch(
        folderSort: folderSort == null ? null : FolderSort.fromJson(folderSort),
        noteSort: noteSort == null ? null : NoteSort.fromJson(noteSort),
      ),
      failure: LibraryActionFailure.sortOffline,
    );
    await _remember(preferences);
  }

  /// 在设置里改时间按本地还是 UTC 显示（服务器上的偏好，所有设备共用，要联网）
  Future<void> updateTimeDisplay(String value) async {
    final preferences = await _patchPreferences(
      PreferencesPatch(timeDisplay: TimeDisplay.fromJson(value)),
      failure: LibraryActionFailure.preferenceOffline,
    );
    await _remember(preferences);
  }

  /// 在设置里改编辑区底部留白（D46）：开关、占可见高度的百分比（服务器上的偏好，所有设备共用，要联网）
  Future<void> updateEndSpace({bool? enabled, int? percent}) async {
    final preferences = await _patchPreferences(
      PreferencesPatch(
        editorEndSpaceEnabled: enabled,
        editorEndSpace: percent == null ? null : normalizeEndSpace(percent),
      ),
      failure: LibraryActionFailure.preferenceOffline,
    );
    await _remember(preferences);
  }

  /// 在设置里改外部图片和媒体的加载方式（服务器上的偏好，所有设备共用，要联网）：普通笔记、私密笔记本各一项，
  /// 「安全加载」（proxy，D50）只有普通笔记有
  Future<void> updateExternalMedia({String? normal, String? vault}) async {
    final preferences = await _patchPreferences(
      PreferencesPatch(
        externalMediaNormal: normal == null ? null : ExternalMediaPolicy.fromJson(normal),
        externalMediaVault: vault == null ? null : VaultExternalMediaPolicy.fromJson(vault),
      ),
      failure: LibraryActionFailure.preferenceOffline,
    );
    await _remember(preferences);
  }

  Future<Preferences> _patchPreferences(PreferencesPatch patch, {required LibraryActionFailure failure}) async {
    try {
      return await _ref.read(instanceApiProvider)((api) => api.instance.updatePreferences(body: patch));
    } catch (_) {
      throw LibraryActionException(failure);
    }
  }

  /// 记下服务器回的偏好（标题、语言也顺带更新）
  Future<void> _remember(Preferences preferences) async {
    final record = _ref.read(instancesProvider).current;
    if (record == null) return;
    await _ref
        .read(instancesProvider.notifier)
        .updatePreferences(
          record.id,
          title: preferences.appTitle,
          language: preferences.language.toJson(),
          preferences: libraryPreferencesOf(preferences),
        );
  }

  Future<void> deleteFolder(String id) async {
    final library = await _library;
    await _vaultOnline();
    await library.deleteFolder(id);
  }

  // ---------------------------------------------------------------- 笔记

  /// 新建一篇空笔记，放在 [folderId] 里（null 是最外层）。[format] 不给时用设置里的默认类型。返回新笔记的 id。
  /// 只在内存里准备（fresh_notes.dart，D46）：编辑页上第一次有输入时才写进本地库（[materialize]），
  /// 什么都没写就离开，它就没有存在过
  Future<String> createNote({String? folderId, String? format}) async {
    final kind = format ?? _ref.read(libraryPreferencesProvider).defaultNoteFormat;
    final record = _ref.read(instancesProvider).current;
    final bundled = _ref.read(bundledEditorSchemaProvider);
    final schema = math.max(1, math.min(bundled, record?.editorSchema ?? bundled));
    final tree = await _tree;
    // 写得进去才准备（私密笔记本上着锁时抛出）
    await _library;
    // 私密笔记本不能离线新建（D46）：先探测一次服务器（同步的 head 请求，和 Web 一样），连不上就不打开编辑页
    if (_vault) {
      await _probe(offline: LibraryActionFailure.vaultOffline, failed: LibraryActionFailure.vaultUnavailable);
    }
    final body = kind == 'markdown'
        ? const NoteBody.emptyMarkdown()
        : NoteBody(format: 'rich', doc: emptyRichDoc, markdown: '', schemaVersion: schema);
    final now = DateTime.now().millisecondsSinceEpoch;
    final note = FreshNote(
      id: uuidv7(now),
      space: space,
      folderId: folderId != null && tree.contains(folderId) ? folderId : null,
      body: body,
      createdAt: now,
    );
    _ref.read(freshNotesProvider.notifier).add(note);
    return note.id;
  }

  /// 探测服务器连不连得上（同步的 head 请求）。网络错误抛出 [offline]，别的错误抛出 [failed]
  Future<void> _probe({required LibraryActionFailure offline, required LibraryActionFailure failed}) async {
    try {
      await _ref.read(instanceApiProvider)((api) => api.sync.getSyncHead());
    } on ApiException catch (error) {
      throw LibraryActionException(error.kind == ApiFailureKind.network ? offline : failed);
    } catch (_) {
      throw LibraryActionException(failed);
    }
  }

  /// 私密笔记本断网时不能改（D46，和 Web 一样）：置顶、移动、整理文件夹、删除、回收站里的操作改之前先探测一次，
  /// 连不上就什么都不动。普通区不探测，离线照样能做
  Future<void> _vaultOnline() async {
    if (!_vault) return;
    await _probe(offline: LibraryActionFailure.vaultChangeOffline, failed: LibraryActionFailure.vaultChangeFailed);
  }

  /// 准备着的新笔记有了输入：写进本地库（标题是 [title]，正文还是空的，之后编辑页照常存），排进队列。
  /// 准备之后所在的文件夹没了的，放到最外层
  Future<void> materialize(FreshNote note, {required String title}) async {
    final tree = await _tree;
    final folderId = note.folderId;
    await (await _library).createNote(
      id: note.id,
      folderId: folderId != null && tree.contains(folderId) ? folderId : null,
      title: title,
      body: note.body,
    );
    _ref.read(freshNotesProvider.notifier).remove(note.id);
  }

  Future<void> setPinned(String id, bool pinned) async {
    final library = await _library;
    await _vaultOnline();
    await library.updateNote(id, pinned: pinned);
  }

  Future<void> moveNote(String id, String? folderId) async {
    final library = await _library;
    await _vaultOnline();
    await library.updateNote(id, folderId: Value(folderId));
  }

  Future<void> deleteNote(String id) async {
    final library = await _library;
    await _vaultOnline();
    await library.deleteNote(id);
  }

  // ---------------------------------------------------------------- 回收站

  Future<bool> _usable(StoreDatabase db, String? folderId) =>
      _vault ? db.vaultFolderUsable(folderId) : db.folderUsable(folderId);

  /// 恢复。原来所在的文件夹已经不在了，放到最外层时返回 true
  Future<bool> restoreFolder(String id) async {
    final library = await _library;
    await _vaultOnline();
    final db = library.db;
    final parentId = _vault ? (await db.vaultFolderById(id))?.parentId : (await db.folderById(id))?.parentId;
    final toRoot = parentId != null && !await _usable(db, parentId);
    await library.restoreFolder(id);
    return toRoot;
  }

  Future<bool> restoreNote(String id) async {
    final library = await _library;
    await _vaultOnline();
    final db = library.db;
    final folderId = _vault ? (await db.vaultNoteById(id))?.folderId : (await db.noteById(id))?.folderId;
    final toRoot = folderId != null && !await _usable(db, folderId);
    await library.restoreNote(id);
    return toRoot;
  }

  Future<void> purgeFolder(String id) async {
    final library = await _library;
    await _vaultOnline();
    await library.purgeFolder(id);
  }

  Future<void> purgeNote(String id) async {
    final library = await _library;
    await _vaultOnline();
    await library.purgeNote(id);
  }

  /// 清空回收站：回收站里列出的文件夹和笔记全部彻底删除。返回删了几项
  Future<int> emptyTrash() async {
    final library = await _library;
    await _vaultOnline();
    var count = 0;
    // 一轮删一页，直到读出来是空的（和 Web 一样；本地删得快，轮数有上限防止意外的死循环）
    for (var round = 0; round < 1000; round++) {
      final trash = await _trashPage(library);
      if (trash.folders.isEmpty && trash.notes.isEmpty) break;
      for (final folder in trash.folders) {
        await library.purgeFolder(folder.id);
        count++;
      }
      for (final note in trash.notes) {
        await library.purgeNote(note.id);
        count++;
      }
    }
    return count;
  }

  Future<TrashItems> _trashPage(LibraryWriter library) async {
    if (!_vault) return library.db.trash(limit: 500);
    final handle = _ref.read(vaultSessionProvider).handle;
    if (handle == null) throw StateError('the vault is locked');
    return (await handle.reader.read()).trash(limit: 500);
  }

  // ---------------------------------------------------------------- 同步的通知

  Future<void> markNoticeSeen(int id) async => (await _library).db.markNoticeSeen(id);

  /// 丢弃被服务端拒绝的改动：恢复成服务端的样子（从没推上去的新建条目删掉）
  Future<void> discardRejected(String entityId) async => (await _library).discardRejected(entityId);

  /// 是不是新建的、从没存到服务器上的（丢弃时整个删掉，确认框的说法不一样）
  Future<bool> isNeverSaved(String id, {required bool folder}) async {
    final db = (await _library).db;
    if (_vault) {
      if (folder) return (await db.vaultFolderById(id))?.server == null;
      return (await db.vaultNoteById(id))?.server == null;
    }
    if (folder) return (await db.folderById(id))?.server == null;
    return (await db.noteById(id))?.server == null;
  }
}
