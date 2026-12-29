// 界面用的列表查询（docs/15-mobile-client.md 第 4.1、4.3 节）：首页和文件夹里的笔记、文件夹、回收站、搜索、通知。
//
// 每一种列表的排序和筛选都有对应的索引（database.dart 的 _listIndexes），测试里对每条查询跑 explain query plan，
// 结果里不能有 USE TEMP B-TREE。按名称（拼音）排的列表这里只筛选，排序在 App 里做；搜索结果的排序不在此列（结果不多）。
//
// 「没进回收站」和服务端的规则一样（docs/08-data-model.md 第 10 节）：自己没删，所在的文件夹和它的上级也都没删。
// 删除文件夹时只标它自己，下面的子文件夹和笔记不逐条改，所以要用递归查询算出已删除的子树（dead）。
import 'package:drift/drift.dart';

import 'database.dart';
import 'records.dart' show MutationKind;

/// 笔记怎么排，和 Web 的偏好 note_sort 一一对应。置顶的始终在前面
enum NoteOrder {
  updatedDesc('updated_desc'),
  updatedAsc('updated_asc'),
  createdDesc('created_desc'),
  createdAsc('created_asc'),
  titleAsc('title_asc'),
  titleDesc('title_desc');

  const NoteOrder(this.wire);

  /// 偏好里的写法
  final String wire;

  /// 认不出的（以后的版本加了新的）按默认的「编辑时间降序」
  static NoteOrder parse(String? wire) =>
      values.firstWhere((order) => order.wire == wire, orElse: () => NoteOrder.updatedDesc);

  /// 按标题排：要拼音，由 App 排序
  bool get byTitle => this == titleAsc || this == titleDesc;
}

/// 列表里的一篇笔记：只取显示要用的几列
class NoteItem {
  const NoteItem({
    required this.id,
    required this.folderId,
    required this.title,
    required this.excerpt,
    required this.format,
    required this.pinned,
    required this.createdAt,
    required this.updatedAt,
    required this.deletedAt,
  });

  factory NoteItem._read(QueryRow row) => NoteItem(
    id: row.read<String>('id'),
    folderId: row.read<String?>('folder_id'),
    title: row.read<String>('title'),
    excerpt: row.read<String>('excerpt'),
    format: row.read<String>('format'),
    pinned: row.read<bool>('pinned'),
    createdAt: row.read<int>('created_at'),
    updatedAt: row.read<int>('updated_at'),
    deletedAt: row.read<int?>('deleted_at'),
  );

  final String id;
  final String? folderId;
  final String title;
  final String excerpt;
  final String format;
  final bool pinned;
  final int createdAt;
  final int updatedAt;
  final int? deletedAt;
}

/// 回收站：直接进了回收站的文件夹和笔记（进了回收站的文件夹里面的东西不单独列，和服务端一样）
class TrashItems {
  const TrashItems({required this.folders, required this.notes, required this.hasMoreNotes});

  final List<FolderRow> folders;
  final List<NoteItem> notes;
  final bool hasMoreNotes;
}

/// 列表列哪一处的笔记
sealed class NoteScope {
  const NoteScope();
}

/// 「最新」：所有文件夹里没进回收站的笔记，固定最近编辑的在前，不看置顶，也不跟排序的偏好（和 Web 一样）
final class RecentNotes extends NoteScope {
  const RecentNotes();

  @override
  bool operator ==(Object other) => other is RecentNotes;

  @override
  int get hashCode => (RecentNotes).hashCode;
}

/// 某个文件夹里的笔记。[id] 为 null 是最外层：没放进文件夹的
final class FolderNotes extends NoteScope {
  const FolderNotes(this.id);

  final String? id;

  @override
  bool operator ==(Object other) => other is FolderNotes && other.id == id;

  @override
  int get hashCode => Object.hash(FolderNotes, id);
}

/// 最近编辑的在前，一样的按 id（「最新」和搜索结果的顺序）
int compareByUpdated(NoteItem a, NoteItem b) {
  final at = b.updatedAt.compareTo(a.updatedAt);
  return at != 0 ? at : a.id.compareTo(b.id);
}

/// 已删除的文件夹和它们下面的所有文件夹
const _dead = '''
WITH RECURSIVE dead(id) AS (
  SELECT id FROM folders WHERE deleted_at IS NOT NULL
  UNION SELECT f.id FROM folders f JOIN dead d ON f.parent_id = d.id
)''';

const _noteColumns = 'id, folder_id, title, excerpt, format, pinned, created_at, updated_at, deleted_at';

extension LibraryQueries on StoreDatabase {
  /// 某一处的笔记，排好序，最多 [limit] 篇（[NoteOrder.byTitle] 时不排序、不限数量，由 App 排）。
  ///
  /// 按置顶分两次查，各自用索引排好，再接起来（「最新」不看置顶，按时间合起来）；返回的列表多于 [limit] 时说明还有更多。
  Future<List<NoteItem>> notesIn({required NoteScope scope, required NoteOrder order, required int limit}) async {
    final folderId = scope is FolderNotes ? scope.id : null;
    if (scope is RecentNotes) order = NoteOrder.updatedDesc;
    if (order.byTitle) {
      final where = folderId == null ? 'folder_id IS NULL' : 'folder_id = ?1';
      final rows = await customSelect(
        '$_dead SELECT $_noteColumns FROM notes WHERE deleted_at IS NULL AND $where',
        variables: [if (folderId != null) Variable.withString(folderId)],
        readsFrom: {notes, folders},
      ).get();
      return rows.map(NoteItem._read).toList();
    }
    final out = <NoteItem>[];
    for (final pinned in [true, false]) {
      // 多取一篇：知道后面还有没有
      final rows = await customSelect(
        _timeOrdered(scope, order),
        variables: [
          Variable.withBool(pinned),
          Variable.withInt(scope is RecentNotes ? limit + 1 : limit + 1 - out.length),
          if (folderId != null) Variable.withString(folderId),
        ],
        readsFrom: {notes, folders},
      ).get();
      out.addAll(rows.map(NoteItem._read));
      if (scope is! RecentNotes && out.length > limit) break;
    }
    if (scope is RecentNotes) return (out..sort(compareByUpdated)).take(limit + 1).toList();
    return out;
  }

  /// 按时间排的笔记列表的 SQL（测试里拿去 explain）。?1 是否置顶，?2 条数，?3 文件夹
  static String _timeOrdered(NoteScope scope, NoteOrder order) {
    final column = order == NoteOrder.createdDesc || order == NoteOrder.createdAsc ? 'created_at' : 'updated_at';
    final descending = order == NoteOrder.updatedDesc || order == NoteOrder.createdDesc;
    final where = switch (scope) {
      RecentNotes() => '(folder_id IS NULL OR folder_id NOT IN dead)',
      FolderNotes(id: null) => 'folder_id IS NULL',
      FolderNotes() => 'folder_id = ?3',
    };
    // 索引是 (…, 时间 DESC, id)：正着读是降序（同一毫秒的按 id 正序），倒着读是升序
    final orderBy = descending ? '$column DESC, id' : '$column, id DESC';
    return '$_dead SELECT $_noteColumns FROM notes '
        'WHERE deleted_at IS NULL AND pinned = ?1 AND $where ORDER BY $orderBy LIMIT ?2';
  }

  /// 测试用：列表和回收站的每一条 SQL 和它的参数（explain query plan 用）
  static List<(String, List<Variable>)> get listQueriesForTest => [
    (_timeOrdered(const RecentNotes(), NoteOrder.updatedDesc), [Variable.withBool(false), Variable.withInt(50)]),
    for (final order in NoteOrder.values.where((order) => !order.byTitle)) ...[
      (_timeOrdered(const FolderNotes(null), order), [Variable.withBool(false), Variable.withInt(50)]),
      (
        _timeOrdered(const FolderNotes('f'), order),
        [Variable.withBool(false), Variable.withInt(50), Variable.withString('f')],
      ),
    ],
    (_trashFolders, const []),
    (_trashNotes, [Variable.withInt(50)]),
  ];

  /// 所有文件夹（含回收站里的），不排序：文件夹很少，树和顺序在 App 里算
  Future<List<FolderRow>> allFolders() => select(folders).get();

  /// 回收站。笔记最多 [limit] 篇
  Future<TrashItems> trash({required int limit}) async {
    final folderRows = await customSelect(
      _trashFolders,
      readsFrom: {folders},
    ).asyncMap((row) => folders.mapFromRow(row)).get();
    final noteRows = await customSelect(
      _trashNotes,
      variables: [Variable.withInt(limit + 1)],
      readsFrom: {notes, folders},
    ).map(NoteItem._read).get();
    return TrashItems(folders: folderRows, notes: noteRows.take(limit).toList(), hasMoreNotes: noteRows.length > limit);
  }

  static const _trashFolders =
      '$_dead SELECT * FROM folders WHERE deleted_at IS NOT NULL '
      'AND (parent_id IS NULL OR parent_id NOT IN dead) ORDER BY deleted_at DESC, id';

  static const _trashNotes =
      '$_dead SELECT $_noteColumns FROM notes WHERE deleted_at IS NOT NULL '
      'AND (folder_id IS NULL OR folder_id NOT IN dead) ORDER BY deleted_at DESC, id LIMIT ?1';

  /// 搜索标题和正文，最近编辑的在前（不看置顶，和 Web 一样），最多 [limit] 篇（多取一篇，知道还有没有）。
  ///
  /// 三个字以上用全文索引（trigram 按三个字切，第 4.3 节）；一两个字的在原表上逐篇找（英文不分大小写）。
  /// 正文还没下载下来的笔记只搜得到标题。
  Future<List<NoteItem>> searchNotes(String keyword, {required int limit}) async {
    final needle = keyword.trim();
    if (needle.isEmpty) return const [];
    final columns = _noteColumns.split(', ').map((column) => 'n.$column').join(', ');
    const alive = 'n.deleted_at IS NULL AND (n.folder_id IS NULL OR n.folder_id NOT IN dead)';
    if (needle.runes.length >= 3) {
      // 整个关键词当作一个短语：引号里的双引号写两遍
      final phrase = '"${needle.replaceAll('"', '""')}"';
      return customSelect(
        '$_dead SELECT $columns FROM note_fts JOIN notes n ON n.rid = note_fts.rowid '
        'WHERE note_fts MATCH ?1 AND $alive ORDER BY n.updated_at DESC, n.id LIMIT ?2',
        variables: [Variable.withString(phrase), Variable.withInt(limit + 1)],
        readsFrom: {notes, noteContents, folders},
      ).map(NoteItem._read).get();
    }
    return customSelect(
      '$_dead SELECT $columns FROM notes n LEFT JOIN note_contents c ON c.note_id = n.id '
      'WHERE $alive AND (instr(lower(n.title), ?1) > 0 OR instr(lower(c.markdown), ?1) > 0) '
      'ORDER BY n.updated_at DESC, n.id LIMIT ?2',
      variables: [Variable.withString(needle.toLowerCase()), Variable.withInt(limit + 1)],
      readsFrom: {notes, noteContents, folders},
    ).map(NoteItem._read).get();
  }

  /// 文件夹或笔记有变化（一次写入之后）时发一个事件，界面据此重新查。[contents]：正文的变化也算（搜索要）
  Stream<void> libraryChanges({bool contents = false}) =>
      tableUpdates(TableUpdateQuery.onAllTables([folders, notes, if (contents) noteContents]));

  /// 私密笔记本的表有变化时发一个事件：解锁着的 App 据此重新解密有变化的条目
  Stream<void> vaultChanges() =>
      tableUpdates(TableUpdateQuery.onAllTables([vaultFolders, vaultNotes, vaultContents, vaultAttachments]));

  /// 还没看过的同步通知，新的在前。[scope] 是 `vault` 时是私密笔记本的（标题为空，由界面解密后显示）
  Stream<List<SyncNoticeRow>> watchNotices({String scope = 'normal'}) =>
      (select(syncNotices)
            ..where((t) => t.seen.equals(false) & t.scope.equals(scope))
            ..orderBy([(t) => OrderingTerm.desc(t.id)]))
          .watch();

  Future<void> markNoticeSeen(int id) =>
      (update(syncNotices)..where((t) => t.id.equals(id))).write(const SyncNoticesCompanion(seen: Value(true)));

  /// 被服务端拒绝、等着用户处理的条目的 id
  Stream<Set<String>> watchRejectedIds() =>
      (selectOnly(pendingMutations, distinct: true)
            ..addColumns([pendingMutations.entityId])
            ..where(pendingMutations.rejectedCode.isNotNull()))
          .map((row) => row.read(pendingMutations.entityId)!)
          .watch()
          .map((ids) => ids.toSet());

  /// 服务端还没收到过的笔记（队列里还有它的 note.create：断网时新建、还没上传的，D46）。[scope] 同 [watchNotices]
  Stream<Set<String>> watchUnsentNoteIds({String scope = 'normal'}) =>
      (selectOnly(pendingMutations, distinct: true)
            ..addColumns([pendingMutations.entityId])
            ..where(pendingMutations.type.equals(MutationKind.noteCreate) & pendingMutations.scope.equals(scope)))
          .map((row) => row.read(pendingMutations.entityId)!)
          .watch()
          .map((ids) => ids.toSet());

  /// 还没推上去的改动有几条（关库之前记下：本地库的密钥万一失效了，告诉用户丢了几个）
  Future<int> pendingCount() {
    final count = pendingMutations.seq.count();
    return (selectOnly(pendingMutations)..addColumns([count])).map((row) => row.read(count)!).getSingle();
  }

  /// 删掉本地库会丢掉几项改动：笔记的，加上验证码器里没推上去的（它们不进 [pendingMutations]）。登出、移除实例前提示
  Future<int> unsyncedCount() async {
    final count = otpItems.id.count();
    final otp = selectOnly(otpItems)
      ..addColumns([count])
      ..where(otpItems.dirty.equals(true) | otpItems.purge.equals(true));
    return await pendingCount() + await otp.map((row) => row.read(count)!).getSingle();
  }

  /// 还没推上去的改动有几条（设置页显示）
  Stream<int> watchPendingCount() {
    final count = pendingMutations.seq.count();
    return (selectOnly(pendingMutations)..addColumns([count])).map((row) => row.read(count)!).watchSingle();
  }

  Stream<NoteRow?> watchNote(String id) => (select(notes)..where((t) => t.id.equals(id))).watchSingleOrNull();

  Stream<NoteContentRow?> watchContent(String id) =>
      (select(noteContents)..where((t) => t.noteId.equals(id))).watchSingleOrNull();

  /// 一篇笔记（或一个文件夹）还没推上去的改动：编辑页的保存状态、被拒绝的提示看它
  Stream<List<PendingRow>> watchPendingFor(String entityId) =>
      (select(pendingMutations)..where((t) => t.entityId.equals(entityId))).watch();

  /// 同步状态（推送暂停到什么时候等）
  Stream<SyncStateRow?> watchSyncState() => (select(syncState)..where((t) => t.id.equals(1))).watchSingleOrNull();
}
