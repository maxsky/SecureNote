// 文件夹和笔记的本地写入，普通区（LocalLibrary）和私密笔记本（VaultLibrary）各有一份，方法一一对应。
// 界面上的列表、回收站、笔记页两边共用一套（M11，docs/15-mobile-client.md 第 4.2 节），写的时候只认这个接口。
import 'package:drift/drift.dart' show Value;

import 'database.dart';
import 'library.dart' show NoteBody;

abstract interface class LibraryWriter {
  StoreDatabase get db;

  Future<String> createFolder({required String name, String? parentId});

  Future<void> renameFolder(String id, String name);

  Future<void> moveFolder(String id, {required String? parentId, required String sortKey});

  Future<void> deleteFolder(String id);

  Future<void> restoreFolder(String id);

  Future<void> purgeFolder(String id);

  /// 新建笔记，返回它的 id。[id]：用给定的 id（编辑页先在内存里准备好的新笔记，第一次有输入时才写进来，D46）；
  /// 不给时新生成一个
  Future<String> createNote({
    String? id,
    String? folderId,
    String title = '',
    NoteBody body = const NoteBody.emptyMarkdown(),
  });

  Future<void> updateNote(String id, {String? title, Value<String?> folderId = const Value.absent(), bool? pinned});

  Future<void> saveContent(String id, NoteBody body, {bool notify = true});

  Future<void> deleteNote(String id);

  Future<void> restoreNote(String id);

  /// 彻底删除。[secure]：带「安全清除」（普通区和私密笔记本之间移动之后删原来的那份：只被它引用的附件立刻删除，
  /// 分享一并撤销，docs/09-sync-protocol.md 第 9 节）
  Future<void> purgeNote(String id, {bool secure = false});

  Future<void> discardRejected(String entityId);

  // ---------------------------------------------------------------- 普通区和私密笔记本之间移动（第 9 节）

  /// 带着原来的名称、时间新建文件夹，排进队列。[sortKey] 为 null 时排在同级的最后。返回新 id（不沿用原来的）。
  /// [id]：用给定的 id（移动的记录里预先生成的，中断之后接着做时还是这一个）；不给时新生成一个
  Future<String> importFolder({
    String? id,
    required String name,
    String? parentId,
    String? sortKey,
    required int createdAt,
    required int updatedAt,
  });

  /// 带着原来的标题、置顶、正文和时间新建笔记，排进队列。返回新 id（不沿用原来的）。[id] 同 [importFolder]
  Future<String> importNote({
    String? id,
    String? folderId,
    required String title,
    required bool pinned,
    required NoteBody body,
    required int createdAt,
    required int updatedAt,
  });

  /// 移动时新建的那份没推上去：从本地删掉，连同队列里的变更（不推删除：服务端没有它）
  Future<void> dropImported(String id, {required bool folder});
}
