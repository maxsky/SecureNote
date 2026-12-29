// 本地写入：界面上的每个操作先写进本地库，再排进待推送队列，两步在同一个事务里（离线可写，docs/15-mobile-client.md 第 1 节）。
// 推送由同步引擎负责（sync_engine.dart）。
import 'dart:convert';

import 'package:drift/drift.dart';

import 'database.dart';
import 'ids.dart';
import 'library_writer.dart';
import 'ops.dart';
import 'records.dart';
import 'sort_key.dart';

/// 一份正文：编辑器交出来的内容（docs/15-mobile-client.md 第 5 节）
class NoteBody {
  const NoteBody({
    required this.format,
    this.doc,
    required this.markdown,
    this.excerpt = '',
    required this.schemaVersion,
    this.attachmentIds,
  });

  /// 空的 Markdown 笔记
  const NoteBody.emptyMarkdown() : this(format: 'markdown', markdown: '', schemaVersion: 0);

  /// `rich` 或 `markdown`
  final String format;

  /// 富文本笔记的 JSON；Markdown 笔记为 null
  final String? doc;

  /// 富文本笔记派生的 Markdown，或 Markdown 笔记的源码
  final String markdown;
  final String excerpt;
  final int schemaVersion;

  /// 正文引用的附件；null 表示不改服务端记着的引用
  final List<String>? attachmentIds;
}

class LocalLibrary implements LibraryWriter {
  LocalLibrary(this.db, {int Function()? clock, this.onChange})
    : _clock = clock ?? (() => DateTime.now().millisecondsSinceEpoch);

  @override
  final StoreDatabase db;
  final int Function() _clock;

  /// 每次写入之后调用：App 据此安排一次推送
  final void Function()? onChange;

  Future<T> _write<T>(Future<T> Function(int now) action, {bool notify = true}) async {
    final result = await db.write(() => action(_clock()));
    if (notify) onChange?.call();
    return result;
  }

  Future<void> _enqueue(String entity, String id, String type, int now, [List<String>? fields]) =>
      db.enqueue(entity: entity, entityId: id, type: type, fields: fields, now: now);

  // ---------------------------------------------------------------- 文件夹

  /// 新建文件夹，排在同级的最后。返回新文件夹的 id。
  @override
  Future<String> createFolder({required String name, String? parentId}) =>
      _write((now) => _insertFolder(now, name: name, parentId: parentId, createdAt: now, updatedAt: now));

  /// 移动过来的文件夹：带着原来的时间（docs/09-sync-protocol.md 第 9 节）
  @override
  Future<String> importFolder({
    String? id,
    required String name,
    String? parentId,
    String? sortKey,
    required int createdAt,
    required int updatedAt,
  }) => _write(
    (now) => _insertFolder(
      now,
      givenId: id,
      name: name,
      parentId: parentId,
      sortKey: sortKey,
      createdAt: createdAt,
      updatedAt: updatedAt,
    ),
    notify: false,
  );

  Future<String> _insertFolder(
    int now, {
    String? givenId,
    required String name,
    String? parentId,
    String? sortKey,
    required int createdAt,
    required int updatedAt,
  }) async {
    final key =
        sortKey ??
        keyBetween(
          await (db.selectOnly(db.folders)
                ..addColumns([db.folders.sortKey.max()])
                ..where(parentId == null ? db.folders.parentId.isNull() : db.folders.parentId.equals(parentId)))
              .map((row) => row.read(db.folders.sortKey.max()))
              .getSingle(),
          null,
        );
    final id = givenId ?? uuidv7(now);
    await db
        .into(db.folders)
        .insert(
          FoldersCompanion.insert(
            id: id,
            parentId: Value(parentId),
            name: name,
            sortKey: key,
            createdAt: createdAt,
            updatedAt: updatedAt,
          ),
        );
    await _enqueue('folder', id, MutationKind.folderPut, now, const [createAll]);
    return id;
  }

  @override
  Future<void> renameFolder(String id, String name) => _write((now) async {
    await (db.update(
      db.folders,
    )..where((t) => t.id.equals(id))).write(FoldersCompanion(name: Value(name), updatedAt: Value(now)));
    await _enqueue('folder', id, MutationKind.folderPut, now, const ['name']);
  });

  /// 移到 [parentId] 下（null 是根），排序键是 [sortKey]（用 [keyBetween] 按目标位置的前后两个算出来）。
  @override
  Future<void> moveFolder(String id, {required String? parentId, required String sortKey}) => _write((now) async {
    await (db.update(db.folders)..where((t) => t.id.equals(id))).write(
      FoldersCompanion(parentId: Value(parentId), sortKey: Value(sortKey), updatedAt: Value(now)),
    );
    await _enqueue('folder', id, MutationKind.folderPut, now, const ['parent_id', 'sort_key']);
  });

  @override
  Future<void> deleteFolder(String id) => _write((now) async {
    await (db.update(db.folders)..where((t) => t.id.equals(id))).write(FoldersCompanion(deletedAt: Value(now)));
    await _enqueue('folder', id, MutationKind.folderDelete, now);
  });

  /// 移出回收站。原来所在的文件夹已经不能用时放到根下（和服务端一样）。
  @override
  Future<void> restoreFolder(String id) => _write((now) async {
    final row = await db.folderById(id);
    if (row == null) return;
    final usable = row.parentId == null || await db.folderUsable(row.parentId);
    await (db.update(db.folders)..where((t) => t.id.equals(id))).write(
      FoldersCompanion(deletedAt: const Value(null), parentId: usable ? const Value.absent() : const Value(null)),
    );
    await _enqueue('folder', id, MutationKind.folderRestore, now);
  });

  /// 彻底删除文件夹和它下面的一切。本地马上删掉；服务端那边推一个 folder.purge。
  @override
  Future<void> purgeFolder(String id) => _write((now) async {
    final root = await db.folderById(id);
    if (root == null) return;
    final folderIds = <String>[id];
    for (var i = 0; i < folderIds.length; i++) {
      final children = await (db.select(db.folders)..where((t) => t.parentId.equals(folderIds[i]))).get();
      folderIds.addAll(children.map((child) => child.id));
    }
    final noteRows = await (db.select(db.notes)..where((t) => t.folderId.isIn(folderIds))).get();
    for (final note in noteRows) {
      await db.dropPending(note.id, unsentOnly: true);
      await (db.delete(db.noteContents)..where((t) => t.noteId.equals(note.id))).go();
      await (db.delete(db.notes)..where((t) => t.id.equals(note.id))).go();
    }
    for (final folderId in folderIds) {
      await db.dropPending(folderId, unsentOnly: true);
      await (db.delete(db.folders)..where((t) => t.id.equals(folderId))).go();
    }
    // 只在本地有过、从没推上去的：服务端那边什么都不用做
    final sent = (await db.pendingFor(id)).isNotEmpty;
    if (root.server != null || sent) await _enqueue('folder', id, MutationKind.folderPurge, now);
  });

  // ---------------------------------------------------------------- 笔记

  /// 新建笔记，返回新笔记的 id。[id] 见 [LibraryWriter.createNote]。
  @override
  Future<String> createNote({
    String? id,
    String? folderId,
    String title = '',
    NoteBody body = const NoteBody.emptyMarkdown(),
  }) => _write(
    (now) => _insertNote(
      now,
      givenId: id,
      folderId: folderId,
      title: title,
      pinned: false,
      body: body,
      createdAt: now,
      updatedAt: now,
    ),
  );

  /// 移动过来的笔记：带着原来的标题、置顶和时间（docs/09-sync-protocol.md 第 9 节）
  @override
  Future<String> importNote({
    String? id,
    String? folderId,
    required String title,
    required bool pinned,
    required NoteBody body,
    required int createdAt,
    required int updatedAt,
  }) => _write(
    (now) => _insertNote(
      now,
      givenId: id,
      folderId: folderId,
      title: title,
      pinned: pinned,
      body: body,
      createdAt: createdAt,
      updatedAt: updatedAt,
    ),
    notify: false,
  );

  Future<String> _insertNote(
    int now, {
    String? givenId,
    String? folderId,
    required String title,
    required bool pinned,
    required NoteBody body,
    required int createdAt,
    required int updatedAt,
  }) async {
    final id = givenId ?? uuidv7(now);
    await db
        .into(db.notes)
        .insert(
          NotesCompanion.insert(
            id: id,
            folderId: Value(folderId),
            title: title,
            excerpt: body.excerpt,
            format: body.format,
            pinned: pinned,
            schemaVersion: body.schemaVersion,
            contentSize: Value(contentSizeOf(body.format, body.doc, body.markdown)),
            createdAt: createdAt,
            updatedAt: updatedAt,
          ),
        );
    await db.into(db.noteContents).insert(_contentCompanion(id, body, baseVersion: 0));
    await _enqueue('note', id, MutationKind.noteCreate, now, const [createAll]);
    return id;
  }

  @override
  Future<void> dropImported(String id, {required bool folder}) =>
      _write((now) => folder ? db.removeFolderLocally(id) : db.removeNoteLocally(id), notify: false);

  /// 改标题、移动、置顶。改标题算编辑，更新编辑时间；移动和置顶不算（和服务端一样）。
  @override
  Future<void> updateNote(String id, {String? title, Value<String?> folderId = const Value.absent(), bool? pinned}) =>
      _write((now) async {
        final fields = <String>[
          if (title != null) ...['title', 'updated_at'],
          if (folderId.present) 'folder_id',
          if (pinned != null) 'pinned',
        ];
        if (fields.isEmpty) return;
        await (db.update(db.notes)..where((t) => t.id.equals(id))).write(
          NotesCompanion(
            title: title == null ? const Value.absent() : Value(title),
            updatedAt: title == null ? const Value.absent() : Value(now),
            folderId: folderId,
            pinned: pinned == null ? const Value.absent() : Value(pinned),
          ),
        );
        await _enqueue('note', id, MutationKind.notePutMeta, now, fields);
      });

  /// 保存正文。正文还没下载下来时不能改（界面不让进编辑），这里抛 [StateError]。
  /// [notify] 为 false 时不调用 [onChange]：编辑页边写边存，什么时候推由它自己定（停下 4 秒或者满 30 秒）。
  @override
  Future<void> saveContent(String id, NoteBody body, {bool notify = true}) => _write((now) async {
    final current = await db.contentById(id);
    if (current == null) throw StateError('content of $id is not available locally');
    await (db.update(
      db.noteContents,
    )..where((t) => t.noteId.equals(id))).write(_contentCompanion(id, body, baseVersion: current.baseVersion));
    await (db.update(db.notes)..where((t) => t.id.equals(id))).write(
      NotesCompanion(
        format: Value(body.format),
        schemaVersion: Value(body.schemaVersion),
        excerpt: Value(body.excerpt),
        contentSize: Value(contentSizeOf(body.format, body.doc, body.markdown)),
        updatedAt: Value(now),
      ),
    );
    await _enqueue('note', id, MutationKind.notePutContent, now);
  }, notify: notify);

  @override
  Future<void> deleteNote(String id) => _write((now) async {
    await (db.update(db.notes)..where((t) => t.id.equals(id))).write(NotesCompanion(deletedAt: Value(now)));
    await _enqueue('note', id, MutationKind.noteDelete, now);
  });

  /// 移出回收站。原来所在的文件夹已经不能用时放到根下（和服务端一样）。
  @override
  Future<void> restoreNote(String id) => _write((now) async {
    final row = await db.noteById(id);
    if (row == null) return;
    final usable = row.folderId == null || await db.folderUsable(row.folderId);
    await (db.update(db.notes)..where((t) => t.id.equals(id))).write(
      NotesCompanion(deletedAt: const Value(null), folderId: usable ? const Value.absent() : const Value(null)),
    );
    await _enqueue('note', id, MutationKind.noteRestore, now);
  });

  /// 彻底删除笔记。本地马上删掉；服务端那边推一个 note.purge（[secure]：带「安全清除」）。
  @override
  Future<void> purgeNote(String id, {bool secure = false}) => _write((now) async {
    final row = await db.noteById(id);
    if (row == null) return;
    await db.dropPending(id, unsentOnly: true);
    await (db.delete(db.noteContents)..where((t) => t.noteId.equals(id))).go();
    await (db.delete(db.notes)..where((t) => t.id.equals(id))).go();
    final sent = (await db.pendingFor(id)).isNotEmpty;
    if (row.server != null || sent) {
      await _enqueue('note', id, MutationKind.notePurge, now, secure ? const [secureField] : null);
    }
  });

  // ---------------------------------------------------------------- 被拒绝的改动

  /// 被服务端拒绝、等着用户修改的改动（标题、正文超长等）。界面据此提示「修改后再保存」；
  /// 用户再改一次（任何写入）就重新推。
  Stream<List<PendingRow>> watchRejected() =>
      (db.select(db.pendingMutations)..where((t) => t.rejectedCode.isNotNull())).watch();

  /// 用户放弃被拒绝的改动：恢复成服务端的样子。从没推上去的新建条目这时才从本地删掉；
  /// 正文被拒绝的，等下次同步重新下载服务端的正文。
  @override
  Future<void> discardRejected(String entityId) => _write((now) async {
    final rejected = (await db.pendingFor(entityId)).where((row) => row.rejectedCode != null).toList();
    if (rejected.isEmpty) return;
    for (final row in rejected) {
      await (db.delete(db.pendingMutations)..where((t) => t.seq.equals(row.seq))).go();
    }
    await db.markNoticesSeen(entityId);
    if (rejected.first.entity == 'folder') {
      final folder = await db.folderById(entityId);
      if (folder != null && folder.server == null) {
        await db.removeFolderLocally(entityId);
      } else {
        await db.recomputeFolder(entityId);
      }
      return;
    }
    final note = await db.noteById(entityId);
    if (note != null && note.server == null) {
      await db.removeNoteLocally(entityId);
      return;
    }
    if (rejected.any((row) => row.type == MutationKind.notePutContent)) {
      await (db.update(
        db.noteContents,
      )..where((t) => t.noteId.equals(entityId))).write(const NoteContentsCompanion(baseVersion: Value(-1)));
    }
    await db.recomputeNote(entityId);
  });

  NoteContentsCompanion _contentCompanion(String id, NoteBody body, {required int baseVersion}) =>
      NoteContentsCompanion.insert(
        noteId: id,
        format: body.format,
        doc: Value(body.format == 'rich' ? body.doc : null),
        markdown: body.markdown,
        schemaVersion: body.schemaVersion,
        baseVersion: baseVersion,
        attachmentIds: Value(body.attachmentIds == null ? null : jsonEncode(body.attachmentIds)),
      );
}
