// 同步引擎的两个「边」：普通流和私密流（M11）各自的表、请求内容、服务端结果怎么落到本地。
// 流程（分页、批次、重试、全量重同步的步骤）在 sync_engine.dart，两边共用。
part of 'sync_engine.dart';

abstract class _Side {
  _Side(this.engine);

  final SyncEngine engine;
  StoreDatabase get db => engine.db;
  int get now => engine._clock();

  SyncScope get scope;

  /// 待推送队列、同步通知里的 scope 列
  String get scopeName;

  /// 服务端这条流的最新序号；私密流在服务端没有解锁时为 null
  int? headOf(SyncHead head);
  _Position positionOf(SyncStateRow state);
  SyncStateCompanion moveTo({
    Value<int> cursor = const Value.absent(),
    Value<int?> epoch = const Value.absent(),
    Value<int?> resyncGen = const Value.absent(),
  });

  /// 拉到的一页写进本地，返回条数
  Future<int> applyPage(SyncChanges page, int? gen);

  /// 按本地现在的样子定下变更的请求内容；本地已经没有这条数据时返回 null
  Future<Map<String, Object?>?> freeze(PendingRow row);

  /// ok、adjusted：以服务端给出的为准，再叠上队列里剩下的改动
  Future<void> accepted(_Outgoing item, MutationResult result);

  /// 正文的基准版本过期了。返回 true 表示生成了冲突副本
  Future<bool> conflict(_Outgoing item, MutationResult result);

  /// 服务端已经没有这条数据了。返回 true 表示本地的改动另存成了新笔记（要告诉用户）
  Future<bool> gone(_Outgoing item);

  /// 同步通知里记的标题
  Future<String> noticeTitle(PendingRow row);

  Future<List<String>> staleContentIds();

  /// 全量重同步之后：没有本地修改的正文都要重新下载。数据库被恢复到过去之后，版本号比不出新旧
  Future<void> markContentsStale();

  /// 下载到的正文写进本地，返回写了几篇
  Future<int> storeContents(SyncContents page);

  Future<List<String>> dirtyContentIds(int gen);

  /// 全量重同步时比较本地改过的正文和服务端的，返回生成了几个冲突副本
  Future<int> settleAfterResync(SyncContents page);
  Future<void> finishResyncGone(int gen, int now);

  Future<void> notice(String kind, {String entity = 'note', String? entityId, required String title}) =>
      db.addNotice(kind, entity: entity, entityId: entityId, title: title, now: now, scope: scopeName);

  /// 推送时在本地没有、拉取时也该下载正文的笔记：有本地正文修改的不下载（不覆盖）
  Future<List<String>> _staleIds(String notes, String contents) => db
      .customSelect(
        'SELECT n.id FROM $notes n LEFT JOIN $contents c ON c.note_id = n.id '
        'WHERE n.content_version > 0 AND (c.note_id IS NULL OR c.base_version < n.content_version) '
        'AND NOT EXISTS (SELECT 1 FROM pending_mutations p WHERE p.entity_id = n.id AND p.type IN (?, ?)) '
        'ORDER BY n.updated_at DESC',
        variables: [Variable.withString(MutationKind.noteCreate), Variable.withString(MutationKind.notePutContent)],
      )
      .map((row) => row.read<String>('id'))
      .get();

  Future<List<String>> _dirtyIds(String notes, int gen) => db
      .customSelect(
        'SELECT DISTINCT n.id FROM $notes n JOIN pending_mutations p ON p.entity_id = n.id '
        'WHERE p.type = ? AND n.server IS NOT NULL AND n.seen_gen = ?',
        variables: [Variable.withString(MutationKind.notePutContent), Variable.withInt(gen)],
      )
      .map((row) => row.read<String>('id'))
      .get();

  /// 没有本地修改的正文都标成落后的（基准版本记成 0），等着重新下载。
  /// 下载之前照样能看；这时接着写的，推送时得到冲突，另存成副本
  Future<void> _markStale(String contents, TableInfo<Table, Object?> table) => db.customUpdate(
    'UPDATE $contents SET base_version = 0 WHERE base_version > 0 '
    'AND NOT EXISTS (SELECT 1 FROM pending_mutations p WHERE p.entity_id = note_id AND p.type IN (?, ?))',
    variables: [Variable.withString(MutationKind.noteCreate), Variable.withString(MutationKind.notePutContent)],
    updates: {table},
  );

  Future<bool> _hasLocalContent(String noteId) async =>
      (await db.pendingFor(noteId)).any((row) => MutationKind.carriesContent(row.type));

  Future<void> _dropUnsentContent(String noteId) => (db.delete(
    db.pendingMutations,
  )..where((t) => t.entityId.equals(noteId) & t.type.equals(MutationKind.notePutContent) & t.wire.isNull())).go();

  Future<void> _dropContentPending(String noteId) => (db.delete(
    db.pendingMutations,
  )..where((t) => t.entityId.equals(noteId) & t.type.equals(MutationKind.notePutContent))).go();

  Future<void> _requeueAsNew(String entity, String id, String type) async {
    await db.dropPending(id);
    await db.enqueue(entity: entity, entityId: id, type: type, fields: const [createAll], now: now, scope: scopeName);
  }
}

// ---------------------------------------------------------------- 普通流

class _NormalSide extends _Side {
  _NormalSide(super.engine);

  @override
  SyncScope get scope => SyncScope.normal;

  @override
  String get scopeName => 'normal';

  @override
  int? headOf(SyncHead head) => head.normal;

  @override
  _Position positionOf(SyncStateRow state) =>
      _Position(epoch: state.epoch, cursor: state.cursor, resyncGen: state.resyncGen);

  @override
  SyncStateCompanion moveTo({
    Value<int> cursor = const Value.absent(),
    Value<int?> epoch = const Value.absent(),
    Value<int?> resyncGen = const Value.absent(),
  }) => SyncStateCompanion(cursor: cursor, epoch: epoch, resyncGen: resyncGen);

  @override
  Future<int> applyPage(SyncChanges page, int? gen) async {
    final trashed = <({String id, String title})>[];
    for (final folder in page.folders) {
      await db.applyServerFolder(folder.toJson(), seenGen: gen);
    }
    for (final note in page.notes) {
      if (await db.applyServerNote(note.toJson(), seenGen: gen)) trashed.add((id: note.id, title: note.title));
    }
    for (final attachment in page.attachments) {
      await db.into(db.attachments).insertOnConflictUpdate(attachmentCompanionOf(attachment, gen: gen));
    }
    for (final deleted in page.deleted) {
      await _applyDeleted(deleted);
    }
    for (final note in trashed) {
      await notice(NoticeKind.trashedElsewhere, entityId: note.id, title: note.title);
    }
    return page.folders.length + page.notes.length + page.attachments.length + page.deleted.length;
  }

  /// 服务端物理删除了的条目（墓碑）
  Future<void> _applyDeleted(SyncDeleted deleted) async {
    switch (deleted.type) {
      case SyncDeletedTypeKnown(value: SyncDeletedTypeValue.folder):
        await db.removeFolderLocally(deleted.id);
      case SyncDeletedTypeKnown(value: SyncDeletedTypeValue.note):
        // 本地有没推上去的正文：先留着，推送时得到 gone，再另存成新笔记
        if (await _hasLocalContent(deleted.id)) return;
        await db.removeNoteLocally(deleted.id);
      case SyncDeletedTypeKnown(value: SyncDeletedTypeValue.attachment):
        await (db.delete(db.attachments)..where((t) => t.id.equals(deleted.id))).go();
      default:
        break;
    }
  }

  @override
  Future<Map<String, Object?>?> freeze(PendingRow row) async {
    final base = <String, Object?>{'mutation_id': row.mutationId, 'type': row.type, 'id': row.entityId};
    switch (row.type) {
      case MutationKind.folderPut:
        final folder = await db.folderById(row.entityId);
        if (folder == null) return null;
        final fields = decodeFields(row.fields);
        final all = fields.contains(createAll) || folder.server == null;
        return {
          ...base,
          if (all || fields.contains('name')) 'name': folder.name,
          if (all || fields.contains('parent_id')) 'parent_id': folder.parentId,
          if (all || fields.contains('sort_key')) 'sort_key': folder.sortKey,
          if (all) 'created_at': folder.createdAt,
          'updated_at': folder.updatedAt,
        };
      case MutationKind.noteCreate:
        final note = await db.noteById(row.entityId);
        final content = await db.contentById(row.entityId);
        if (note == null || content == null) return null;
        return {
          ...base,
          'folder_id': note.folderId,
          'title': note.title,
          'pinned': note.pinned,
          ..._contentWire(content, note),
          'created_at': note.createdAt,
          'updated_at': note.updatedAt,
        };
      case MutationKind.notePutMeta:
        final note = await db.noteById(row.entityId);
        if (note == null) return null;
        final fields = decodeFields(row.fields);
        return {
          ...base,
          if (fields.contains('title')) 'title': note.title,
          if (fields.contains('folder_id')) 'folder_id': note.folderId,
          if (fields.contains('pinned')) 'pinned': note.pinned,
          if (fields.contains('updated_at')) 'updated_at': note.updatedAt,
        };
      case MutationKind.notePutContent:
        final note = await db.noteById(row.entityId);
        final content = await db.contentById(row.entityId);
        if (note == null || content == null) return null;
        return {
          ...base,
          'base_content_version': content.baseVersion,
          ..._contentWire(content, note),
          'updated_at': note.updatedAt,
        };
      case MutationKind.notePurge:
        // 移到私密笔记本之后删原来的那份：带「安全清除」（第 9.1 节）
        return {...base, if (decodeFields(row.fields).contains(secureField)) 'secure': true};
      default:
        // 进出回收站：只要 id
        return base;
    }
  }

  Map<String, Object?> _contentWire(NoteContentRow content, NoteRow note) => {
    'format': content.format,
    if (content.format == 'rich') 'doc': content.doc,
    'markdown': content.markdown,
    'excerpt': note.excerpt,
    'schema_version': content.schemaVersion,
    if (content.attachmentIds case final ids?) 'attachment_ids': jsonDecode(ids),
  };

  @override
  Future<void> accepted(_Outgoing item, MutationResult result) async {
    final row = item.row;
    if (result.folder case final folder?) {
      await db.applyServerFolder(folder.toJson());
      return;
    }
    if (row.entity != 'note' || MutationKind.isPurge(row.type)) return;
    if (result.note case final note?) {
      await db.applyServerNote(note.toJson());
    } else if (row.type == MutationKind.notePutContent) {
      // 保存正文成功时不带元数据：把这次发上去的部分记进服务端的状态
      final existing = await db.noteById(row.entityId);
      if (existing?.server case final server?) {
        final wire = item.wire;
        final snapshot = {
          ...jsonDecode(server) as Map<String, Object?>,
          'format': wire['format'],
          'schema_version': wire['schema_version'],
          'excerpt': wire['excerpt'],
          'updated_at': wire['updated_at'],
          'content_size': contentSizeOf(wire['format'] as String, wire['doc'] as String?, wire['markdown'] as String),
          'content_version': ?result.contentVersion,
          'change_seq': ?result.changeSeq,
        };
        await db.applyServerNote(snapshot);
      }
    }
    // 本地正文基于的版本：新建的是 1（这份正文就是第 1 版）；保存正文的是服务端给的新版本号
    final version = switch (row.type) {
      MutationKind.noteCreate => 1,
      MutationKind.notePutContent => result.contentVersion ?? result.note?.contentVersion,
      _ => null,
    };
    if (version != null) {
      await (db.update(
        db.noteContents,
      )..where((t) => t.noteId.equals(row.entityId))).write(NoteContentsCompanion(baseVersion: Value(version)));
    }
  }

  @override
  Future<bool> conflict(_Outgoing item, MutationResult result) async {
    final row = item.row;
    final snapshot = (await db.noteById(row.entityId))?.server;
    final serverNote =
        result.note?.toJson() ?? (snapshot == null ? null : jsonDecode(snapshot) as Map<String, Object?>);
    if (serverNote == null) return false;
    return _makeConflictCopy(row.entityId, serverNote);
  }

  /// 冲突副本：用本地的正文新建一篇，原笔记的正文等着重新下载服务端的版本，记一条通知。
  Future<bool> _makeConflictCopy(String noteId, Map<String, Object?> serverNote) async {
    final note = await db.noteById(noteId);
    final content = await db.contentById(noteId);
    var made = false;
    if (note != null && content != null) {
      final copyId = await db.copyNoteAsNew(
        note,
        content,
        title: engine.texts.conflictTitle(note.title, now),
        now: now,
      );
      await notice(NoticeKind.conflictCopy, entityId: copyId, title: note.title);
      made = true;
    }
    // 本地的正文已经在副本里了：原笔记上还没发出去的正文修改不要了
    await _dropUnsentContent(noteId);
    await db.applyServerNote(serverNote);
    await (db.update(
      db.noteContents,
    )..where((t) => t.noteId.equals(noteId))).write(const NoteContentsCompanion(baseVersion: Value(-1)));
    return made;
  }

  @override
  Future<bool> gone(_Outgoing item) async {
    final row = item.row;
    if (row.entity == 'folder') {
      await db.removeFolderLocally(row.entityId);
      return false;
    }
    final note = await db.noteById(row.entityId);
    final content = await db.contentById(row.entityId);
    var saved = false;
    if (note != null && content != null && await _hasLocalContent(row.entityId)) {
      final newId = await db.copyNoteAsNew(note, content, title: note.title, now: now);
      // 新建时 id 撞上了已经删除过的：换个 id 重建就是了，不用告诉用户
      if (row.type != MutationKind.noteCreate) {
        await notice(NoticeKind.savedAsNew, entityId: newId, title: note.title);
        saved = true;
      }
    }
    await db.removeNoteLocally(row.entityId);
    return saved;
  }

  @override
  Future<String> noticeTitle(PendingRow row) async =>
      (row.entity == 'folder' ? (await db.folderById(row.entityId))?.name : (await db.noteById(row.entityId))?.title) ??
      '';

  @override
  Future<List<String>> staleContentIds() => _staleIds('notes', 'note_contents');

  @override
  Future<void> markContentsStale() => _markStale('note_contents', db.noteContents);

  @override
  Future<int> storeContents(SyncContents page) async {
    var stored = 0;
    for (final content in page.contents) {
      // 下载期间本地改了（有了待推送的正文）：不覆盖
      if (await _hasLocalContent(content.id)) continue;
      if (await db.noteById(content.id) == null) continue;
      await _storeContent(content);
      stored++;
    }
    return stored;
  }

  Future<void> _storeContent(NoteContent content) => db
      .into(db.noteContents)
      .insertOnConflictUpdate(
        NoteContentsCompanion.insert(
          noteId: content.id,
          format: content.format,
          doc: Value(content.doc),
          markdown: content.markdown,
          schemaVersion: content.schemaVersion,
          baseVersion: content.contentVersion,
        ),
      );

  @override
  Future<List<String>> dirtyContentIds(int gen) => _dirtyIds('notes', gen);

  @override
  Future<int> settleAfterResync(SyncContents page) async {
    var copies = 0;
    for (final server in page.contents) {
      final local = await db.contentById(server.id);
      if (local == null) continue;
      final same = local.format == server.format && local.markdown == server.markdown && local.doc == server.doc;
      if (same) {
        await _dropContentPending(server.id);
        await (db.update(db.noteContents)..where((t) => t.noteId.equals(server.id))).write(
          NoteContentsCompanion(baseVersion: Value(server.contentVersion)),
        );
        await db.recomputeNote(server.id);
        continue;
      }
      final note = await db.noteById(server.id);
      if (note?.server case final snapshot?) {
        await _dropContentPending(server.id);
        if (await _makeConflictCopy(server.id, jsonDecode(snapshot) as Map<String, Object?>)) copies++;
        await _storeContent(server);
      }
    }
    return copies;
  }

  @override
  Future<void> finishResyncGone(int gen, int now) async {
    final goneFolders = await (db.select(
      db.folders,
    )..where((t) => t.seenGen.equals(gen).not() & t.server.isNotNull())).get();
    for (final folder in goneFolders) {
      if ((await db.pendingFor(folder.id)).isEmpty) {
        await db.removeFolderLocally(folder.id);
      } else {
        await (db.update(db.folders)..where((t) => t.id.equals(folder.id))).write(
          const FoldersCompanion(server: Value(null), changeSeq: Value(0)),
        );
        await _requeueAsNew('folder', folder.id, MutationKind.folderPut);
      }
    }
    final goneNotes = await (db.select(
      db.notes,
    )..where((t) => t.seenGen.equals(gen).not() & t.server.isNotNull())).get();
    for (final note in goneNotes) {
      final pending = await db.pendingFor(note.id);
      final content = await db.contentById(note.id);
      if (pending.isEmpty || content == null || content.baseVersion < 0) {
        await db.removeNoteLocally(note.id);
      } else {
        await (db.update(db.notes)..where((t) => t.id.equals(note.id))).write(
          const NotesCompanion(server: Value(null), changeSeq: Value(0), contentVersion: Value(0)),
        );
        await (db.update(
          db.noteContents,
        )..where((t) => t.noteId.equals(note.id))).write(const NoteContentsCompanion(baseVersion: Value(0)));
        await _requeueAsNew('note', note.id, MutationKind.noteCreate);
      }
    }
    await (db.delete(db.attachments)..where((t) => t.seenGen.equals(gen).not())).go();
  }
}

// ---------------------------------------------------------------- 私密流（M11）

/// 私密流：表里和请求里都只有密文。冲突副本、另存为新笔记、推送前按新的修订号重新加密正文、全量重同步时比较正文
/// 要用 Vault Key（[cipher]）；只下载正文（[SyncEngine.fetchVaultContentNow]）时不需要，为 null。
class _VaultSide extends _Side {
  _VaultSide(super.engine, this._cipher);

  final VaultCipher? _cipher;

  VaultCipher get cipher => _cipher ?? (throw StateError('The vault is locked'));

  /// 私密笔记的标题和摘要加密在同一段密文里（meta_enc）。本地有没推上去的改动时，拉下来的那一段整个被本地的盖住，
  /// 推上去时又盖掉服务端的：别处刚改的标题（本地改的是正文、摘要跟着变）或者摘要（本地改的是标题）就丢了。
  /// 这里按字段合并：本地改过的用本地的，没改过的用服务端的，再重新加密（D44，M12 阶段 2 的双端联合测试发现的）
  Future<void> _mergeNoteMeta(Map<String, Object?> json) async {
    final id = json['id']! as String;
    final serverMeta = json['meta_enc'] as String?;
    final wrapped = json['wrapped_dek'] as String?;
    if (serverMeta == null || wrapped == null) return;
    final pending = await db.pendingFor(id);
    if (pending.any((row) => MutationKind.isPurge(row.type) || row.type == MutationKind.noteCreate)) return;
    final titleLocal = pending.any(
      (row) => row.type == MutationKind.notePutMeta && decodeFields(row.fields).contains('meta_enc'),
    );
    final excerptLocal = pending.any((row) => row.type == MutationKind.notePutContent);
    // 都没改过：本地已经是服务端的；两样都改过：都用本地的
    if (titleLocal == excerptLocal) return;
    final row = await db.vaultNoteById(id);
    if (row == null || row.metaEnc == serverMeta) return;
    final vault_items.NoteMeta server;
    final vault_items.NoteMeta local;
    try {
      server = cipher.keyring.openNoteMeta(cipher.dekOf(id, wrapped), id, serverMeta);
      local = cipher.noteMeta(row);
    } on DecryptError {
      // 解不开的照旧（列表里算作无法解密的条目）
      return;
    }
    final merged = vault_items.NoteMeta(
      title: titleLocal ? local.title : server.title,
      excerpt: excerptLocal ? local.excerpt : server.excerpt,
    );
    if (merged.title == local.title && merged.excerpt == local.excerpt) return;
    await (db.update(
      db.vaultNotes,
    )..where((t) => t.id.equals(id))).write(VaultNotesCompanion(metaEnc: Value(cipher.sealNoteMeta(row, merged))));
  }

  @override
  SyncScope get scope => SyncScope.vault;

  @override
  String get scopeName => vaultScope;

  @override
  int? headOf(SyncHead head) => head.vault;

  @override
  _Position positionOf(SyncStateRow state) =>
      _Position(epoch: state.vaultEpoch, cursor: state.vaultCursor, resyncGen: state.vaultResyncGen);

  @override
  SyncStateCompanion moveTo({
    Value<int> cursor = const Value.absent(),
    Value<int?> epoch = const Value.absent(),
    Value<int?> resyncGen = const Value.absent(),
  }) => SyncStateCompanion(vaultCursor: cursor, vaultEpoch: epoch, vaultResyncGen: resyncGen);

  @override
  Future<int> applyPage(SyncChanges page, int? gen) async {
    final trashed = <String>[];
    for (final folder in page.vaultFolders) {
      await db.applyServerVaultFolder(folder.toJson(), seenGen: gen);
    }
    for (final note in page.vaultNotes) {
      final json = note.toJson();
      if (await db.applyServerVaultNote(json, seenGen: gen)) trashed.add(note.id);
      await _mergeNoteMeta(json);
    }
    for (final attachment in page.vaultAttachments) {
      await db.upsertVaultAttachment(attachment, gen: gen);
    }
    for (final deleted in page.deleted) {
      switch (deleted.type) {
        case SyncDeletedTypeKnown(value: SyncDeletedTypeValue.folder):
          await db.removeVaultFolderLocally(deleted.id);
        case SyncDeletedTypeKnown(value: SyncDeletedTypeValue.note):
          if (await _hasLocalContent(deleted.id)) continue;
          await db.removeVaultNoteLocally(deleted.id);
        case SyncDeletedTypeKnown(value: SyncDeletedTypeValue.attachment):
          await (db.delete(db.vaultAttachments)..where((t) => t.id.equals(deleted.id))).go();
        default:
          break;
      }
    }
    // 通知里不记标题：标题是密文，界面解锁后自己解开
    for (final id in trashed) {
      await notice(NoticeKind.trashedElsewhere, entityId: id, title: '');
    }
    return page.vaultFolders.length + page.vaultNotes.length + page.vaultAttachments.length + page.deleted.length;
  }

  @override
  Future<Map<String, Object?>?> freeze(PendingRow row) async {
    final base = <String, Object?>{'mutation_id': row.mutationId, 'type': row.type, 'id': row.entityId};
    switch (row.type) {
      case MutationKind.folderPut:
        final folder = await db.vaultFolderById(row.entityId);
        if (folder == null) return null;
        final fields = decodeFields(row.fields);
        final all = fields.contains(createAll) || folder.server == null;
        return {
          ...base,
          if (all || fields.contains('meta_enc')) 'meta_enc': folder.metaEnc,
          if (all || fields.contains('wrapped_dek')) 'wrapped_dek': folder.wrappedDek,
          if (all || fields.contains('parent_id')) 'parent_id': folder.parentId,
          if (all || fields.contains('sort_key')) 'sort_key': folder.sortKey,
          if (all) 'created_at': folder.createdAt,
          'updated_at': folder.updatedAt,
        };
      case MutationKind.noteCreate:
        final note = await db.vaultNoteById(row.entityId);
        final content = await db.vaultContentById(row.entityId);
        if (note == null || content == null) return null;
        return {
          ...base,
          'folder_id': note.folderId,
          'wrapped_dek': note.wrappedDek,
          'meta_enc': note.metaEnc,
          'pinned': note.pinned,
          ...await _contentWire(note, content, revision: 1),
          'created_at': note.createdAt,
          'updated_at': note.updatedAt,
        };
      case MutationKind.notePutMeta:
        final note = await db.vaultNoteById(row.entityId);
        if (note == null) return null;
        final fields = decodeFields(row.fields);
        return {
          ...base,
          if (fields.contains('meta_enc')) 'meta_enc': note.metaEnc,
          if (fields.contains('folder_id')) 'folder_id': note.folderId,
          if (fields.contains('pinned')) 'pinned': note.pinned,
          if (fields.contains('updated_at')) 'updated_at': note.updatedAt,
        };
      case MutationKind.notePutContent:
        final note = await db.vaultNoteById(row.entityId);
        final content = await db.vaultContentById(row.entityId);
        if (note == null || content == null) return null;
        return {
          ...base,
          'base_content_version': content.baseVersion,
          ...await _contentWire(note, content, revision: content.baseVersion + 1),
          // 摘要跟着正文变，在元数据的密文里
          'meta_enc': note.metaEnc,
          'updated_at': note.updatedAt,
        };
      case MutationKind.notePurge:
        // 移出到普通区之后删私密笔记本里的那份：带「安全清除」（第 9.2 节）
        return {...base, if (decodeFields(row.fields).contains(secureField)) 'secure': true};
      default:
        return base;
    }
  }

  /// 正文的密文要按「保存成功后的版本号」加密（附加认证数据里的修订号）。本地保存时按当时的基准版本加了一，
  /// 推送时基准版本已经变了（新建刚被确认、之后又改了）就按现在的重新加密，并写回本地。
  Future<Map<String, Object?>> _contentWire(VaultNoteRow note, VaultContentRow content, {required int revision}) async {
    var sealed = content.contentEnc;
    if (content.revision != revision) {
      sealed = cipher.sealContent(note, revision, cipher.content(note, content));
      await (db.update(db.vaultContents)..where((t) => t.noteId.equals(note.id))).write(
        VaultContentsCompanion(contentEnc: Value(sealed), revision: Value(revision)),
      );
    }
    return {
      'format': content.format,
      'schema_version': content.schemaVersion,
      'content_enc': sealed,
      if (content.attachmentIds case final ids?) 'attachment_ids': jsonDecode(ids),
    };
  }

  @override
  Future<void> accepted(_Outgoing item, MutationResult result) async {
    final row = item.row;
    if (result.vaultFolder case final folder?) {
      await db.applyServerVaultFolder(folder.toJson());
      return;
    }
    if (row.entity != 'note' || MutationKind.isPurge(row.type)) return;
    if (result.vaultNote case final note?) {
      await db.applyServerVaultNote(note.toJson());
    } else if (row.type == MutationKind.notePutContent) {
      final existing = await db.vaultNoteById(row.entityId);
      if (existing?.server case final server?) {
        final wire = item.wire;
        final snapshot = {
          ...jsonDecode(server) as Map<String, Object?>,
          'format': wire['format'],
          'schema_version': wire['schema_version'],
          'meta_enc': ?wire['meta_enc'],
          'updated_at': wire['updated_at'],
          // 服务端按密文的字符数算
          'content_size': (wire['content_enc'] as String).length,
          'content_version': ?result.contentVersion,
          'change_seq': ?result.changeSeq,
        };
        await db.applyServerVaultNote(snapshot);
      }
    }
    final version = switch (row.type) {
      MutationKind.noteCreate => 1,
      MutationKind.notePutContent => result.contentVersion ?? result.vaultNote?.contentVersion,
      _ => null,
    };
    if (version != null) {
      await (db.update(
        db.vaultContents,
      )..where((t) => t.noteId.equals(row.entityId))).write(VaultContentsCompanion(baseVersion: Value(version)));
    }
  }

  @override
  Future<bool> conflict(_Outgoing item, MutationResult result) async {
    final row = item.row;
    final snapshot = (await db.vaultNoteById(row.entityId))?.server;
    final serverNote =
        result.vaultNote?.toJson() ?? (snapshot == null ? null : jsonDecode(snapshot) as Map<String, Object?>);
    if (serverNote == null) return false;
    return _makeConflictCopy(row.entityId, serverNote);
  }

  Future<bool> _makeConflictCopy(String noteId, Map<String, Object?> serverNote) async {
    final note = await db.vaultNoteById(noteId);
    final content = await db.vaultContentById(noteId);
    var made = false;
    if (note != null && content != null) {
      final at = now;
      final copyId = await db.copyVaultNoteAsNew(
        note,
        content,
        cipher: cipher,
        title: (title) => engine.texts.conflictTitle(title, at),
        now: at,
      );
      await notice(NoticeKind.conflictCopy, entityId: copyId, title: '');
      made = true;
    }
    await _dropUnsentContent(noteId);
    await db.applyServerVaultNote(serverNote);
    await (db.update(
      db.vaultContents,
    )..where((t) => t.noteId.equals(noteId))).write(const VaultContentsCompanion(baseVersion: Value(-1)));
    return made;
  }

  @override
  Future<bool> gone(_Outgoing item) async {
    final row = item.row;
    if (row.entity == 'folder') {
      await db.removeVaultFolderLocally(row.entityId);
      return false;
    }
    final note = await db.vaultNoteById(row.entityId);
    final content = await db.vaultContentById(row.entityId);
    var saved = false;
    if (note != null && content != null && await _hasLocalContent(row.entityId)) {
      final newId = await db.copyVaultNoteAsNew(note, content, cipher: cipher, title: (title) => title, now: now);
      if (row.type != MutationKind.noteCreate) {
        await notice(NoticeKind.savedAsNew, entityId: newId, title: '');
        saved = true;
      }
    }
    await db.removeVaultNoteLocally(row.entityId);
    return saved;
  }

  @override
  Future<String> noticeTitle(PendingRow row) async => '';

  @override
  Future<List<String>> staleContentIds() => _staleIds('vault_notes', 'vault_contents');

  @override
  Future<void> markContentsStale() => _markStale('vault_contents', db.vaultContents);

  @override
  Future<int> storeContents(SyncContents page) async {
    var stored = 0;
    for (final content in page.vaultContents) {
      if (await _hasLocalContent(content.id)) continue;
      if (await db.vaultNoteById(content.id) == null) continue;
      await db.storeVaultContent(content);
      stored++;
    }
    return stored;
  }

  @override
  Future<List<String>> dirtyContentIds(int gen) => _dirtyIds('vault_notes', gen);

  @override
  Future<int> settleAfterResync(SyncContents page) async {
    var copies = 0;
    for (final server in page.vaultContents) {
      final local = await db.vaultContentById(server.id);
      final note = await db.vaultNoteById(server.id);
      if (local == null || note == null) continue;
      final mine = cipher.content(note, local);
      final vault_items.NoteContent theirs;
      try {
        theirs = cipher.content(
          note,
          VaultContentRow(
            noteId: server.id,
            format: server.format,
            contentEnc: server.contentEnc,
            revision: server.contentVersion,
            schemaVersion: server.schemaVersion,
            baseVersion: server.contentVersion,
          ),
        );
      } on DecryptError {
        // 服务端那份解不开（不该发生）：当作不一样，本地的另存成副本
        if (note.server case final snapshot?) {
          await _dropContentPending(server.id);
          if (await _makeConflictCopy(server.id, jsonDecode(snapshot) as Map<String, Object?>)) copies++;
          await db.storeVaultContent(server);
        }
        continue;
      }
      final same = mine.format == theirs.format && mine.markdown == theirs.markdown && mine.docJson == theirs.docJson;
      if (same) {
        await _dropContentPending(server.id);
        // 换成服务端的那份密文：修订号和服务端的版本号一致
        await db.storeVaultContent(server);
        await db.recomputeVaultNote(server.id);
        continue;
      }
      if (note.server case final snapshot?) {
        await _dropContentPending(server.id);
        if (await _makeConflictCopy(server.id, jsonDecode(snapshot) as Map<String, Object?>)) copies++;
        await db.storeVaultContent(server);
      }
    }
    return copies;
  }

  @override
  Future<void> finishResyncGone(int gen, int now) async {
    final goneFolders = await (db.select(
      db.vaultFolders,
    )..where((t) => t.seenGen.equals(gen).not() & t.server.isNotNull())).get();
    for (final folder in goneFolders) {
      if ((await db.pendingFor(folder.id)).isEmpty) {
        await db.removeVaultFolderLocally(folder.id);
      } else {
        await (db.update(db.vaultFolders)..where((t) => t.id.equals(folder.id))).write(
          const VaultFoldersCompanion(server: Value(null), changeSeq: Value(0)),
        );
        await _requeueAsNew('folder', folder.id, MutationKind.folderPut);
      }
    }
    final goneNotes = await (db.select(
      db.vaultNotes,
    )..where((t) => t.seenGen.equals(gen).not() & t.server.isNotNull())).get();
    for (final note in goneNotes) {
      final pending = await db.pendingFor(note.id);
      final content = await db.vaultContentById(note.id);
      if (pending.isEmpty || content == null || content.baseVersion < 0) {
        await db.removeVaultNoteLocally(note.id);
      } else {
        await (db.update(db.vaultNotes)..where((t) => t.id.equals(note.id))).write(
          const VaultNotesCompanion(server: Value(null), changeSeq: Value(0), contentVersion: Value(0)),
        );
        // 重新新建：正文是第 1 版，推送时按修订号 1 重新加密
        await (db.update(
          db.vaultContents,
        )..where((t) => t.noteId.equals(note.id))).write(const VaultContentsCompanion(baseVersion: Value(0)));
        await _requeueAsNew('note', note.id, MutationKind.noteCreate);
      }
    }
    await (db.delete(db.vaultAttachments)..where((t) => t.seenGen.equals(gen).not())).go();
  }
}
