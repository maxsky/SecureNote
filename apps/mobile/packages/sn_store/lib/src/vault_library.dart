// 私密笔记本的本地写入（M11）：和 library.dart 的 LocalLibrary 一一对应，只是写进库之前先加密。
// 先写本地库、再排进待推送队列（scope 为 vault），两步在同一个事务里；离线也能写，解锁的时候由同步引擎推上去。
//
// 每个文件夹、笔记有自己的 DEK（新建时生成，由 Vault Key 加密在 wrapped_dek 里）。标题和摘要一起加密在
// 笔记的 meta_enc 里，所以改标题时要先解开原来的摘要，保存正文时要先解开原来的标题。
import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:sn_crypto/sn_crypto.dart' show DecryptError;
import 'package:sn_crypto/vault_items.dart' as vault_items;

import 'database.dart';
import 'ids.dart';
import 'library.dart' show NoteBody;
import 'library_writer.dart';
import 'ops.dart';
import 'records.dart';
import 'sort_key.dart';
import 'vault_ops.dart';

class VaultLibrary implements LibraryWriter {
  VaultLibrary(this.db, this.cipher, {int Function()? clock, this.onChange})
    : _clock = clock ?? (() => DateTime.now().millisecondsSinceEpoch);

  @override
  final StoreDatabase db;

  /// 解锁期间的加解密。上锁后不能再用这个对象
  final VaultCipher cipher;
  final int Function() _clock;

  /// 每次写入之后调用：App 据此安排一次推送
  final void Function()? onChange;

  vault_items.VaultKeyring get _keyring => cipher.keyring;

  Future<T> _write<T>(Future<T> Function(int now) action, {bool notify = true}) async {
    final result = await db.write(() => action(_clock()));
    if (notify) onChange?.call();
    return result;
  }

  Future<void> _enqueue(String entity, String id, String type, int now, [List<String>? fields]) =>
      db.enqueue(entity: entity, entityId: id, type: type, fields: fields, now: now, scope: vaultScope);

  // ---------------------------------------------------------------- 文件夹

  /// 新建文件夹，排在同级的最后。返回新文件夹的 id。
  @override
  Future<String> createFolder({required String name, String? parentId}) =>
      _write((now) => _insertFolder(now, name: name, parentId: parentId, createdAt: now, updatedAt: now));

  /// 从普通区移过来的文件夹：带着原来的时间，在这里加密（docs/09-sync-protocol.md 第 9 节）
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
          await (db.selectOnly(db.vaultFolders)
                ..addColumns([db.vaultFolders.sortKey.max()])
                ..where(
                  parentId == null ? db.vaultFolders.parentId.isNull() : db.vaultFolders.parentId.equals(parentId),
                ))
              .map((row) => row.read(db.vaultFolders.sortKey.max()))
              .getSingle(),
          null,
        );
    final id = givenId ?? uuidv7(now);
    final made = cipher.newDek(id);
    await db
        .into(db.vaultFolders)
        .insert(
          VaultFoldersCompanion.insert(
            id: id,
            parentId: Value(parentId),
            metaEnc: _keyring.sealFolderMeta(made.dek, id, vault_items.FolderMeta(name: name)),
            wrappedDek: made.wrapped,
            sortKey: key,
            createdAt: createdAt,
            updatedAt: updatedAt,
          ),
        );
    await _enqueue('folder', id, MutationKind.folderPut, now, const [createAll]);
    return id;
  }

  /// 改名。文件夹的 DEK 解不开（「无法解密的文件夹」）时换一把新的，一起推上去：改了名就修好了（和 Web 一样）。
  @override
  Future<void> renameFolder(String id, String name) => _write((now) async {
    final row = await db.vaultFolderById(id);
    if (row == null) return;
    var wrapped = row.wrappedDek;
    var fields = const ['meta_enc'];
    final dek = () {
      try {
        return cipher.dekOf(id, row.wrappedDek);
      } on DecryptError {
        final made = cipher.newDek(id);
        wrapped = made.wrapped;
        fields = const ['meta_enc', 'wrapped_dek'];
        return made.dek;
      }
    }();
    await (db.update(db.vaultFolders)..where((t) => t.id.equals(id))).write(
      VaultFoldersCompanion(
        metaEnc: Value(_keyring.sealFolderMeta(dek, id, vault_items.FolderMeta(name: name))),
        wrappedDek: Value(wrapped),
        updatedAt: Value(now),
      ),
    );
    await _enqueue('folder', id, MutationKind.folderPut, now, fields);
  });

  @override
  Future<void> moveFolder(String id, {required String? parentId, required String sortKey}) => _write((now) async {
    await (db.update(db.vaultFolders)..where((t) => t.id.equals(id))).write(
      VaultFoldersCompanion(parentId: Value(parentId), sortKey: Value(sortKey), updatedAt: Value(now)),
    );
    await _enqueue('folder', id, MutationKind.folderPut, now, const ['parent_id', 'sort_key']);
  });

  @override
  Future<void> deleteFolder(String id) => _write((now) async {
    await (db.update(
      db.vaultFolders,
    )..where((t) => t.id.equals(id))).write(VaultFoldersCompanion(deletedAt: Value(now)));
    await _enqueue('folder', id, MutationKind.folderDelete, now);
  });

  @override
  Future<void> restoreFolder(String id) => _write((now) async {
    final row = await db.vaultFolderById(id);
    if (row == null) return;
    final usable = row.parentId == null || await db.vaultFolderUsable(row.parentId);
    await (db.update(db.vaultFolders)..where((t) => t.id.equals(id))).write(
      VaultFoldersCompanion(deletedAt: const Value(null), parentId: usable ? const Value.absent() : const Value(null)),
    );
    await _enqueue('folder', id, MutationKind.folderRestore, now);
  });

  /// 彻底删除文件夹和它下面的一切。本地马上删掉；服务端那边推一个 folder.purge。
  @override
  Future<void> purgeFolder(String id) => _write((now) async {
    final root = await db.vaultFolderById(id);
    if (root == null) return;
    final folderIds = <String>[id];
    for (var i = 0; i < folderIds.length; i++) {
      final children = await (db.select(db.vaultFolders)..where((t) => t.parentId.equals(folderIds[i]))).get();
      folderIds.addAll(children.map((child) => child.id));
    }
    final noteRows = await (db.select(db.vaultNotes)..where((t) => t.folderId.isIn(folderIds))).get();
    for (final note in noteRows) {
      await db.dropPending(note.id, unsentOnly: true);
      await (db.delete(db.vaultContents)..where((t) => t.noteId.equals(note.id))).go();
      await (db.delete(db.vaultNotes)..where((t) => t.id.equals(note.id))).go();
    }
    for (final folderId in folderIds) {
      await db.dropPending(folderId, unsentOnly: true);
      await (db.delete(db.vaultFolders)..where((t) => t.id.equals(folderId))).go();
    }
    final sent = (await db.pendingFor(id)).isNotEmpty;
    if (root.server != null || sent) await _enqueue('folder', id, MutationKind.folderPurge, now);
  });

  // ---------------------------------------------------------------- 笔记

  /// 新建笔记，返回新笔记的 id。[id] 见 [LibraryWriter.createNote]。正文是第 1 版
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

  /// 从普通区移过来的笔记：带着原来的标题、置顶和时间，在这里加密（docs/09-sync-protocol.md 第 9 节）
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
    final made = cipher.newDek(id);
    final contentEnc = _keyring.sealNoteContent(made.dek, id, 1, _content(body));
    await db
        .into(db.vaultNotes)
        .insert(
          VaultNotesCompanion.insert(
            id: id,
            folderId: Value(folderId),
            metaEnc: _keyring.sealNoteMeta(made.dek, id, vault_items.NoteMeta(title: title, excerpt: body.excerpt)),
            wrappedDek: made.wrapped,
            format: body.format,
            pinned: pinned,
            schemaVersion: body.schemaVersion,
            contentSize: Value(contentEnc.length),
            createdAt: createdAt,
            updatedAt: updatedAt,
          ),
        );
    await db.into(db.vaultContents).insert(_contentRow(id, body, contentEnc, revision: 1, baseVersion: 0));
    await _enqueue('note', id, MutationKind.noteCreate, now, const [createAll]);
    return id;
  }

  @override
  Future<void> dropImported(String id, {required bool folder}) =>
      _write((now) => folder ? db.removeVaultFolderLocally(id) : db.removeVaultNoteLocally(id), notify: false);

  /// 改标题、移动、置顶。改标题算编辑，更新编辑时间；移动和置顶不算（和服务端一样）。
  @override
  Future<void> updateNote(String id, {String? title, Value<String?> folderId = const Value.absent(), bool? pinned}) =>
      _write((now) async {
        final row = await db.vaultNoteById(id);
        if (row == null) return;
        final fields = <String>[
          if (title != null) ...['meta_enc', 'updated_at'],
          if (folderId.present) 'folder_id',
          if (pinned != null) 'pinned',
        ];
        if (fields.isEmpty) return;
        String? metaEnc;
        if (title != null) {
          final meta = cipher.noteMeta(row);
          metaEnc = cipher.sealNoteMeta(row, vault_items.NoteMeta(title: title, excerpt: meta.excerpt));
        }
        await (db.update(db.vaultNotes)..where((t) => t.id.equals(id))).write(
          VaultNotesCompanion(
            metaEnc: metaEnc == null ? const Value.absent() : Value(metaEnc),
            updatedAt: title == null ? const Value.absent() : Value(now),
            folderId: folderId,
            pinned: pinned == null ? const Value.absent() : Value(pinned),
          ),
        );
        await _enqueue('note', id, MutationKind.notePutMeta, now, fields);
      });

  /// 保存正文。正文按「基准版本 + 1」加密；摘要跟着变，标题不变（先解开原来的）。
  /// 正文还没下载下来时不能改，这里抛 [StateError]。
  @override
  Future<void> saveContent(String id, NoteBody body, {bool notify = true}) => _write((now) async {
    final note = await db.vaultNoteById(id);
    final current = await db.vaultContentById(id);
    if (note == null || current == null) throw StateError('content of $id is not available locally');
    final revision = current.baseVersion + 1;
    final contentEnc = cipher.sealContent(note, revision, _content(body));
    final meta = cipher.noteMeta(note);
    await (db.update(db.vaultContents)..where((t) => t.noteId.equals(id))).write(
      _contentRow(id, body, contentEnc, revision: revision, baseVersion: current.baseVersion),
    );
    await (db.update(db.vaultNotes)..where((t) => t.id.equals(id))).write(
      VaultNotesCompanion(
        format: Value(body.format),
        schemaVersion: Value(body.schemaVersion),
        metaEnc: Value(cipher.sealNoteMeta(note, vault_items.NoteMeta(title: meta.title, excerpt: body.excerpt))),
        contentSize: Value(contentEnc.length),
        updatedAt: Value(now),
      ),
    );
    await _enqueue('note', id, MutationKind.notePutContent, now);
  }, notify: notify);

  @override
  Future<void> deleteNote(String id) => _write((now) async {
    await (db.update(db.vaultNotes)..where((t) => t.id.equals(id))).write(VaultNotesCompanion(deletedAt: Value(now)));
    await _enqueue('note', id, MutationKind.noteDelete, now);
  });

  @override
  Future<void> restoreNote(String id) => _write((now) async {
    final row = await db.vaultNoteById(id);
    if (row == null) return;
    final usable = row.folderId == null || await db.vaultFolderUsable(row.folderId);
    await (db.update(db.vaultNotes)..where((t) => t.id.equals(id))).write(
      VaultNotesCompanion(deletedAt: const Value(null), folderId: usable ? const Value.absent() : const Value(null)),
    );
    await _enqueue('note', id, MutationKind.noteRestore, now);
  });

  /// 彻底删除笔记。本地马上删掉；服务端那边推一个 note.purge（[secure]：带「安全清除」）。解不开的笔记
  /// （「无法解密的条目」）也这样删。不用钥匙：上锁之后也能删（移出到普通区的途中上了锁）
  @override
  Future<void> purgeNote(String id, {bool secure = false}) => _write((now) async {
    final row = await db.vaultNoteById(id);
    if (row == null) return;
    await db.dropPending(id, unsentOnly: true);
    await (db.delete(db.vaultContents)..where((t) => t.noteId.equals(id))).go();
    await (db.delete(db.vaultNotes)..where((t) => t.id.equals(id))).go();
    final sent = (await db.pendingFor(id)).isNotEmpty;
    if (row.server != null || sent) {
      await _enqueue('note', id, MutationKind.notePurge, now, secure ? const [secureField] : null);
    }
  });

  // ---------------------------------------------------------------- 被拒绝的改动

  /// 用户放弃被拒绝的改动：恢复成服务端的样子，规则和 [LocalLibrary.discardRejected] 一样。
  @override
  Future<void> discardRejected(String entityId) => _write((now) async {
    final rejected = (await db.pendingFor(entityId)).where((row) => row.rejectedCode != null).toList();
    if (rejected.isEmpty) return;
    for (final row in rejected) {
      await (db.delete(db.pendingMutations)..where((t) => t.seq.equals(row.seq))).go();
    }
    await db.markNoticesSeen(entityId);
    if (rejected.first.entity == 'folder') {
      final folder = await db.vaultFolderById(entityId);
      if (folder != null && folder.server == null) {
        await db.removeVaultFolderLocally(entityId);
      } else {
        await db.recomputeVaultFolder(entityId);
      }
      return;
    }
    final note = await db.vaultNoteById(entityId);
    if (note != null && note.server == null) {
      await db.removeVaultNoteLocally(entityId);
      return;
    }
    if (rejected.any((row) => row.type == MutationKind.notePutContent)) {
      await (db.update(
        db.vaultContents,
      )..where((t) => t.noteId.equals(entityId))).write(const VaultContentsCompanion(baseVersion: Value(-1)));
    }
    await db.recomputeVaultNote(entityId);
  });

  vault_items.NoteContent _content(NoteBody body) => vault_items.NoteContent(
    format: body.format,
    markdown: body.markdown,
    docJson: body.format == 'rich' ? body.doc : null,
  );

  VaultContentsCompanion _contentRow(
    String id,
    NoteBody body,
    String contentEnc, {
    required int revision,
    required int baseVersion,
  }) => VaultContentsCompanion.insert(
    noteId: id,
    format: body.format,
    contentEnc: contentEnc,
    revision: revision,
    schemaVersion: body.schemaVersion,
    baseVersion: baseVersion,
    attachmentIds: Value(body.attachmentIds == null ? null : jsonEncode(body.attachmentIds)),
  );
}
