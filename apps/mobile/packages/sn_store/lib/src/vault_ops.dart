// 私密笔记本（M11）的库操作：和 ops.dart 里普通区的那一组一一对应，只是表里放的是密文。
// 这些方法都假定调用方已经在事务里（[StoreOps.write]）。
//
// 要解密、加密的（冲突副本、另存为新笔记）经过 [VaultCipher]：它持有解锁时拿到的 Vault Key 和解开过的 DEK，
// 上锁时清零。没解锁就不同步私密流，所以同步引擎用到它时总是有的。
import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:sn_api/sn_api.dart' show VaultAttachment, VaultNoteContent;
import 'package:sn_crypto/vault_items.dart';

import 'database.dart';
import 'ids.dart';
import 'ops.dart';
import 'records.dart';
import 'sync_engine.dart' show VaultCleared;

const vaultScope = 'vault';

/// 解锁期间的加解密：Vault Key 加上解开过的 DEK（按条目 id 和被加密的 DEK 记，换了 DEK 的条目自然对不上）。
/// [dispose] 只清掉 DEK；Vault Key 归解锁状态管，由它在上锁时清零。
class VaultCipher {
  VaultCipher(this.keyring);

  final VaultKeyring keyring;
  final _deks = <String, Uint8List>{};

  String get vkId => keyring.vkId;

  /// 条目的 DEK。解不开时抛出 DecryptError
  Uint8List dekOf(String itemId, String wrapped) =>
      _deks.putIfAbsent('$itemId|$wrapped', () => keyring.openDek(wrapped, itemId));

  /// 新条目：生成 DEK，记下来，返回被加密后的文本
  ({Uint8List dek, String wrapped}) newDek(String itemId) {
    final made = keyring.newDek(itemId);
    _deks['$itemId|${made.wrapped}'] = made.dek;
    return made;
  }

  FolderMeta folderMeta(VaultFolderRow row) =>
      keyring.openFolderMeta(dekOf(row.id, row.wrappedDek), row.id, row.metaEnc);

  NoteMeta noteMeta(VaultNoteRow row) => keyring.openNoteMeta(dekOf(row.id, row.wrappedDek), row.id, row.metaEnc);

  NoteContent content(VaultNoteRow note, VaultContentRow row) =>
      keyring.openNoteContent(dekOf(note.id, note.wrappedDek), note.id, row.revision, row.contentEnc);

  String sealNoteMeta(VaultNoteRow note, NoteMeta meta) =>
      keyring.sealNoteMeta(dekOf(note.id, note.wrappedDek), note.id, meta);

  String sealContent(VaultNoteRow note, int revision, NoteContent content) =>
      keyring.sealNoteContent(dekOf(note.id, note.wrappedDek), note.id, revision, content);

  void dispose() {
    for (final dek in _deks.values) {
      dek.fillRange(0, dek.length, 0);
    }
    _deks.clear();
  }
}

extension VaultStoreOps on StoreDatabase {
  Future<VaultFolderRow?> vaultFolderById(String id) =>
      (select(vaultFolders)..where((t) => t.id.equals(id))).getSingleOrNull();

  Future<VaultNoteRow?> vaultNoteById(String id) =>
      (select(vaultNotes)..where((t) => t.id.equals(id))).getSingleOrNull();

  Future<VaultContentRow?> vaultContentById(String id) =>
      (select(vaultContents)..where((t) => t.noteId.equals(id))).getSingleOrNull();

  /// 服务端给出的私密文件夹合进本地：服务端的状态加上队列里还没推上去的字段。
  Future<void> applyServerVaultFolder(Map<String, Object?> json, {int? seenGen}) async {
    final id = json['id'] as String;
    final pending = await pendingFor(id);
    if (pending.any((row) => MutationKind.isPurge(row.type))) return;
    final existing = await vaultFolderById(id);
    final merged = overlay(
      json,
      existing == null ? null : vaultFolderToMap(existing),
      localFieldsOf(pending, vault: true),
    );
    await into(vaultFolders)
        .insertOnConflictUpdate(vaultFolderCompanion(merged, server: jsonEncode(json), seenGen: seenGen));
  }

  /// 服务端给出的私密笔记元数据合进本地。返回 true 表示「本地正在改正文的笔记在别处进了回收站」。
  Future<bool> applyServerVaultNote(Map<String, Object?> json, {int? seenGen}) async {
    final id = json['id'] as String;
    final pending = await pendingFor(id);
    if (pending.any((row) => MutationKind.isPurge(row.type))) return false;
    final existing = await vaultNoteById(id);
    final local = localFieldsOf(pending, vault: true);
    final merged = overlay(json, existing == null ? null : vaultNoteToMap(existing), local);
    await into(vaultNotes)
        .insertOnConflictUpdate(vaultNoteCompanion(merged, server: jsonEncode(json), seenGen: seenGen));
    return existing != null &&
        existing.deletedAt == null &&
        json['deleted_at'] != null &&
        !local.contains('deleted_at') &&
        pending.any((row) => MutationKind.carriesContent(row.type));
  }

  Future<void> recomputeVaultFolder(String id) async {
    final row = await vaultFolderById(id);
    if (row?.server case final server?) await applyServerVaultFolder(jsonDecode(server) as Map<String, Object?>);
  }

  Future<void> recomputeVaultNote(String id) async {
    final row = await vaultNoteById(id);
    if (row?.server case final server?) await applyServerVaultNote(jsonDecode(server) as Map<String, Object?>);
  }

  /// 从本地删掉一个私密文件夹，它下面的先放到根下（由之后的拉取对齐）。
  Future<void> removeVaultFolderLocally(String id) async {
    await dropPending(id);
    await (update(
      vaultFolders,
    )..where((t) => t.parentId.equals(id))).write(const VaultFoldersCompanion(parentId: Value(null)));
    await (update(
      vaultNotes,
    )..where((t) => t.folderId.equals(id))).write(const VaultNotesCompanion(folderId: Value(null)));
    await (delete(vaultFolders)..where((t) => t.id.equals(id))).go();
  }

  Future<void> removeVaultNoteLocally(String id) async {
    await dropPending(id);
    await (delete(vaultContents)..where((t) => t.noteId.equals(id))).go();
    await (delete(vaultNotes)..where((t) => t.id.equals(id))).go();
  }

  /// 私密文件夹在本地能放东西：存在，它和它的祖先都不在回收站里
  Future<bool> vaultFolderUsable(String? id) async {
    var current = id;
    final seen = <String>{};
    while (current != null && seen.add(current)) {
      final row = await vaultFolderById(current);
      if (row == null || row.deletedAt != null) return false;
      current = row.parentId;
    }
    return true;
  }

  /// 用本地的正文另建一篇私密笔记并排进队列，返回新笔记的 id。冲突副本、另存为新笔记用。
  /// 新笔记有自己的 DEK，正文按第 1 版重新加密；[title] 由原来的标题算出新标题。
  Future<String> copyVaultNoteAsNew(
    VaultNoteRow note,
    VaultContentRow content, {
    required VaultCipher cipher,
    required String Function(String title) title,
    required int now,
  }) async {
    final meta = cipher.noteMeta(note);
    final body = cipher.content(note, content);
    final id = uuidv7(now);
    final made = cipher.newDek(id);
    final keyring = cipher.keyring;
    final contentEnc = keyring.sealNoteContent(made.dek, id, 1, body);
    final folderId = await vaultFolderUsable(note.folderId) ? note.folderId : null;
    await into(vaultNotes).insert(
      VaultNotesCompanion.insert(
        id: id,
        folderId: Value(folderId),
        metaEnc: keyring.sealNoteMeta(made.dek, id, NoteMeta(title: title(meta.title), excerpt: meta.excerpt)),
        wrappedDek: made.wrapped,
        format: content.format,
        pinned: false,
        schemaVersion: content.schemaVersion,
        contentSize: Value(contentEnc.length),
        createdAt: now,
        updatedAt: now,
      ),
    );
    await into(vaultContents).insert(
      VaultContentsCompanion.insert(
        noteId: id,
        format: content.format,
        contentEnc: contentEnc,
        revision: 1,
        schemaVersion: content.schemaVersion,
        baseVersion: 0,
        attachmentIds: Value(content.attachmentIds),
      ),
    );
    await enqueue(
      entity: 'note',
      entityId: id,
      type: MutationKind.noteCreate,
      fields: const [createAll],
      now: now,
      scope: vaultScope,
    );
    return id;
  }

  /// 服务端给出的私密正文（密文）存进本地，修订号就是它的版本号
  Future<void> storeVaultContent(VaultNoteContent content) => into(vaultContents).insertOnConflictUpdate(
    VaultContentsCompanion.insert(
      noteId: content.id,
      format: content.format,
      contentEnc: content.contentEnc,
      revision: content.contentVersion,
      schemaVersion: content.schemaVersion,
      baseVersion: content.contentVersion,
    ),
  );

  Future<void> upsertVaultAttachment(VaultAttachment a, {int? gen}) => into(vaultAttachments).insertOnConflictUpdate(
    VaultAttachmentsCompanion(
      id: Value(a.id),
      status: Value(a.status.toJson()),
      size: Value(a.size),
      metaEnc: Value(a.metaEnc),
      wrappedDek: Value(a.wrappedDek),
      noncePrefix: Value(a.noncePrefix),
      sha256: Value(a.sha256),
      hasThumb: Value(a.hasThumb),
      createdAt: Value(a.createdAt),
      changeSeq: Value(a.changeSeq),
      seenGen: gen == null ? const Value.absent() : Value(gen),
    ),
  );

  /// 解锁（或同步）时拿到的 vk_id 记为本地私密数据所属的 Vault Key：和本地的不一样（别处重建过）就先清掉本地的私密数据，
  /// 丢掉了没推上去的改动时记一条通知，写明几个（没丢的不说）。要在事务里调用
  Future<VaultCleared?> switchVaultKey(String vkId, {required int now}) async {
    final cleared = await adoptVaultKey(vkId);
    if (cleared != null && cleared.dropped > 0) {
      await addNotice(
        NoticeKind.vaultReset,
        entity: 'vault',
        title: '',
        code: '${cleared.dropped}',
        now: now,
        scope: vaultScope,
      );
    }
    return cleared;
  }

  /// 解锁时拿到的 Vault Key 的 id 记下来。本地的私密数据属于另一把（私密笔记本在别处重建过）时先全部清掉，
  /// 返回清掉的结果；没有清时返回 null。
  Future<VaultCleared?> adoptVaultKey(String vkId) async {
    final current = (await readState()).vaultVkId;
    if (current == vkId) return null;
    final cleared = current == null ? null : await clearVault();
    await writeState(SyncStateCompanion(vaultVkId: Value(vkId)));
    return cleared;
  }

  /// 清掉本地的全部私密数据：私密笔记本在别处重建或删除了，本地这些属于旧的 Vault Key，再也推不上去、也不该推。
  /// 返回丢掉的待推送改动的条数，和清掉的私密附件的 id（包括还没传完的，调用方删掉缓存里的文件）。
  Future<VaultCleared> clearVault() async {
    final dropped = await (delete(pendingMutations)..where((t) => t.scope.equals(vaultScope))).go();
    final attachmentIds = [
      ...await (selectOnly(
        vaultAttachments,
      )..addColumns([vaultAttachments.id])).map((row) => row.read(vaultAttachments.id)!).get(),
      ...await (selectOnly(uploads)
            ..addColumns([uploads.id])
            ..where(uploads.scope.equals(vaultScope)))
          .map((row) => row.read(uploads.id)!)
          .get(),
    ];
    await delete(vaultContents).go();
    await delete(vaultNotes).go();
    await delete(vaultFolders).go();
    await delete(vaultAttachments).go();
    await (delete(uploads)..where((t) => t.scope.equals(vaultScope))).go();
    await (delete(syncNotices)..where((t) => t.scope.equals(vaultScope))).go();
    await writeState(
      const SyncStateCompanion(
        vaultCursor: Value(0),
        vaultEpoch: Value(null),
        vaultResyncGen: Value(null),
        vaultVkId: Value(null),
      ),
    );
    return (dropped: dropped, attachmentIds: attachmentIds);
  }
}
