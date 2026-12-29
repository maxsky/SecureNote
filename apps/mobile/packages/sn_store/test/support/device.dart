// 测试里的「这台手机」：一个内存里的本地库、本地写入和同步引擎，接在假服务端上。时间可以拨。
import 'package:drift/drift.dart' hide isNull, isNotNull;
import 'package:drift/native.dart';
import 'package:sn_store/sn_store.dart';

import 'fake_server.dart';

class Device {
  Device(this.server, {String owner = 'phone', StoreDatabase? db, String language = 'zh-CN'})
    : db = db ?? StoreDatabase(NativeDatabase.memory(setup: (raw) => StoreDatabase.configure(raw))) {
    library = LocalLibrary(this.db, clock: () => now);
    engine = SyncEngine(
      db: this.db,
      api: server.client(),
      instanceId: instanceId,
      owner: owner,
      language: language,
      clock: () => now,
    );
  }

  final FakeServer server;
  final StoreDatabase db;
  late final LocalLibrary library;
  late final SyncEngine engine;
  int now = 1790000000000;

  Future<SyncReport> sync({Set<String> priority = const {}}) => engine.sync(priorityContent: priority);

  Future<NoteRow?> note(String id) => db.noteById(id);
  Future<FolderRow?> folder(String id) => db.folderById(id);
  Future<NoteContentRow?> content(String id) => db.contentById(id);
  Future<List<NoteRow>> allNotes() => (db.select(db.notes)..orderBy([(t) => OrderingTerm.asc(t.createdAt)])).get();
  Future<List<PendingRow>> pending() =>
      (db.select(db.pendingMutations)..orderBy([(t) => OrderingTerm.asc(t.seq)])).get();
  Future<List<SyncNoticeRow>> notices() => db.select(db.syncNotices).get();

  Future<String> createNote({String title = '', String markdown = '', String? folderId}) => library.createNote(
    title: title,
    folderId: folderId,
    body: NoteBody(format: 'markdown', markdown: markdown, schemaVersion: 0),
  );

  Future<void> save(String id, String markdown) =>
      library.saveContent(id, NoteBody(format: 'markdown', markdown: markdown, schemaVersion: 0));

  /// 全文搜索（三个字以上）
  Future<List<String>> search(String text) => db
      .customSelect(
        'SELECT n.id FROM note_fts JOIN notes n ON n.rid = note_fts.rowid WHERE note_fts MATCH ? ORDER BY n.id',
        variables: [Variable.withString('"$text"')],
      )
      .map((row) => row.read<String>('id'))
      .get();

  Future<void> close() => db.close();
}
