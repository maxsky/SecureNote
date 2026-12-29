// 测试用的：服务端和本地库的全部状态，形状一样，可以直接比较（docs/17-testing.md）。
// 同步引擎对真实实例的测试（test/real_instance_test.dart）和 App 的验收测试（integration_test/acceptance_test.dart）共用。
// 正式代码不引用这个库。
import 'dart:convert';

import 'package:drift/native.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sqlite3/sqlite3.dart' as sqlite;

import 'sn_store.dart';
import 'src/records.dart' show vaultFolderToMap, vaultNoteToMap;

/// 文件夹、笔记按 id 放；正文是 id → 一段 JSON（格式、富文本的文档、Markdown、正文版本）
typedef StoreSnapshot = ({
  Map<String, Map<String, Object?>> folders,
  Map<String, Map<String, Object?>> notes,
  Map<String, String> contents,
});

/// 服务端普通流的全部状态：从游标 0 拉完，再按批取全部正文
Future<StoreSnapshot> serverSnapshot(ApiClient client) async {
  final folders = <String, Map<String, Object?>>{};
  final notes = <String, Map<String, Object?>>{};
  var cursor = 0;
  while (true) {
    final page = await client.call((api) => api.sync.getSyncChanges(scope: SyncScope.normal, cursor: cursor));
    for (final f in page.folders) {
      folders[f.id] = f.toJson();
    }
    for (final n in page.notes) {
      notes[n.id] = n.toJson();
    }
    cursor = page.nextCursor;
    if (!page.hasMore) break;
  }
  final contents = <String, String>{};
  final ids = notes.keys.toList();
  for (var i = 0; i < ids.length; i += 50) {
    var queue = ids.sublist(i, (i + 50).clamp(0, ids.length));
    while (queue.isNotEmpty) {
      final page = await client.call(
        (api) => api.sync.getSyncContents(
          body: SyncContentsRequest(scope: SyncScope.normal, ids: queue),
        ),
      );
      for (final c in page.contents) {
        contents[c.id] = jsonEncode({'format': c.format, 'doc': c.doc, 'markdown': c.markdown, 'v': c.contentVersion});
      }
      queue = page.remainingIds;
    }
  }
  return (folders: folders, notes: notes, contents: contents);
}

/// 本地库的全部状态，和 [serverSnapshot] 同样的形状
Future<StoreSnapshot> localSnapshot(StoreDatabase db) async {
  final folders = {for (final f in await db.select(db.folders).get()) f.id: _folderJson(f)};
  final notes = {for (final n in await db.select(db.notes).get()) n.id: _noteJson(n)};
  final contents = {
    for (final c in await db.select(db.noteContents).get())
      c.noteId: jsonEncode({'format': c.format, 'doc': c.doc, 'markdown': c.markdown, 'v': c.baseVersion}),
  };
  return (folders: folders, notes: notes, contents: contents);
}

Map<String, Object?> _folderJson(FolderRow f) => {
  'id': f.id,
  'parent_id': f.parentId,
  'name': f.name,
  'sort_key': f.sortKey,
  'created_at': f.createdAt,
  'updated_at': f.updatedAt,
  'deleted_at': f.deletedAt,
  'change_seq': f.changeSeq,
};

Map<String, Object?> _noteJson(NoteRow n) => {
  'id': n.id,
  'folder_id': n.folderId,
  'title': n.title,
  'excerpt': n.excerpt,
  'format': n.format,
  'pinned': n.pinned,
  'schema_version': n.schemaVersion,
  'content_version': n.contentVersion,
  'content_size': n.contentSize,
  'created_at': n.createdAt,
  'updated_at': n.updatedAt,
  'deleted_at': n.deletedAt,
  'change_seq': n.changeSeq,
};

// ---------------------------------------------------------------- 私密流（M11）：都是密文，原样比较

/// 服务端私密流的全部状态（要处于解锁态）。正文是 id → {格式、密文、版本}
Future<StoreSnapshot> serverVaultSnapshot(ApiClient client) async {
  final folders = <String, Map<String, Object?>>{};
  final notes = <String, Map<String, Object?>>{};
  var cursor = 0;
  while (true) {
    final page = await client.call((api) => api.sync.getSyncChanges(scope: SyncScope.vault, cursor: cursor));
    for (final f in page.vaultFolders) {
      folders[f.id] = f.toJson();
    }
    for (final n in page.vaultNotes) {
      notes[n.id] = n.toJson();
    }
    cursor = page.nextCursor;
    if (!page.hasMore) break;
  }
  final contents = <String, String>{};
  final ids = notes.keys.toList();
  for (var i = 0; i < ids.length; i += 50) {
    var queue = ids.sublist(i, (i + 50).clamp(0, ids.length));
    while (queue.isNotEmpty) {
      final request = queue;
      final page = await client.call(
        (api) => api.sync.getSyncContents(
          body: SyncContentsRequest(scope: SyncScope.vault, ids: request),
        ),
      );
      for (final c in page.vaultContents) {
        contents[c.id] = jsonEncode({'format': c.format, 'enc': c.contentEnc, 'v': c.contentVersion});
      }
      queue = page.remainingIds;
    }
  }
  return (folders: folders, notes: notes, contents: contents);
}

/// 本地库里私密的部分，和 [serverVaultSnapshot] 同样的形状
Future<StoreSnapshot> localVaultSnapshot(StoreDatabase db) async {
  final folders = {for (final f in await db.select(db.vaultFolders).get()) f.id: vaultFolderToMap(f)};
  final notes = {for (final n in await db.select(db.vaultNotes).get()) n.id: vaultNoteToMap(n)};
  final contents = {
    for (final c in await db.select(db.vaultContents).get())
      c.noteId: jsonEncode({'format': c.format, 'enc': c.contentEnc, 'v': c.baseVersion}),
  };
  return (folders: folders, notes: notes, contents: contents);
}

/// 内存里的本地库，连接可以关掉、再打开（数据留着）：App 的部件测试里测手机锁着时关库（M12 阶段 4，D44）
StoreDatabase suspendableMemoryStore() {
  final raw = sqlite.sqlite3.openInMemory();
  return StoreDatabase(SuspendableExecutor(() async => NativeDatabase.opened(raw, closeUnderlyingOnClose: false)));
}
