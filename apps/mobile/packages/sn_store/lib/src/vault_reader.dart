// 解锁期间私密笔记本的读取（M11，docs/15-mobile-client.md 第 4.2、4.3 节）。
//
// 本地库里的私密表只有密文。解锁之后这里把全部文件夹名称、笔记标题和摘要解开，放在内存里（[VaultIndex]），
// 列表、回收站、文件夹树都在内存里算，结果的类型和普通区的查询一样（FolderRow、NoteItem、TrashItems），界面不用分。
// 正文只在打开那一篇、搜索时解开，用完就丢，不缓存。上锁时整个对象丢掉（Vault Key 和 DEK 由 VaultCipher 清零）。
//
// 解不开的条目（密文坏了、不属于这把 Vault Key）单独列出来，和 Web 一样：文件夹照样在树上，名称是一句说明
// （不然它下面的内容就找不到了），改个名就修好；笔记不进列表，只能彻底删除。
import 'package:sn_crypto/sn_crypto.dart' show DecryptError;
import 'package:sn_crypto/vault_items.dart' as vault_items;

import 'database.dart';
import 'queries.dart';
import 'vault_ops.dart';

/// 正文解不开时 [NoteContentRow.format] 用的写法：笔记页按「解不开」显示，不交给编辑器
const vaultUndecryptableFormat = 'undecryptable';

/// 解不开的条目
class BrokenItem {
  const BrokenItem({required this.id, required this.folder, required this.updatedAt, this.deletedAt});

  final String id;

  /// 文件夹（否则是笔记）
  final bool folder;
  final int updatedAt;
  final int? deletedAt;
}

/// 一次解密得到的全部元数据，含回收站里的
class VaultIndex {
  VaultIndex({required this.folders, required this.notes, required this.broken});

  static final empty = VaultIndex(folders: const [], notes: const {}, broken: const []);

  /// 全部文件夹。解不开的也在，名称是一句说明
  final List<FolderRow> folders;

  /// 全部笔记的标题、摘要等。解不开的不在里面
  final Map<String, NoteItem> notes;

  final List<BrokenItem> broken;

  /// 已删除的文件夹和它们下面的所有文件夹（和普通区查询里的 dead 一样）
  late final Set<String> deadFolders = () {
    final children = <String, List<String>>{};
    for (final folder in folders) {
      if (folder.parentId case final parent?) (children[parent] ??= []).add(folder.id);
    }
    final dead = <String>{};
    final queue = [
      for (final folder in folders)
        if (folder.deletedAt != null) folder.id,
    ];
    while (queue.isNotEmpty) {
      final id = queue.removeLast();
      if (!dead.add(id)) continue;
      queue.addAll(children[id] ?? const []);
    }
    return dead;
  }();

  /// 没进回收站：自己没删，所在的文件夹和它的上级也都没删
  bool alive(NoteItem note) =>
      note.deletedAt == null && (note.folderId == null || !deadFolders.contains(note.folderId));

  /// 某个文件夹里的笔记（[folderId] 为 null 是最外层），规则和 [LibraryQueries.notesIn] 一样：
  /// 置顶的在前；按标题排时不排序、不限数量（由 App 按拼音排）；返回的多于 [limit] 时说明还有更多。
  /// 私密笔记本里没有「最新」，只按文件夹看
  List<NoteItem> notesIn({String? folderId, required NoteOrder order, required int limit}) {
    final items = notes.values.where((note) => note.deletedAt == null && note.folderId == folderId).toList();
    if (order.byTitle) return items;
    final created = order == NoteOrder.createdDesc || order == NoteOrder.createdAsc;
    final descending = order == NoteOrder.updatedDesc || order == NoteOrder.createdDesc;
    items.sort((a, b) {
      if (a.pinned != b.pinned) return a.pinned ? -1 : 1;
      final at = created ? a.createdAt.compareTo(b.createdAt) : a.updatedAt.compareTo(b.updatedAt);
      // 时间一样时：降序按 id 正序，升序按 id 倒序（和索引的读法一样）
      if (at != 0) return descending ? -at : at;
      return descending ? a.id.compareTo(b.id) : b.id.compareTo(a.id);
    });
    return items.take(limit + 1).toList();
  }

  /// 回收站：直接进了回收站的文件夹和笔记，最近删的在前（进了回收站的文件夹里面的东西不单独列）
  TrashItems trash({required int limit}) {
    int byDeleted(int? a, String aId, int? b, String bId) {
      final at = (b ?? 0).compareTo(a ?? 0);
      return at != 0 ? at : aId.compareTo(bId);
    }

    final trashedFolders =
        folders
            .where((folder) => folder.deletedAt != null)
            .where((folder) => folder.parentId == null || !deadFolders.contains(folder.parentId))
            .toList()
          ..sort((a, b) => byDeleted(a.deletedAt, a.id, b.deletedAt, b.id));
    final trashedNotes =
        notes.values
            .where((note) => note.deletedAt != null)
            .where((note) => note.folderId == null || !deadFolders.contains(note.folderId))
            .toList()
          ..sort((a, b) => byDeleted(a.deletedAt, a.id, b.deletedAt, b.id));
    return TrashItems(
      folders: trashedFolders,
      notes: trashedNotes.take(limit).toList(),
      hasMoreNotes: trashedNotes.length > limit,
    );
  }
}

class VaultReader {
  VaultReader(this.db, this.cipher, {required this.brokenFolderName});

  final StoreDatabase db;
  final VaultCipher cipher;

  /// 解不开的文件夹显示的名称
  final String brokenFolderName;

  /// 解过的元数据，按条目 id；密文（或 DEK）变了才重新解。null 是解不开
  final _folders = <String, ({String metaEnc, String wrapped, String? name})>{};
  final _notes = <String, ({String metaEnc, String wrapped, vault_items.NoteMeta? meta})>{};

  String? _folderName(VaultFolderRow row) {
    final cached = _folders[row.id];
    if (cached != null && cached.metaEnc == row.metaEnc && cached.wrapped == row.wrappedDek) return cached.name;
    String? name;
    try {
      name = cipher.folderMeta(row).name;
    } on DecryptError {
      name = null;
    }
    _folders[row.id] = (metaEnc: row.metaEnc, wrapped: row.wrappedDek, name: name);
    return name;
  }

  vault_items.NoteMeta? _noteMeta(VaultNoteRow row) {
    final cached = _notes[row.id];
    if (cached != null && cached.metaEnc == row.metaEnc && cached.wrapped == row.wrappedDek) return cached.meta;
    vault_items.NoteMeta? meta;
    try {
      meta = cipher.noteMeta(row);
    } on DecryptError {
      meta = null;
    }
    _notes[row.id] = (metaEnc: row.metaEnc, wrapped: row.wrappedDek, meta: meta);
    return meta;
  }

  /// 读出并解开全部元数据。没变过的条目用上次解开的
  Future<VaultIndex> read() async {
    final folderRows = await db.select(db.vaultFolders).get();
    final noteRows = await db.select(db.vaultNotes).get();
    final broken = <BrokenItem>[];
    final folders = <FolderRow>[];
    for (final row in folderRows) {
      final name = _folderName(row);
      if (name == null) {
        broken.add(BrokenItem(id: row.id, folder: true, updatedAt: row.updatedAt, deletedAt: row.deletedAt));
      }
      folders.add(_folderRow(row, name ?? brokenFolderName));
    }
    final notes = <String, NoteItem>{};
    for (final row in noteRows) {
      final meta = _noteMeta(row);
      if (meta == null) {
        broken.add(BrokenItem(id: row.id, folder: false, updatedAt: row.updatedAt, deletedAt: row.deletedAt));
        continue;
      }
      notes[row.id] = NoteItem(
        id: row.id,
        folderId: row.folderId,
        title: meta.title,
        excerpt: meta.excerpt,
        format: row.format,
        pinned: row.pinned,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        deletedAt: row.deletedAt,
      );
    }
    // 不在了的条目不留着解开的内容
    final folderIds = {for (final row in folderRows) row.id};
    final noteIds = {for (final row in noteRows) row.id};
    _folders.removeWhere((id, _) => !folderIds.contains(id));
    _notes.removeWhere((id, _) => !noteIds.contains(id));
    broken.sort((a, b) => b.updatedAt.compareTo(a.updatedAt));
    return VaultIndex(folders: folders, notes: notes, broken: broken);
  }

  FolderRow _folderRow(VaultFolderRow row, String name) => FolderRow(
    id: row.id,
    parentId: row.parentId,
    name: name,
    sortKey: row.sortKey,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
    changeSeq: row.changeSeq,
    server: row.server,
    seenGen: row.seenGen,
  );

  /// 解开的一篇笔记的元数据，和普通区的行一样（rid 没有意义）。解不开时为 null
  NoteRow? noteRow(VaultNoteRow row) {
    final meta = _noteMeta(row);
    if (meta == null) return null;
    return NoteRow(
      rid: 0,
      id: row.id,
      folderId: row.folderId,
      title: meta.title,
      excerpt: meta.excerpt,
      format: row.format,
      pinned: row.pinned,
      schemaVersion: row.schemaVersion,
      contentVersion: row.contentVersion,
      contentSize: row.contentSize,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      deletedAt: row.deletedAt,
      changeSeq: row.changeSeq,
      server: row.server,
      seenGen: row.seenGen,
    );
  }

  /// 解开一篇的正文。解不开时 format 是 [vaultUndecryptableFormat]
  NoteContentRow content(VaultNoteRow note, VaultContentRow row) {
    vault_items.NoteContent? plain;
    try {
      plain = cipher.content(note, row);
    } on DecryptError {
      plain = null;
    }
    return NoteContentRow(
      noteId: row.noteId,
      format: plain == null ? vaultUndecryptableFormat : plain.format,
      doc: plain?.docJson,
      markdown: plain?.markdown ?? '',
      schemaVersion: row.schemaVersion,
      baseVersion: row.baseVersion,
      attachmentIds: row.attachmentIds,
    );
  }

  Future<FolderRow?> folderById(String id) async {
    final row = await db.vaultFolderById(id);
    return row == null ? null : _folderRow(row, _folderName(row) ?? brokenFolderName);
  }

  Future<NoteRow?> noteById(String id) async {
    final row = await db.vaultNoteById(id);
    return row == null ? null : noteRow(row);
  }

  /// 一篇笔记的元数据，库里有变化就重新解
  Stream<NoteRow?> watchNote(String id) =>
      (db.select(db.vaultNotes)..where((t) => t.id.equals(id))).watchSingleOrNull().map((row) {
        return row == null ? null : noteRow(row);
      });

  /// 一篇笔记的正文，库里有变化就重新解
  Stream<NoteContentRow?> watchContent(String id) =>
      (db.select(db.vaultContents)..where((t) => t.noteId.equals(id))).watchSingleOrNull().asyncMap((row) async {
        if (row == null) return null;
        final note = await db.vaultNoteById(id);
        return note == null ? null : content(note, row);
      });

  /// 搜标题和正文（不分大小写），最近编辑的在前，最多 [limit] 篇（多给一篇，知道还有没有）。
  /// 正文逐篇解开、比完就丢；还没下载正文的只搜得到标题
  Future<List<NoteItem>> search(VaultIndex index, String keyword, {required int limit}) async {
    final needle = keyword.trim().toLowerCase();
    if (needle.isEmpty) return const [];
    final candidates = index.notes.values.where(index.alive).toList()
      ..sort((a, b) {
        final at = b.updatedAt.compareTo(a.updatedAt);
        return at != 0 ? at : a.id.compareTo(b.id);
      });
    final out = <NoteItem>[];
    for (final item in candidates) {
      if (out.length > limit) break;
      if (item.title.toLowerCase().contains(needle)) {
        out.add(item);
        continue;
      }
      final note = await db.vaultNoteById(item.id);
      final row = await db.vaultContentById(item.id);
      if (note == null || row == null) continue;
      final body = content(note, row);
      if (body.format != vaultUndecryptableFormat && body.markdown.toLowerCase().contains(needle)) out.add(item);
    }
    return out;
  }
}
