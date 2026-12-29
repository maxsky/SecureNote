// 本地写入和同步引擎共用的库操作：待推送队列、把服务端的状态合进本地、删除和另存。
// 这些方法都假定调用方已经在事务里（[StoreOps.write]）。
import 'dart:async';
import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:sqlite3/sqlite3.dart' show SqliteException;

import 'database.dart';
import 'ids.dart';
import 'records.dart';

extension StoreOps on StoreDatabase {
  /// 在事务里执行。另一个连接（后台同步）正在写、本连接的快照过期时，SQLite 报 BUSY，整个事务重来几次。
  Future<T> write<T>(Future<T> Function() action) async {
    for (var attempt = 0; ; attempt++) {
      try {
        return await transaction(action);
      } on SqliteException catch (error) {
        // 5 = SQLITE_BUSY，517 = SQLITE_BUSY_SNAPSHOT
        final busy = error.resultCode == 5 || error.extendedResultCode == 517;
        if (!busy || attempt >= 5) rethrow;
        await Future<void>.delayed(Duration(milliseconds: 50 * (attempt + 1)));
      }
    }
  }

  Future<FolderRow?> folderById(String id) => (select(folders)..where((t) => t.id.equals(id))).getSingleOrNull();

  Future<NoteRow?> noteById(String id) => (select(notes)..where((t) => t.id.equals(id))).getSingleOrNull();

  Future<NoteContentRow?> contentById(String id) =>
      (select(noteContents)..where((t) => t.noteId.equals(id))).getSingleOrNull();

  /// 这条数据在队列里的变更，按推送顺序
  Future<List<PendingRow>> pendingFor(String entityId) =>
      (select(pendingMutations)
            ..where((t) => t.entityId.equals(entityId))
            ..orderBy([(t) => OrderingTerm.asc(t.seq)]))
          .get();

  Future<void> dropPending(String entityId, {bool unsentOnly = false}) => (delete(
    pendingMutations,
  )..where((t) => unsentOnly ? t.entityId.equals(entityId) & t.wire.isNull() : t.entityId.equals(entityId))).go();

  /// 把一个本地改动排进待推送队列。还没发出去的同类变更能合并的就合并（docs/09-sync-protocol.md 第 11 节）：
  /// - 新建还没发出去：之后的改名、移动、改正文都不用另排，新建发出时读的就是最新的样子；
  /// - 改正文还没发出去：再改也不另排，发出时读最新的正文；
  /// - 改名、移动、置顶：队列里这条数据的最后一个变更是还没发出去的同类变更时，把字段并进去。
  /// 已经发出去的变更不能再动：重试要原样再发（第 5.3 节）。
  Future<void> enqueue({
    required String entity,
    required String entityId,
    required String type,
    List<String>? fields,
    required int now,
    String scope = 'normal',
  }) async {
    var pending = await pendingFor(entityId);
    // 被拒绝、等着用户修改的：用户又改了，重新推（被拒绝的变更服务端没有执行，换个变更 id 重新定内容）
    if (pending.any((row) => row.rejectedCode != null)) {
      for (final row in pending.where((row) => row.rejectedCode != null)) {
        await (update(pendingMutations)..where((t) => t.seq.equals(row.seq))).write(
          PendingMutationsCompanion(
            mutationId: Value(newMutationId()),
            rejectedCode: const Value(null),
            lastError: const Value(null),
            retryAt: const Value(null),
          ),
        );
      }
      await markNoticesSeen(entityId);
      pending = await pendingFor(entityId);
    }
    final unsent = pending.where((row) => row.wire == null).toList();
    final unsentCreate = unsent.any(
      (row) =>
          row.type == MutationKind.noteCreate ||
          (row.type == MutationKind.folderPut && decodeFields(row.fields).contains(createAll)),
    );
    switch (type) {
      case MutationKind.folderPut || MutationKind.notePutMeta:
        if (unsentCreate) return;
        final last = pending.isEmpty ? null : pending.last;
        if (last != null && last.wire == null && last.type == type) {
          final merged = {...decodeFields(last.fields), ...?fields}.toList()..sort();
          await (update(
            pendingMutations,
          )..where((t) => t.seq.equals(last.seq))).write(PendingMutationsCompanion(fields: Value(jsonEncode(merged))));
          return;
        }
      case MutationKind.notePutContent:
        if (unsentCreate || unsent.any((row) => row.type == MutationKind.notePutContent)) return;
    }
    await into(pendingMutations).insert(
      PendingMutationsCompanion.insert(
        mutationId: newMutationId(),
        scope: Value(scope),
        entity: entity,
        entityId: entityId,
        type: type,
        fields: Value(fields == null ? null : jsonEncode(fields)),
        createdAt: now,
      ),
    );
  }

  /// 服务端给出的文件夹（拉取、推送的结果、被拒绝后恢复）合进本地：服务端的状态加上队列里还没推上去的字段。
  Future<void> applyServerFolder(Map<String, Object?> json, {int? seenGen}) async {
    final id = json['id'] as String;
    final pending = await pendingFor(id);
    // 本地已经彻底删除、正等着推上去：不让它回来
    if (pending.any((row) => MutationKind.isPurge(row.type))) return;
    final existing = await folderById(id);
    final merged = overlay(json, existing == null ? null : folderToMap(existing), localFieldsOf(pending));
    await into(folders).insertOnConflictUpdate(folderCompanion(merged, server: jsonEncode(json), seenGen: seenGen));
  }

  /// 服务端给出的笔记元数据合进本地。返回 true 表示「本地正在改正文的笔记在别处进了回收站」，要告诉用户。
  Future<bool> applyServerNote(Map<String, Object?> json, {int? seenGen}) async {
    final id = json['id'] as String;
    final pending = await pendingFor(id);
    if (pending.any((row) => MutationKind.isPurge(row.type))) return false;
    final existing = await noteById(id);
    final local = localFieldsOf(pending);
    final merged = overlay(json, existing == null ? null : noteToMap(existing), local);
    final companion = noteCompanion(merged, server: jsonEncode(json), seenGen: seenGen);
    await into(notes).insert(companion, onConflict: DoUpdate((_) => companion, target: [notes.id]));
    return existing != null &&
        existing.deletedAt == null &&
        json['deleted_at'] != null &&
        !local.contains('deleted_at') &&
        pending.any((row) => MutationKind.carriesContent(row.type));
  }

  /// 按 `server` 列和队列里剩下的变更重新算出本地的样子（推送被拒绝、冲突之后）。本地新建的没有 `server`，不动。
  Future<void> recomputeFolder(String id) async {
    final row = await folderById(id);
    if (row?.server case final server?) await applyServerFolder(jsonDecode(server) as Map<String, Object?>);
  }

  Future<void> recomputeNote(String id) async {
    final row = await noteById(id);
    if (row?.server case final server?) await applyServerNote(jsonDecode(server) as Map<String, Object?>);
  }

  /// 从本地删掉一个文件夹。它下面的文件夹和笔记先放到根下：它们在服务端的状态由之后的拉取对齐。
  Future<void> removeFolderLocally(String id) async {
    await dropPending(id);
    await (update(folders)..where((t) => t.parentId.equals(id))).write(const FoldersCompanion(parentId: Value(null)));
    await (update(notes)..where((t) => t.folderId.equals(id))).write(const NotesCompanion(folderId: Value(null)));
    await (delete(folders)..where((t) => t.id.equals(id))).go();
  }

  Future<void> removeNoteLocally(String id) async {
    await dropPending(id);
    await (delete(noteContents)..where((t) => t.noteId.equals(id))).go();
    await (delete(notes)..where((t) => t.id.equals(id))).go();
  }

  /// 文件夹在本地能放东西：存在，它和它的祖先都不在回收站里
  Future<bool> folderUsable(String? id) async {
    var current = id;
    final seen = <String>{};
    while (current != null && seen.add(current)) {
      final row = await folderById(current);
      if (row == null || row.deletedAt != null) return false;
      current = row.parentId;
    }
    return true;
  }

  /// 用本地的正文另建一篇笔记并排进队列，返回新笔记的 id。冲突副本、另存为新笔记用。
  Future<String> copyNoteAsNew(NoteRow note, NoteContentRow content, {required String title, required int now}) async {
    final id = uuidv7(now);
    final folderId = await folderUsable(note.folderId) ? note.folderId : null;
    await into(notes).insert(
      NotesCompanion.insert(
        id: id,
        folderId: Value(folderId),
        title: title,
        excerpt: note.excerpt,
        format: content.format,
        pinned: false,
        schemaVersion: content.schemaVersion,
        contentSize: Value(contentSizeOf(content.format, content.doc, content.markdown)),
        createdAt: now,
        updatedAt: now,
      ),
    );
    await into(noteContents).insert(
      NoteContentsCompanion.insert(
        noteId: id,
        format: content.format,
        doc: Value(content.doc),
        markdown: content.markdown,
        schemaVersion: content.schemaVersion,
        baseVersion: 0,
        attachmentIds: Value(content.attachmentIds),
      ),
    );
    await enqueue(entity: 'note', entityId: id, type: MutationKind.noteCreate, fields: const [createAll], now: now);
    return id;
  }

  Future<void> addNotice(
    String kind, {
    String entity = 'note',
    String? entityId,
    required String title,
    String? code,
    required int now,
    String scope = 'normal',
  }) => into(syncNotices).insert(
    SyncNoticesCompanion.insert(
      kind: kind,
      entity: Value(entity),
      scope: Value(scope),
      entityId: Value(entityId),
      title: title,
      code: Value(code),
      createdAt: now,
    ),
  );

  Future<void> markNoticesSeen(String entityId) => (update(
    syncNotices,
  )..where((t) => t.entityId.equals(entityId))).write(const SyncNoticesCompanion(seen: Value(true)));
}
