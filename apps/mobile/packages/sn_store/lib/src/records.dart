// 行和接口 JSON 之间的转换，以及「哪些字段以本地为准」的计算。本地写入（library.dart）和同步引擎共用。
import 'dart:convert';

import 'package:drift/drift.dart';

import 'database.dart';

/// 变更类型（接口里的 type）
abstract final class MutationKind {
  static const folderPut = 'folder.put';
  static const folderDelete = 'folder.delete';
  static const folderRestore = 'folder.restore';
  static const folderPurge = 'folder.purge';
  static const noteCreate = 'note.create';
  static const notePutMeta = 'note.put_meta';
  static const notePutContent = 'note.put_content';
  static const noteDelete = 'note.delete';
  static const noteRestore = 'note.restore';
  static const notePurge = 'note.purge';

  static bool isPurge(String type) => type == folderPurge || type == notePurge;

  /// 带正文的变更：本地有没推上去的正文
  static bool carriesContent(String type) => type == noteCreate || type == notePutContent;
}

/// [PendingMutations.fields] 里表示「新建，所有字段以本地为准」
const createAll = '*';

/// [PendingMutations.fields] 里表示彻底删除带「安全清除」（移到另一边之后删原来的那份，docs/09-sync-protocol.md 第 9 节）
const secureField = 'secure';

/// 文件夹里本地可以改的字段（接口 JSON 的键名）。id、change_seq 总是以服务端为准
const folderFields = {'parent_id', 'name', 'sort_key', 'created_at', 'updated_at', 'deleted_at'};

/// 笔记元数据里本地可以改的字段。content_version 总是以服务端为准，本地正文基于哪个版本另外记
const noteFields = {
  'folder_id',
  'title',
  'excerpt',
  'format',
  'pinned',
  'schema_version',
  'content_size',
  'created_at',
  'updated_at',
  'deleted_at',
};

/// 保存正文时跟着变的元数据
const contentMetaFields = {'format', 'schema_version', 'excerpt', 'content_size', 'updated_at'};

/// 私密笔记本（M11）里对应的三组：标题、摘要、名称都在 meta_enc 里，修好解不开的文件夹时 wrapped_dek 也跟着换
const vaultFolderFields = {
  'parent_id',
  'meta_enc',
  'wrapped_dek',
  'sort_key',
  'created_at',
  'updated_at',
  'deleted_at',
};
const vaultNoteFields = {
  'folder_id',
  'meta_enc',
  'wrapped_dek',
  'format',
  'pinned',
  'schema_version',
  'content_size',
  'created_at',
  'updated_at',
  'deleted_at',
};
const vaultContentMetaFields = {'format', 'schema_version', 'meta_enc', 'content_size', 'updated_at'};

List<String> decodeFields(String? fields) =>
    fields == null ? const [] : (jsonDecode(fields) as List<Object?>).cast<String>();

/// 队列里还没推上去的这些变更，让哪些字段以本地为准（拉取时不覆盖，docs/09-sync-protocol.md 第 11 节）。
/// [vault] 为真时按私密笔记本的字段名算。
Set<String> localFieldsOf(Iterable<PendingRow> pending, {bool vault = false}) {
  final out = <String>{};
  for (final row in pending) {
    switch (row.type) {
      case MutationKind.folderPut:
        final fields = decodeFields(row.fields);
        if (fields.contains(createAll)) {
          out.addAll(vault ? vaultFolderFields : folderFields);
        } else {
          out
            ..addAll(fields)
            ..add('updated_at');
        }
      case MutationKind.noteCreate:
        out.addAll(vault ? vaultNoteFields : noteFields);
      case MutationKind.notePutMeta:
        out.addAll(decodeFields(row.fields));
      case MutationKind.notePutContent:
        out.addAll(vault ? vaultContentMetaFields : contentMetaFields);
      case MutationKind.folderDelete ||
          MutationKind.folderRestore ||
          MutationKind.noteDelete ||
          MutationKind.noteRestore:
        out.add('deleted_at');
    }
  }
  return out;
}

Map<String, Object?> folderToMap(FolderRow row) => {
  'id': row.id,
  'parent_id': row.parentId,
  'name': row.name,
  'sort_key': row.sortKey,
  'created_at': row.createdAt,
  'updated_at': row.updatedAt,
  'deleted_at': row.deletedAt,
  'change_seq': row.changeSeq,
};

Map<String, Object?> noteToMap(NoteRow row) => {
  'id': row.id,
  'folder_id': row.folderId,
  'title': row.title,
  'excerpt': row.excerpt,
  'format': row.format,
  'pinned': row.pinned,
  'schema_version': row.schemaVersion,
  'content_version': row.contentVersion,
  'content_size': row.contentSize,
  'created_at': row.createdAt,
  'updated_at': row.updatedAt,
  'deleted_at': row.deletedAt,
  'change_seq': row.changeSeq,
};

/// 服务端的状态加上本地为准的那些字段。
Map<String, Object?> overlay(Map<String, Object?> server, Map<String, Object?>? local, Set<String> fields) => {
  ...server,
  if (local != null)
    for (final field in fields) field: local[field],
};

FoldersCompanion folderCompanion(Map<String, Object?> map, {required String? server, int? seenGen}) => FoldersCompanion(
  id: Value(map['id'] as String),
  parentId: Value(map['parent_id'] as String?),
  name: Value(map['name'] as String),
  sortKey: Value(map['sort_key'] as String),
  createdAt: Value(map['created_at'] as int),
  updatedAt: Value(map['updated_at'] as int),
  deletedAt: Value(map['deleted_at'] as int?),
  changeSeq: Value((map['change_seq'] as int?) ?? 0),
  server: Value(server),
  seenGen: seenGen == null ? const Value.absent() : Value(seenGen),
);

/// 不含 rid：插入时自动分配，更新时不动（全文索引按它关联）
NotesCompanion noteCompanion(Map<String, Object?> map, {required String? server, int? seenGen}) => NotesCompanion(
  id: Value(map['id'] as String),
  folderId: Value(map['folder_id'] as String?),
  title: Value(map['title'] as String),
  excerpt: Value(map['excerpt'] as String),
  format: Value(map['format'] as String),
  pinned: Value(map['pinned'] as bool),
  schemaVersion: Value(map['schema_version'] as int),
  contentVersion: Value((map['content_version'] as int?) ?? 0),
  contentSize: Value((map['content_size'] as int?) ?? 0),
  createdAt: Value(map['created_at'] as int),
  updatedAt: Value(map['updated_at'] as int),
  deletedAt: Value(map['deleted_at'] as int?),
  changeSeq: Value((map['change_seq'] as int?) ?? 0),
  server: Value(server),
  seenGen: seenGen == null ? const Value.absent() : Value(seenGen),
);

/// 正文的字节数，和服务端的算法一样：富文本是 JSON 加派生的 Markdown，Markdown 笔记只有源码
int contentSizeOf(String format, String? doc, String markdown) =>
    (format == 'rich' && doc != null ? utf8.encode(doc).length : 0) + utf8.encode(markdown).length;

// ---------------------------------------------------------------- 私密笔记本（M11）

Map<String, Object?> vaultFolderToMap(VaultFolderRow row) => {
  'id': row.id,
  'parent_id': row.parentId,
  'meta_enc': row.metaEnc,
  'wrapped_dek': row.wrappedDek,
  'sort_key': row.sortKey,
  'created_at': row.createdAt,
  'updated_at': row.updatedAt,
  'deleted_at': row.deletedAt,
  'change_seq': row.changeSeq,
};

Map<String, Object?> vaultNoteToMap(VaultNoteRow row) => {
  'id': row.id,
  'folder_id': row.folderId,
  'meta_enc': row.metaEnc,
  'wrapped_dek': row.wrappedDek,
  'format': row.format,
  'pinned': row.pinned,
  'schema_version': row.schemaVersion,
  'content_version': row.contentVersion,
  'content_size': row.contentSize,
  'created_at': row.createdAt,
  'updated_at': row.updatedAt,
  'deleted_at': row.deletedAt,
  'change_seq': row.changeSeq,
};

VaultFoldersCompanion vaultFolderCompanion(Map<String, Object?> map, {required String? server, int? seenGen}) =>
    VaultFoldersCompanion(
      id: Value(map['id'] as String),
      parentId: Value(map['parent_id'] as String?),
      metaEnc: Value(map['meta_enc'] as String),
      wrappedDek: Value(map['wrapped_dek'] as String),
      sortKey: Value(map['sort_key'] as String),
      createdAt: Value(map['created_at'] as int),
      updatedAt: Value(map['updated_at'] as int),
      deletedAt: Value(map['deleted_at'] as int?),
      changeSeq: Value((map['change_seq'] as int?) ?? 0),
      server: Value(server),
      seenGen: seenGen == null ? const Value.absent() : Value(seenGen),
    );

VaultNotesCompanion vaultNoteCompanion(Map<String, Object?> map, {required String? server, int? seenGen}) =>
    VaultNotesCompanion(
      id: Value(map['id'] as String),
      folderId: Value(map['folder_id'] as String?),
      metaEnc: Value(map['meta_enc'] as String),
      wrappedDek: Value(map['wrapped_dek'] as String),
      format: Value(map['format'] as String),
      pinned: Value(map['pinned'] as bool),
      schemaVersion: Value(map['schema_version'] as int),
      contentVersion: Value((map['content_version'] as int?) ?? 0),
      contentSize: Value((map['content_size'] as int?) ?? 0),
      createdAt: Value(map['created_at'] as int),
      updatedAt: Value(map['updated_at'] as int),
      deletedAt: Value(map['deleted_at'] as int?),
      changeSeq: Value((map['change_seq'] as int?) ?? 0),
      server: Value(server),
      seenGen: seenGen == null ? const Value.absent() : Value(seenGen),
    );
