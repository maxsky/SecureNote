// 普通区和私密笔记本之间移动的顺序和中断后接着做（lib/domain/vault/zone_move.dart，M12，D44；照 Web 的 zone-move.test.ts）。
// 两边都是假的，记下每一步；记录存在内存里。任何时候都不能出现「原来的删了、新的没建成」，也不能把中断期间在别处
// 改过的原件、中断期间放进原来文件夹的东西删掉。
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/vault/zone_move.dart';
import 'package:sn_store/sn_store.dart' show FolderRow;

/// 断网：算中断
class Offline implements Exception {}

class MemoryStore implements MoveJobStore {
  final saved = <String>[];
  String? current;

  /// 「重新打开 App」读出来的那份
  MoveJob? load() => MoveJob.tryParse(current);

  @override
  Future<void> save(MoveJob job) async {
    current = job.encode();
    saved.add(current!);
  }

  @override
  Future<void> clear() async => current = null;
}

MovableNote movable(String title, {List<String> attachments = const [], int changeSeq = 7}) => MovableNote(
  title: title,
  excerpt: '摘要',
  format: 'markdown',
  schemaVersion: 0,
  pinned: false,
  createdAt: 100,
  updatedAt: 200,
  doc: null,
  markdown: [for (final id in attachments) '![](sn-attachment:$id)', '正文'].join('\n'),
  attachmentIds: attachments,
  changeSeq: changeSeq,
);

FolderRow folderRow(String id, String name, {String? parentId}) => FolderRow(
  id: id,
  parentId: parentId,
  name: name,
  sortKey: 'a1',
  createdAt: 1,
  updatedAt: 2,
  changeSeq: 1,
  seenGen: 0,
);

/// 一边：记下每一步。[failOn] 里的步骤抛出 [Offline]
class FakeSide implements ZoneSide {
  FakeSide(this.name, this.log);

  final String name;
  final List<String> log;
  final notes = <String, MovableNote>{};
  final noteFolders = <String, String?>{};
  final folders = <String, FolderRow>{};
  final created = <String, ({MovableNote note, String? folderId})>{};
  final unsynced = <String>{};
  final failOn = <String>{};

  void _maybeFail(String step) {
    if (failOn.contains(step)) throw Offline();
  }

  @override
  bool canUpload = true;

  @override
  Future<MovableNote?> read(String id) async {
    log.add('$name.read $id');
    _maybeFail('read $id');
    return notes[id];
  }

  @override
  Future<({int changeSeq, bool unsynced})?> state(String id) async {
    final note = notes[id];
    return note == null ? null : (changeSeq: note.changeSeq, unsynced: unsynced.contains(id));
  }

  @override
  Future<bool> exists(String id) async => created.containsKey(id);

  @override
  Future<ZoneSnapshot> snapshot() async => ZoneSnapshot(
    folders: folders.values.toList(),
    notes: [for (final id in notes.keys) (id: id, folderId: noteFolders[id], trashed: false)],
  );

  @override
  Future<MovableFile?> fetchAttachment(String id) async {
    log.add('$name.fetch $id');
    return MovableFile('/tmp/$id', '$id.png');
  }

  @override
  Future<String> upload(MovableFile file) async {
    final original = file.path.split('/').last;
    log.add('$name.upload $original');
    _maybeFail('upload $original');
    return 'new-$original';
  }

  @override
  Future<void> createNote(MovableNote note, String? folderId, {required String id}) async {
    log.add('$name.create $id');
    _maybeFail('create');
    created[id] = (note: note, folderId: folderId);
    // 新建发出去了、响应丢了：服务端有了，App 这边报连不上
    _maybeFail('create-lost');
  }

  @override
  Future<void> createFolder({
    required String id,
    required String name,
    String? parentId,
    String? sortKey,
    required int createdAt,
    required int updatedAt,
  }) async {
    log.add('${this.name}.folder $name as $id in $parentId');
    _maybeFail('folder');
  }

  @override
  Future<void> trashNote(String id) async => log.add('$name.trash $id');

  @override
  Future<void> trashFolder(String id) async => log.add('$name.trash-folder $id');

  @override
  Future<bool> purgeNote(String id) async {
    log.add('$name.purge $id');
    notes.remove(id);
    return true;
  }

  @override
  Future<bool> purgeFolder(String id) async {
    log.add('$name.purge-folder $id');
    _maybeFail('purge-folder');
    folders.remove(id);
    return true;
  }

  @override
  Future<void> forgetAttachments(Iterable<String> ids) async {}
}

bool offline(Object error) => error is Offline;

void main() {
  late List<String> log;
  late FakeSide from;
  late FakeSide to;
  late MemoryStore store;

  void reset() {
    log = [];
    from = FakeSide('普通区', log);
    to = FakeSide('私密', log);
    store = MemoryStore();
    from.notes['n1'] = movable('体检报告', attachments: ['a1', 'a2']);
  }

  setUp(reset);

  Future<MoveJob> start(MoveJob job) async {
    await store.save(job);
    return job;
  }

  group('移动一篇笔记', () {
    test('顺序：读出、附件逐个转存、用记录里的 id 新建，核对之后删除原来的；做完删掉记录；记录里没有标题和正文', () async {
      final result = await runNoteJob(from, to, await start(noteJob('in', 'n1', 'new-1', 0)), store, offline);
      expect(result.id, 'new-1');
      expect(result.changedElsewhere, isFalse);
      expect(log, [
        '普通区.read n1',
        '普通区.fetch a1',
        '私密.upload a1',
        '普通区.fetch a2',
        '私密.upload a2',
        '私密.create new-1',
        '普通区.purge n1',
      ]);
      expect(to.created['new-1']!.note.attachmentIds, ['new-a1', 'new-a2']);
      expect(store.current, isNull);
      for (final line in store.saved) {
        for (final secret in ['体检报告', '摘要', '正文', '.png']) {
          expect(line, isNot(contains(secret)));
        }
      }
    });

    test('转存附件时断网：停下来，记录留着；接着做时传过的附件不再传', () async {
      to.failOn.add('upload a2');
      await expectLater(
        runNoteJob(from, to, await start(noteJob('in', 'n1', 'new-1', 0)), store, offline),
        throwsA(isA<MoveInterrupted>()),
      );
      final left = store.load()!;
      expect(left.notes.single.stage, NoteStage.pending);
      expect(left.notes.single.attachments, {'a1': 'new-a1'});
      expect(left.notesLeft, 1);
      expect(from.notes.containsKey('n1'), isTrue);

      to.failOn.clear();
      log.clear();
      await runNoteJob(from, to, left, store, offline);
      expect(log, ['普通区.read n1', '普通区.fetch a2', '私密.upload a2', '私密.create new-1', '普通区.purge n1']);
      expect(store.current, isNull);
    });

    test('新建发出去了、响应丢了：接着做时按 id 查到已经建好，不再建一篇，直接删原来的', () async {
      to.failOn.add('create-lost');
      await expectLater(
        runNoteJob(from, to, await start(noteJob('in', 'n1', 'new-1', 0)), store, offline),
        throwsA(isA<MoveInterrupted>()),
      );
      expect(store.load()!.notes.single.stage, NoteStage.creating);
      to.failOn.clear();
      log.clear();
      await runNoteJob(from, to, store.load()!, store, offline);
      expect(log, ['普通区.purge n1']);
    });

    test('新建没到服务端就断网：接着做时查不到，从头读出再建（附件不重传）', () async {
      to.failOn.add('create');
      await expectLater(
        runNoteJob(from, to, await start(noteJob('in', 'n1', 'new-1', 0)), store, offline),
        throwsA(isA<MoveInterrupted>()),
      );
      to.failOn.clear();
      log.clear();
      await runNoteJob(from, to, store.load()!, store, offline);
      expect(log, ['普通区.read n1', '私密.create new-1', '普通区.purge n1']);
    });

    test('中断期间原来的那篇在别处改过（序号变了）或者本机又改过（没推上去）：不删，两边各留一份', () async {
      for (final change in ['seq', 'local']) {
        reset();
        log.clear();
        to.failOn.add('create-lost');
        await expectLater(
          runNoteJob(from, to, await start(noteJob('in', 'n1', 'new-1', 0)), store, offline),
          throwsA(isA<MoveInterrupted>()),
        );
        to.failOn.clear();
        if (change == 'seq') from.notes['n1'] = movable('体检报告', attachments: ['a1', 'a2'], changeSeq: 9);
        if (change == 'local') from.unsynced.add('n1');
        log.clear();
        final result = await runNoteJob(from, to, store.load()!, store, offline);
        expect(result.changedElsewhere, isTrue, reason: change);
        expect(log, isNot(contains('普通区.purge n1')), reason: change);
        expect(from.notes.containsKey('n1'), isTrue, reason: change);
      }
    });

    test('没建成（不是中断）：原来的原封不动，错误原样抛出，记录删掉', () async {
      final refused = const MoveRefused('database_full');
      final failing = _RefusingSide('私密', log, refused);
      await expectLater(
        runNoteJob(from, failing, await start(noteJob('in', 'n1', 'new-1', 0)), store, offline),
        throwsA(same(refused)),
      );
      expect(from.notes.containsKey('n1'), isTrue);
      expect(store.current, isNull);
    });

    test('要移的已经不在了', () async {
      await expectLater(
        runNoteJob(from, to, await start(noteJob('in', 'nope', 'new-1', 0)), store, offline),
        throwsA(isA<MoveSourceGone>()),
      );
      expect(store.current, isNull);
    });
  });

  group('移动整个文件夹', () {
    setUp(() {
      from.folders['f1'] = folderRow('f1', '体检');
      from.folders['f2'] = folderRow('f2', '2026', parentId: 'f1');
      from.notes['n1'] = movable('总结');
      from.noteFolders['n1'] = 'f1';
      from.notes['n2'] = movable('血常规');
      from.noteFolders['n2'] = 'f2';
    });

    var ids = 0;
    String newId() => 'new-${++ids}';

    test('先建文件夹，再逐篇移，最后删原来的文件夹；做完删掉记录', () async {
      final job = folderJob('in', await from.snapshot(), 'f1', newId, 0);
      final result = await runFolderJob(from, to, await start(job), store, offline);
      expect(result.moved, 2);
      expect(result.failed, isEmpty);
      expect(result.folderKept, isFalse);
      expect(log.where((line) => line.startsWith('私密.folder')), [
        '私密.folder 体检 as ${job.folders[0].newId} in null',
        '私密.folder 2026 as ${job.folders[1].newId} in ${job.folders[0].newId}',
      ]);
      expect(to.created[job.notes[1].newId]!.folderId, job.folders[1].newId);
      expect(log.last, '普通区.purge-folder f1');
      expect(store.current, isNull);
    });

    test('移到一半断网：接着做时建好的文件夹不再建，移过的笔记不再动', () async {
      from.failOn.add('read n2');
      final job = folderJob('in', await from.snapshot(), 'f1', newId, 0);
      await expectLater(runFolderJob(from, to, await start(job), store, offline), throwsA(isA<MoveInterrupted>()));
      final left = store.load()!;
      expect(left.folders.every((folder) => folder.created), isTrue);
      expect([for (final note in left.notes) note.stage], [NoteStage.done, NoteStage.pending]);

      from.failOn.clear();
      log.clear();
      final result = await runFolderJob(from, to, left, store, offline);
      expect(result.moved, 2);
      expect(log, ['普通区.read n2', '私密.create ${left.notes[1].newId}', '普通区.purge n2', '普通区.purge-folder f1']);
    });

    test('中断期间别处往原来的文件夹里放了一篇：笔记照样移完，原来的文件夹不删', () async {
      from.failOn.add('purge-folder');
      final job = folderJob('in', await from.snapshot(), 'f1', newId, 0);
      await expectLater(runFolderJob(from, to, await start(job), store, offline), throwsA(isA<MoveInterrupted>()));
      expect(store.load()!.notesLeft, 0);
      from.failOn.clear();
      from.notes['n3'] = movable('别处新加的');
      from.noteFolders['n3'] = 'f1';
      log.clear();
      final result = await runFolderJob(from, to, store.load()!, store, offline);
      expect(result.folderKept, isTrue);
      expect(log, isNot(contains('普通区.purge-folder f1')));
      expect(from.notes.containsKey('n3'), isTrue);
      expect(store.current, isNull);
    });

    test('中断期间下面的一个文件夹在别处被删了：不建它，它里面剩下的笔记放进最上面那个', () async {
      final job = folderJob('in', await from.snapshot(), 'f1', newId, 0);
      from.folders.remove('f2');
      await runFolderJob(from, to, await start(job), store, offline);
      expect(log.where((line) => line.startsWith('私密.folder')), hasLength(1));
      expect(to.created[job.notes[1].newId]!.folderId, job.folders[0].newId);
    });
  });
}

/// 新建时被拒绝的一边
class _RefusingSide extends FakeSide {
  _RefusingSide(super.name, super.log, this.error);

  final MoveRefused error;

  @override
  Future<void> createNote(MovableNote note, String? folderId, {required String id}) async => throw error;
}
