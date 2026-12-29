// 界面读的本地数据（docs/15-mobile-client.md 第 4 节）：文件夹树、首页和文件夹里的笔记、回收站、搜索结果、同步通知。
// 都按空间分（space.dart）：普通区从当前实例的本地库查，库里有写入（本地操作或同步）就重新查；私密笔记本从解锁期间
// 内存里解开的那一份算（vault_session.dart 的 vaultIndex），上着锁时是空的。排序方式跟服务器上的偏好（Web 的设置里改），
// 两边一样。
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/platform/collator.dart';
import '../../core/ui/time_format.dart';
import '../../data/instances/instance_store.dart';
import '../instances/instances_controller.dart';
import '../sync/sync_controller.dart';
import '../vault/vault_session.dart';
import 'space.dart';

part 'library_providers.g.dart';

/// 列表一次多显示多少篇。和 Web 一样：不一次画出几千行，滚到底再多显示一些
const listPageSize = 50;

@Riverpod(keepAlive: true)
NameCollator nameCollator(Ref ref) => NameCollator();

/// 当前实例的排序方式、默认笔记类型
@riverpod
LibraryPreferences libraryPreferences(Ref ref) =>
    ref.watch(instancesProvider.select((s) => s.current?.preferences)) ?? const LibraryPreferences();

/// 界面上的时间怎么写：跟偏好 time_display 按本地时间或 UTC（core/ui/time_format.dart）。切换后用到它的页面跟着重画
@riverpod
TimeFormat timeFormat(Ref ref) => TimeFormat(utc: ref.watch(libraryPreferencesProvider.select((p) => p.timeInUtc)));

/// 文件夹的比较函数：手动的顺序，或者按名称、创建时间、修改时间（Web 的 folderComparator）
int Function(FolderRow a, FolderRow b) folderComparator(String sort, NameCollator collator) {
  if (sort == 'manual') return compareFoldersBySortKey;
  final descending = sort.endsWith('_desc');
  final key = sort.substring(0, sort.lastIndexOf('_'));
  return (a, b) {
    final order = switch (key) {
      'name' => collator.compare(a.name, b.name),
      'created' => a.createdAt.compareTo(b.createdAt),
      _ => a.updatedAt.compareTo(b.updatedAt),
    };
    // 一样的时候退回手动的顺序，结果是确定的
    final directed = descending ? -order : order;
    return directed != 0 ? directed : compareFoldersBySortKey(a, b);
  };
}

/// 按标题排的笔记：置顶的在前，标题按拼音，一样的按 id（Web 的 noteComparator）
int Function(NoteItem a, NoteItem b) noteTitleComparator(NoteOrder order, NameCollator collator) => (a, b) {
  if (a.pinned != b.pinned) return a.pinned ? -1 : 1;
  final byTitle = collator.compare(a.title, b.title);
  final directed = order == NoteOrder.titleDesc ? -byTitle : byTitle;
  return directed != 0 ? directed : a.id.compareTo(b.id);
};

/// 当前实例的文件夹树（只有还在树上的）。没有当前实例（或者私密笔记本上着锁）时为 null
@riverpod
Stream<FolderTree?> folderTree(Ref ref, Space space) {
  // ref 都在这里（同步地）用完：async* 的函数体晚一步才开始跑，上锁、换实例时这个 provider 可能已经不在了
  final sort = ref.watch(libraryPreferencesProvider.select((p) => p.folderSort));
  final collator = ref.watch(nameCollatorProvider);
  Future<FolderTree> build(List<FolderRow> rows) async {
    if (sort.startsWith('name')) await collator.prepare(rows.map((row) => row.name));
    return FolderTree(rows, compare: folderComparator(sort, collator));
  }

  if (space == Space.vault) {
    final unlocked = ref.watch(vaultSessionProvider.select((s) => s.handle != null));
    final index = ref.watch(vaultIndexProvider);
    return index == null || !unlocked ? Stream.value(null) : Stream.fromFuture(build(index.folders));
  }
  return _normalFolderTree(ref.watch(currentStoreProvider.future), build);
}

Stream<FolderTree?> _normalFolderTree(
  Future<StoreDatabase?> store,
  Future<FolderTree> Function(List<FolderRow> rows) build,
) async* {
  final db = await store;
  if (db == null) {
    yield null;
    return;
  }
  yield await build(await db.allFolders());
  await for (final _ in db.libraryChanges()) {
    yield await build(await db.allFolders());
  }
}

/// 一个列表显示多少篇。滚到底时加一页。[list] 里带着空间（`vault:notes:…`）
@riverpod
class ListLimit extends _$ListLimit {
  @override
  int build(String list) => listPageSize;

  void more() => state += listPageSize;
}

/// 一个列表「显示到第几篇」的键（[ListLimit]）
String noteListKey(Space space, NoteScope scope) => switch (scope) {
  RecentNotes() => '${space.name}:recent',
  FolderNotes(:final id) => '${space.name}:notes:$id',
};

/// 列表里的笔记和后面还有没有
class NoteListView {
  const NoteListView(this.items, {required this.hasMore});

  final List<NoteItem> items;
  final bool hasMore;
}

/// 「最新」，或者某个文件夹里的笔记（首页是最外层）。私密笔记本里没有「最新」
@riverpod
Stream<NoteListView> noteList(Ref ref, Space space, NoteScope scope) async* {
  final order = NoteOrder.parse(ref.watch(libraryPreferencesProvider.select((p) => p.noteSort)));
  final limit = ref.watch(listLimitProvider(noteListKey(space, scope)));
  final collator = ref.watch(nameCollatorProvider);
  Future<NoteListView> sorted(List<NoteItem> items) async {
    if (order.byTitle && scope is! RecentNotes) {
      await collator.prepare(items.map((item) => item.title));
      items.sort(noteTitleComparator(order, collator));
    }
    return NoteListView(items.take(limit).toList(), hasMore: items.length > limit);
  }

  if (space == Space.vault) {
    final index = ref.watch(vaultIndexProvider);
    yield await sorted(
      index?.notesIn(folderId: scope is FolderNotes ? scope.id : null, order: order, limit: limit) ?? [],
    );
    return;
  }
  final db = await ref.watch(currentStoreProvider.future);
  if (db == null) {
    yield const NoteListView([], hasMore: false);
    return;
  }
  yield await sorted(await db.notesIn(scope: scope, order: order, limit: limit));
  await for (final _ in db.libraryChanges()) {
    yield await sorted(await db.notesIn(scope: scope, order: order, limit: limit));
  }
}

/// 回收站
@riverpod
Stream<TrashItems> trashList(Ref ref, Space space) async* {
  final limit = ref.watch(listLimitProvider('${space.name}:trash'));
  if (space == Space.vault) {
    yield (ref.watch(vaultIndexProvider) ?? VaultIndex.empty).trash(limit: limit);
    return;
  }
  final db = await ref.watch(currentStoreProvider.future);
  if (db == null) {
    yield const TrashItems(folders: [], notes: [], hasMoreNotes: false);
    return;
  }
  yield await db.trash(limit: limit);
  await for (final _ in db.libraryChanges()) {
    yield await db.trash(limit: limit);
  }
}

/// 搜索结果（关键词已经去掉首尾空白，空的不查）。私密笔记本里搜标题和正文：正文逐篇解开，比完就丢（D43）
@riverpod
Stream<NoteListView> searchResults(Ref ref, Space space, String keyword) async* {
  final limit = ref.watch(listLimitProvider('${space.name}:search:$keyword'));
  if (keyword.isEmpty) {
    yield const NoteListView([], hasMore: false);
    return;
  }
  if (space == Space.vault) {
    final index = ref.watch(vaultIndexProvider);
    final handle = ref.watch(vaultSessionProvider.select((s) => s.handle));
    if (index == null || handle == null) {
      yield const NoteListView([], hasMore: false);
      return;
    }
    final items = await handle.reader.search(index, keyword, limit: limit);
    yield NoteListView(items.take(limit).toList(), hasMore: items.length > limit);
    return;
  }
  final db = await ref.watch(currentStoreProvider.future);
  if (db == null) {
    yield const NoteListView([], hasMore: false);
    return;
  }
  Future<NoteListView> load() async {
    final items = await db.searchNotes(keyword, limit: limit);
    return NoteListView(items.take(limit).toList(), hasMore: items.length > limit);
  }

  yield await load();
  await for (final _ in db.libraryChanges(contents: true)) {
    yield await load();
  }
}

/// 还没看过的同步通知（冲突副本、另存为新笔记、在别处删了、被服务端拒绝；私密笔记本在别处重建过）。
/// 私密笔记本的通知里没有标题（界面解锁后自己解开）
@riverpod
Stream<List<SyncNoticeRow>> syncNotices(Ref ref, Space space) async* {
  final db = await ref.watch(currentStoreProvider.future);
  if (db == null) {
    yield const [];
    return;
  }
  yield* db.watchNotices(scope: space.scope);
}

/// 被服务端拒绝、等着用户处理的条目（两边的 id 不会重复，不用分空间）
@riverpod
Stream<Set<String>> rejectedIds(Ref ref) async* {
  final db = await ref.watch(currentStoreProvider.future);
  if (db == null) {
    yield const {};
    return;
  }
  yield* db.watchRejectedIds();
}

/// 普通区里服务端还没收到过的笔记（断网时新建、还没上传的，D46）：列表上按 uploadHold 标「离线，未上传」
@riverpod
Stream<Set<String>> unsentNoteIds(Ref ref) async* {
  final db = await ref.watch(currentStoreProvider.future);
  if (db == null) {
    yield const {};
    return;
  }
  yield* db.watchUnsentNoteIds();
}

/// 还没推上去的改动有几条
@riverpod
Stream<int> pendingCount(Ref ref) async* {
  final db = await ref.watch(currentStoreProvider.future);
  if (db == null) {
    yield 0;
    return;
  }
  yield* db.watchPendingCount();
}

/// 一篇笔记的元数据（笔记页用）。私密笔记本里的解不开时为 null
@riverpod
Stream<NoteRow?> noteRow(Ref ref, Space space, String id) async* {
  if (space == Space.vault) {
    final handle = ref.watch(vaultSessionProvider.select((s) => s.handle));
    if (handle == null) {
      yield null;
      return;
    }
    yield* handle.reader.watchNote(id);
    return;
  }
  final db = await ref.watch(currentStoreProvider.future);
  if (db == null) {
    yield null;
    return;
  }
  yield* db.watchNote(id);
}

/// 一篇笔记的正文。私密笔记本里的打开时才解开；解不开时 format 是 [vaultUndecryptableFormat]
@riverpod
Stream<NoteContentRow?> noteContent(Ref ref, Space space, String id) async* {
  if (space == Space.vault) {
    final handle = ref.watch(vaultSessionProvider.select((s) => s.handle));
    if (handle == null) {
      yield null;
      return;
    }
    yield* handle.reader.watchContent(id);
    return;
  }
  final db = await ref.watch(currentStoreProvider.future);
  if (db == null) {
    yield null;
    return;
  }
  yield* db.watchContent(id);
}
