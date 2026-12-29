// 同步引擎：对着假服务端，覆盖冲突矩阵（docs/09-sync-protocol.md 第 7.1 节）的每一行、幂等重试、
// 写保护和配额、被拒绝、全量重同步（纪元变化、游标失效）、租约。
import 'dart:convert';

import 'package:drift/drift.dart' hide isNull, isNotNull;
import 'package:sn_store/sn_store.dart';
import 'package:test/test.dart';

import 'support/device.dart';
import 'support/fake_server.dart';

const noteA = '0192f3a4-0000-7000-8000-00000000000a';
const noteB = '0192f3a4-0000-7000-8000-00000000000b';
const folderX = '0192f3a4-0000-7000-8000-0000000000f1';
const folderY = '0192f3a4-0000-7000-8000-0000000000f2';

void main() {
  late FakeServer server;
  late Device phone;

  setUp(() {
    server = FakeServer();
    phone = Device(server);
  });
  tearDown(() => phone.close());

  Future<void> expectSynced() async {
    final report = await phone.sync();
    expect(report.status, SyncStatus.ok, reason: '$report');
    expect(await phone.pending(), isEmpty);
  }

  group('拉取', () {
    test('第一次同步：拉下文件夹、笔记和正文，游标走到头，记下纪元和探测间隔', () async {
      server.other('folder.put', folderX, {'name': '工作', 'sort_key': 'a1'});
      server.otherCreateNote(noteA, title: '周会', markdown: '同步协议评审', folderId: folderX);
      server.otherCreateNote(noteB, title: '购物', markdown: 'milk');
      final report = await phone.sync();
      expect(report.status, SyncStatus.ok);
      expect(report.pulled, 3);
      expect(report.contents, 2);
      expect((await phone.folder(folderX))!.name, '工作');
      expect((await phone.note(noteA))!.folderId, folderX);
      expect((await phone.content(noteA))!.markdown, '同步协议评审');
      expect((await phone.content(noteA))!.baseVersion, 1);
      final state = await phone.db.readState();
      expect(state.cursor, server.seq);
      expect(state.epoch, 1);
      expect(state.pollIntervalSec, 45);
      expect(await phone.search('同步协议'), [noteA]);
    });

    test('分页拉取，同一个序号不拆到两页（彻底删除一个文件夹时一个序号有很多行）', () async {
      server.pageSize = 2;
      server.other('folder.put', folderX, {'name': 'X', 'sort_key': 'a1'});
      for (var i = 0; i < 5; i++) {
        server.otherCreateNote('0192f3a4-0000-7000-8000-00000000010$i', title: 'n$i', folderId: folderX);
      }
      await expectSynced();
      expect(await phone.allNotes(), hasLength(5));
      server.other('folder.purge', folderX);
      await expectSynced();
      expect(await phone.allNotes(), isEmpty);
      expect(await phone.folder(folderX), isNull);
    });

    test('没有新变更时只探测一次，不拉取', () async {
      server.otherCreateNote(noteA, title: 'a');
      await expectSynced();
      server.requests.clear();
      await expectSynced();
      expect(server.requests.where((r) => r.contains('sync/changes')), isEmpty);
      expect(server.requests.where((r) => r.contains('sync/head')), hasLength(1));
    });

    test('fetchContentNow：用户点开还没下载的笔记，马上取这一篇', () async {
      server.otherCreateNote(noteA, title: 'a', markdown: 'A');
      // 只拉元数据：正文下载失败（断网）
      await phone.db.write(() => phone.db.applyServerNote(server.notes[noteA]!.json));
      expect(await phone.content(noteA), isNull);
      expect(await phone.engine.fetchContentNow(noteA), isTrue);
      expect((await phone.content(noteA))!.markdown, 'A');
    });
  });

  group('推送', () {
    test('离线时照样新建、修改，存在本地；联网后推上去', () async {
      server.offline = true;
      final folder = await phone.library.createFolder(name: '工作');
      final note = await phone.createNote(title: '离线写的', markdown: '正文', folderId: folder);
      expect((await phone.sync()).status, SyncStatus.offline);
      expect(await phone.pending(), hasLength(2));
      expect((await phone.content(note))!.markdown, '正文');

      server.offline = false;
      await expectSynced();
      expect(server.folders[folder]!.json['name'], '工作');
      expect(server.notes[note]!.json['folder_id'], folder);
      expect(server.notes[note]!.content['markdown'], '正文');
      final local = await phone.note(note);
      expect(local!.server, isNotNull);
      expect(local.contentVersion, 1);
      expect((await phone.content(note))!.baseVersion, 1);
      // 推完再同步什么都不推
      server.pushed.clear();
      await expectSynced();
      expect(server.pushed, isEmpty);
    });

    test('还没推上去的改动合并：新建之后改正文、改标题，只推一个 note.create，带最新的内容', () async {
      final note = await phone.createNote(title: '草稿', markdown: 'v1');
      await phone.save(note, 'v2');
      await phone.library.updateNote(note, title: '定稿');
      await phone.save(note, 'v3');
      expect(await phone.pending(), hasLength(1));
      await expectSynced();
      expect(server.pushed.single['type'], 'note.create');
      expect(server.pushed.single['markdown'], 'v3');
      expect(server.pushed.single['title'], '定稿');
    });

    test('连续保存正文只推一次，基准版本是本地正文基于的那一版', () async {
      server.otherCreateNote(noteA, markdown: 'v1');
      await expectSynced();
      await phone.save(noteA, 'v2');
      await phone.save(noteA, 'v3');
      await expectSynced();
      final content = server.pushed.where((m) => m['type'] == 'note.put_content').single;
      expect(content['base_content_version'], 1);
      expect(server.notes[noteA]!.content['markdown'], 'v3');
      expect((await phone.content(noteA))!.baseVersion, 2);
      expect((await phone.note(noteA))!.contentVersion, 2);
    });

    test('移到根下：folder_id 为 null 照样发出去', () async {
      server.other('folder.put', folderX, {'name': 'X', 'sort_key': 'a1'});
      server.otherCreateNote(noteA, folderId: folderX);
      await expectSynced();
      await phone.library.updateNote(noteA, folderId: const Value(null));
      await expectSynced();
      final meta = server.pushed.last;
      expect(meta.containsKey('folder_id'), isTrue);
      expect(meta['folder_id'], isNull);
      expect(server.notes[noteA]!.json['folder_id'], isNull);
    });

    test('响应丢了：重试用同一个变更 id、同样的内容，服务端认出是重试，不生成冲突副本', () async {
      server.otherCreateNote(noteA, markdown: 'v1');
      await expectSynced();
      await phone.save(noteA, 'v2');
      server.loseNextPushResponse = true;
      expect((await phone.sync()).status, SyncStatus.offline);
      // 等待期间又改了一次：这一次另排，不改已经发出去的那个
      await phone.save(noteA, 'v3');
      await expectSynced();
      final contents = server.pushed.where((m) => m['type'] == 'note.put_content').toList();
      expect(contents, hasLength(3));
      expect(contents[1]['mutation_id'], contents[0]['mutation_id']);
      expect(contents[1]['markdown'], 'v2');
      expect(contents[2]['markdown'], 'v3');
      expect(contents[2]['base_content_version'], 2);
      expect(server.notes[noteA]!.content['markdown'], 'v3');
      expect(await phone.notices(), isEmpty);
      expect(await phone.allNotes(), hasLength(1));
    });

    test('同一条数据串行：一批里只放一个，下一个等前一个有结果', () async {
      final note = await phone.createNote(title: 'a');
      await expectSynced();
      await phone.library.updateNote(note, pinned: true);
      await phone.library.deleteNote(note);
      await phone.library.restoreNote(note);
      server.requests.clear();
      await expectSynced();
      expect(server.requests.where((r) => r.contains('sync/push')), hasLength(3));
      expect(server.notes[note]!.json['pinned'], isTrue);
      expect(server.notes[note]!.json['deleted_at'], isNull);
    });

    test('拉取不覆盖队列里还没推上去的字段', () async {
      server.otherCreateNote(noteA, title: '原标题');
      await expectSynced();
      await phone.library.updateNote(noteA, pinned: true);
      server.other('note.put_meta', noteA, {'title': '别处改的标题'});
      // 推送暂停（写保护），只拉取
      server.pushError = (status: 503, code: 'write_protected', retryAfter: 600);
      expect((await phone.sync()).status, SyncStatus.ok);
      final local = (await phone.note(noteA))!;
      expect(local.title, '别处改的标题');
      expect(local.pinned, isTrue);
      expect(await phone.pending(), hasLength(1));
    });

    test('写保护：推送暂停到 retry_after 之后，改动留在队列里', () async {
      final note = await phone.createNote(title: 'a');
      server.pushError = (status: 503, code: 'write_protected', retryAfter: 600);
      expect((await phone.sync()).status, SyncStatus.ok);
      expect(await phone.pending(), hasLength(1));
      expect((await phone.db.readState()).pushPausedUntil, phone.now + 600000);
      expect((await phone.db.readState()).pushPauseReason, 'write_protected');
      server.pushError = null;
      server.requests.clear();
      await phone.sync();
      expect(server.requests.where((r) => r.contains('sync/push')), isEmpty);
      phone.now += 600001;
      await expectSynced();
      expect(server.notes.containsKey(note), isTrue);
    });

    test('今天的请求额度用完：整个同步暂停', () async {
      await phone.createNote(title: 'a');
      server.pushError = (status: 503, code: 'budget_exhausted', retryAfter: 3600);
      final report = await phone.sync();
      expect(report.status, SyncStatus.paused);
      server.pushError = null;
      server.requests.clear();
      expect((await phone.sync()).status, SyncStatus.paused);
      expect(server.requests, isEmpty);
    });

    test('数据库满了：新建被拒绝但留着，过一会儿再试', () async {
      server.databaseFull = true;
      final note = await phone.createNote(title: 'a', markdown: '正文');
      expect((await phone.sync()).status, SyncStatus.ok);
      final row = (await phone.pending()).single;
      expect(row.lastError, 'database_full');
      expect(row.retryAt, greaterThan(phone.now));
      expect(await phone.note(note), isNotNull);
      server.databaseFull = false;
      phone.now += const Duration(minutes: 16).inMilliseconds;
      await expectSynced();
      expect(server.notes[note]!.content['markdown'], '正文');
    });

    test('被拒绝（标题太长）：本地的改动留着、不再自动推，记一条通知；用户改好之后重新推', () async {
      server.otherCreateNote(noteA, title: '原标题');
      await expectSynced();
      await phone.library.updateNote(noteA, title: '长' * 600);
      expect((await phone.sync()).status, SyncStatus.ok);
      expect((await phone.note(noteA))!.title, '长' * 600);
      final row = (await phone.pending()).single;
      expect(row.rejectedCode, 'too_large');
      expect(row.wire, isNull);
      final notice = (await phone.notices()).single;
      expect(notice.kind, NoticeKind.rejected);
      expect(notice.entityId, noteA);
      expect(notice.code, 'too_large');
      expect(await phone.library.watchRejected().first, hasLength(1));

      // 不会自己反复重推
      server.pushed.clear();
      await phone.sync();
      expect(server.pushed, isEmpty);
      // 别处改了标题：拉取也不覆盖用户还没改好的标题
      server.other('note.put_meta', noteA, {'title': '别处改的'});
      await phone.sync();
      expect((await phone.note(noteA))!.title, '长' * 600);

      await phone.library.updateNote(noteA, title: '改短了');
      expect((await phone.pending()).single.rejectedCode, isNull);
      expect((await phone.pending()).single.mutationId, isNot(row.mutationId));
      expect((await phone.notices()).single.seen, isTrue);
      await expectSynced();
      expect(server.notes[noteA]!.json['title'], '改短了');
    });

    test('被拒绝的新建笔记不删：内容留在本地，用户改好之后推上去', () async {
      final note = await phone.createNote(title: '长' * 600, markdown: '辛苦写的正文');
      await phone.sync();
      expect(server.notes.containsKey(note), isFalse);
      expect((await phone.content(note))!.markdown, '辛苦写的正文');
      expect((await phone.pending()).single.rejectedCode, 'too_large');
      await phone.library.updateNote(note, title: '短标题');
      await expectSynced();
      expect(server.notes[note]!.json['title'], '短标题');
      expect(server.notes[note]!.content['markdown'], '辛苦写的正文');
    });

    test('用户放弃被拒绝的改动：恢复成服务端的样子；从没推上去的新建笔记这时才删掉', () async {
      server.otherCreateNote(noteA, title: '原标题');
      await expectSynced();
      await phone.library.updateNote(noteA, title: '长' * 600);
      final created = await phone.createNote(title: '长' * 600, markdown: 'x');
      await phone.sync();
      expect(await phone.library.watchRejected().first, hasLength(2));

      await phone.library.discardRejected(noteA);
      expect((await phone.note(noteA))!.title, '原标题');
      await phone.library.discardRejected(created);
      expect(await phone.note(created), isNull);
      expect(await phone.pending(), isEmpty);
      expect((await phone.notices()).every((n) => n.seen), isTrue);
    });

    test('正文被拒绝后放弃：等下次同步重新下载服务端的正文', () async {
      server.otherCreateNote(noteA, markdown: '服务端的正文');
      await expectSynced();
      await phone.save(noteA, '本地的正文');
      // 用 400（整个请求被拒）模拟正文超长
      await phone.db.write(() async {
        final row = (await phone.pending()).single;
        await (phone.db.update(phone.db.pendingMutations)..where((t) => t.seq.equals(row.seq))).write(
          const PendingMutationsCompanion(rejectedCode: Value('too_large')),
        );
      });
      expect((await phone.content(noteA))!.markdown, '本地的正文');
      await phone.library.discardRejected(noteA);
      await expectSynced();
      expect((await phone.content(noteA))!.markdown, '服务端的正文');
    });

    test('一批整个被 400 拒绝：改成一个一个推，只停下有问题的那个，其余照常推上去', () async {
      server.otherCreateNote(noteA, title: 'a');
      server.otherCreateNote(noteB, title: 'b');
      await expectSynced();
      await phone.library.updateNote(noteA, title: '新的 a');
      await phone.library.updateNote(noteB, title: '超' * 3000);
      await phone.sync();
      expect(server.notes[noteA]!.json['title'], '新的 a');
      expect(server.notes[noteB]!.json['title'], 'b');
      expect((await phone.note(noteB))!.title, '超' * 3000);
      expect((await phone.pending()).single.rejectedCode, 'invalid_request');
    });

    test('彻底删除文件夹：本地马上删掉整棵树，服务端只推一个 folder.purge', () async {
      server.other('folder.put', folderX, {'name': 'X', 'sort_key': 'a1'});
      server.other('folder.put', folderY, {'name': 'Y', 'sort_key': 'a1', 'parent_id': folderX});
      server.otherCreateNote(noteA, folderId: folderY);
      await expectSynced();
      final local = await phone.createNote(title: '本地新建、没推过', folderId: folderY);
      await phone.library.purgeFolder(folderX);
      expect(await phone.allNotes(), isEmpty);
      expect((await phone.pending()).single.type, 'folder.purge');
      await expectSynced();
      expect(server.folders, isEmpty);
      expect(server.notes, isEmpty);
      expect(server.pushed.where((m) => m['id'] == local), isEmpty);
    });

    test('只在本地有过的笔记彻底删除：什么都不用推', () async {
      final note = await phone.createNote(title: 'a');
      await phone.library.purgeNote(note);
      expect(await phone.pending(), isEmpty);
    });
  });

  group('冲突矩阵（第 7.1 节）', () {
    setUp(() async {
      server.other('folder.put', folderX, {'name': 'X', 'sort_key': 'a1'});
      server.otherCreateNote(noteA, title: '周会', markdown: 'v1', folderId: folderX);
      await expectSynced();
    });

    test('改正文 × 改正文：先到的生效，后到的生成冲突副本，原笔记换成服务端的版本', () async {
      phone.now = DateTime(2026, 11, 30, 9, 5).millisecondsSinceEpoch;
      await phone.save(noteA, '手机上的改动');
      server.otherSaveContent(noteA, 'Web 上的改动');
      final report = await phone.sync();
      expect(report.status, SyncStatus.ok);
      expect(report.conflicts, 1);
      expect(await phone.pending(), isEmpty);

      expect((await phone.content(noteA))!.markdown, 'Web 上的改动');
      expect(server.notes[noteA]!.content['markdown'], 'Web 上的改动');
      final copy = (await phone.allNotes()).singleWhere((n) => n.id != noteA);
      expect(copy.title, '周会（冲突副本 11-30 09:05）');
      expect(copy.folderId, folderX);
      expect((await phone.content(copy.id))!.markdown, '手机上的改动');
      expect(server.notes[copy.id]!.content['markdown'], '手机上的改动');
      final notice = (await phone.notices()).single;
      expect(notice.kind, NoticeKind.conflictCopy);
      expect(notice.entityId, copy.id);
    });

    test('冲突副本的标题跟实例的语言；没有标题时用「无标题」', () async {
      final english = Device(server, owner: 'en', language: 'en');
      addTearDown(english.close);
      await english.sync();
      english.now = DateTime(2026, 1, 2, 3, 4).millisecondsSinceEpoch;
      await english.library.updateNote(noteA, title: '');
      await english.save(noteA, 'mine');
      server.otherSaveContent(noteA, 'theirs');
      await english.sync();
      final copy = (await english.allNotes()).singleWhere((n) => n.id != noteA);
      expect(copy.title, 'Untitled (conflicted copy 01-02 03:04)');
    });

    test('改正文 × 改标题、移动、置顶：都生效，不算冲突', () async {
      await phone.save(noteA, '手机上的正文');
      server.other('note.put_meta', noteA, {'title': '新标题', 'pinned': true, 'folder_id': null});
      await expectSynced();
      expect(server.notes[noteA]!.content['markdown'], '手机上的正文');
      final local = (await phone.note(noteA))!;
      expect(local.title, '新标题');
      expect(local.pinned, isTrue);
      expect(local.folderId, isNull);
      expect(await phone.allNotes(), hasLength(1));
    });

    test('改标题 × 改标题：后到的生效', () async {
      server.other('note.put_meta', noteA, {'title': 'Web 先改'});
      await phone.library.updateNote(noteA, title: '手机后到');
      await expectSynced();
      expect(server.notes[noteA]!.json['title'], '手机后到');
      expect((await phone.note(noteA))!.title, '手机后到');
    });

    test('改正文 × 进回收站：都生效，笔记在回收站里、内容是最新的，提示用户', () async {
      await phone.save(noteA, '手机上的正文');
      server.other('note.delete', noteA);
      await expectSynced();
      expect(server.notes[noteA]!.content['markdown'], '手机上的正文');
      expect(server.notes[noteA]!.json['deleted_at'], isNotNull);
      expect((await phone.note(noteA))!.deletedAt, isNotNull);
      final notice = (await phone.notices()).single;
      expect(notice.kind, NoticeKind.trashedElsewhere);
      expect(notice.entityId, noteA);
    });

    test('改正文 × 彻底删除：收到 gone，本地的版本另存为新笔记', () async {
      await phone.save(noteA, '手机上的正文');
      server.other('note.purge', noteA);
      await expectSynced();
      expect(await phone.note(noteA), isNull);
      final saved = (await phone.allNotes()).single;
      expect(saved.title, '周会');
      expect(server.notes[saved.id]!.content['markdown'], '手机上的正文');
      expect((await phone.notices()).single.kind, NoticeKind.savedAsNew);
    });

    test('彻底删除 × 只改了元数据：本地跟着删掉', () async {
      await phone.library.updateNote(noteA, pinned: true);
      server.other('note.purge', noteA);
      await expectSynced();
      expect(await phone.allNotes(), isEmpty);
      expect(await phone.notices(), isEmpty);
    });

    test('在文件夹里新建 × 删除这个文件夹：笔记改放到根下（adjusted）', () async {
      final note = await phone.createNote(title: '新的', folderId: folderX);
      server.other('folder.delete', folderX);
      await expectSynced();
      expect(server.notes[note]!.json['folder_id'], isNull);
      expect((await phone.note(note))!.folderId, isNull);
      expect((await phone.folder(folderX))!.deletedAt, isNotNull);
    });

    test('X 移到 Y 下 × Y 移到 X 下：后到的成环，被拒绝，恢复原样', () async {
      server.other('folder.put', folderY, {'name': 'Y', 'sort_key': 'a2'});
      await expectSynced();
      server.other('folder.put', folderY, {'parent_id': folderX});
      await phone.library.moveFolder(folderX, parentId: folderY, sortKey: 'a1');
      await phone.sync();
      expect(server.folders[folderX]!.json['parent_id'], isNull);
      expect((await phone.folder(folderY))!.parentId, folderX);
      final notice = (await phone.notices()).single;
      expect(notice.kind, NoticeKind.rejected);
      expect(notice.entity, 'folder');
      // 用户放弃这次移动：恢复原样
      await phone.library.discardRejected(folderX);
      expect((await phone.folder(folderX))!.parentId, isNull);
      expect(await phone.pending(), isEmpty);
    });

    test('都新建了「工作」文件夹：两个都保留', () async {
      server.other('folder.put', folderY, {'name': '工作', 'sort_key': 'a2'});
      await phone.library.createFolder(name: '工作');
      await expectSynced();
      expect(server.folders.values.where((f) => f.json['name'] == '工作'), hasLength(2));
      expect(await phone.db.select(phone.db.folders).get(), hasLength(3));
    });

    test('恢复 × 彻底删除：彻底删除生效', () async {
      await phone.library.deleteNote(noteA);
      await expectSynced();
      await phone.library.restoreNote(noteA);
      server.other('note.purge', noteA);
      await expectSynced();
      expect(await phone.allNotes(), isEmpty);
      expect(server.notes, isEmpty);
    });
  });

  group('全量重同步（第 8 节）', () {
    test('纪元变了：服务端没有的删掉，有改动的作为新建推上去，改过的正文和服务端不同的另存为冲突副本', () async {
      server.otherCreateNote(noteA, title: 'A', markdown: 'a1');
      server.otherCreateNote(noteB, title: 'B', markdown: 'b1');
      const noteC = '0192f3a4-0000-7000-8000-00000000000c';
      const noteD = '0192f3a4-0000-7000-8000-00000000000d';
      server.otherCreateNote(noteC, title: 'C', markdown: 'c1');
      server.otherCreateNote(noteD, title: 'D', markdown: 'd1');
      await expectSynced();

      // 本地：改 A 的正文（服务端恢复后内容不同）、改 B 的正文（和服务端恢复后一样）、改 C 的标题；D 不动
      await phone.save(noteA, 'a-本地');
      await phone.save(noteB, 'b-同样');
      await phone.library.updateNote(noteC, title: 'C-本地');
      final local = await phone.createNote(title: '本地新建');

      // 服务端被恢复到过去：C、D 不见了（也没有墓碑），A 的版本号回到 1 之后又被改成 2，B 恰好是 b-同样
      server.pushError = (status: 503, code: 'write_protected', retryAfter: 60);
      server.notes.remove(noteC);
      server.notes.remove(noteD);
      server.otherSaveContent(noteA, 'a-别处');
      server.notes[noteA]!.json['content_version'] = 1;
      server.otherSaveContent(noteB, 'b-同样');
      server.notes[noteB]!.json['content_version'] = 1;
      server.epoch = 2;
      expect((await phone.sync()).status, SyncStatus.ok);
      expect((await phone.db.readState()).resyncGen, isNull);
      expect((await phone.db.readState()).epoch, 2);

      expect(await phone.note(noteD), isNull);
      // A：另存成冲突副本，原笔记是服务端的内容
      expect((await phone.content(noteA))!.markdown, 'a-别处');
      final copies = (await phone.allNotes()).where((n) => n.title.startsWith('A（冲突副本')).toList();
      expect(copies, hasLength(1));
      expect((await phone.content(copies.single.id))!.markdown, 'a-本地');
      // B：内容一样，不用推了
      final pendingIds = (await phone.pending()).map((p) => p.entityId).toSet();
      expect(pendingIds.contains(noteB), isFalse);
      // C：服务端没有了，但本地改过，作为新建推上去
      expect((await phone.note(noteC))!.server, isNull);

      server.pushError = null;
      phone.now += 61000;
      await expectSynced();
      expect(server.notes[noteC]!.json['title'], 'C-本地');
      expect(server.notes[noteC]!.content['markdown'], 'c1');
      expect(server.notes.containsKey(local), isTrue);
      expect(server.notes[copies.single.id]!.content['markdown'], 'a-本地');
    });

    for (final (name, version) in [('相同', 1), ('更低', 0)]) {
      test('服务端恢复到过去：本地没改过的正文也重新下载，版本号$name时也一样', () async {
        server.otherCreateNote(noteA, title: 'A', markdown: 'a-1');
        server.otherCreateNote(noteB, title: 'B', markdown: 'b-1');
        await expectSynced();
        if (version == 0) {
          server.otherSaveContent(noteA, 'a-恢复后没有了');
          await expectSynced();
        }
        // 恢复之后在别处写成了另一份第 1 版；手机上只改了 B 的标题
        server.notes[noteA]!.content['markdown'] = 'a-恢复后的';
        server.notes[noteA]!.json['content_version'] = 1;
        await phone.library.updateNote(noteB, title: 'B-本地');
        server.epoch = 2;
        await expectSynced();
        expect((await phone.content(noteA))!.markdown, 'a-恢复后的');
        expect((await phone.content(noteA))!.baseVersion, 1);
        expect((await phone.content(noteB))!.markdown, 'b-1');
        expect(server.notes[noteB]!.json['title'], 'B-本地');
      });
    }

    test('服务端恢复到过去：正文还没重新下载就断网，照样能看；接着写的另存副本，不丢', () async {
      server.otherCreateNote(noteA, title: 'A', markdown: 'a-1');
      await expectSynced();
      server.notes[noteA]!.content['markdown'] = 'a-恢复后的';
      server.epoch = 2;
      server.failContents = true;
      expect((await phone.sync()).status, isNot(SyncStatus.ok));
      expect((await phone.content(noteA))!.markdown, 'a-1');
      await phone.save(noteA, 'a-接着写的');
      server.failContents = false;
      phone.now += 61000;
      await expectSynced();
      expect((await phone.content(noteA))!.markdown, 'a-恢复后的');
      final copy = (await phone.allNotes()).singleWhere((n) => n.id != noteA);
      expect((await phone.content(copy.id))!.markdown, 'a-接着写的');
    });

    test('游标失效（410，离线太久）：从头拉，本地没改过、服务端已删的去掉', () async {
      server.otherCreateNote(noteA, title: 'A');
      server.otherCreateNote(noteB, title: 'B');
      await expectSynced();
      server.other('note.purge', noteB);
      server.otherCreateNote('0192f3a4-0000-7000-8000-00000000000c', title: 'C');
      server.expireTombstones();
      server.otherCreateNote('0192f3a4-0000-7000-8000-00000000000e', title: 'E');
      await expectSynced();
      final titles = (await phone.allNotes()).map((n) => n.title).toSet();
      expect(titles, {'A', 'C', 'E'});
    });

    test('服务端的序号比本地的游标还小（数据库被恢复）也全量重同步', () async {
      server.otherCreateNote(noteA, title: 'A');
      server.otherCreateNote(noteB, title: 'B');
      await expectSynced();
      server.notes.remove(noteB);
      server.seq = 1;
      await expectSynced();
      expect((await phone.allNotes()).map((n) => n.id), [noteA]);
    });
  });

  group('其它', () {
    test('租约：别的连接正在同步时这次不做；租约过期后可以接手', () async {
      final background = Device(server, owner: 'background', db: phone.db);
      background.now = phone.now;
      final changed = await phone.db.customUpdate(
        'UPDATE sync_lease SET owner = ?, expires_at = ? WHERE id = 1',
        variables: [Variable.withString('background'), Variable.withInt(phone.now + 120000)],
      );
      expect(changed, 1);
      expect((await phone.sync()).status, SyncStatus.busy);
      phone.now += 120001;
      expect((await phone.sync()).status, SyncStatus.ok);
      // 同步完放掉租约，后台马上能拿到
      background.now = phone.now;
      expect((await background.sync()).status, SyncStatus.ok);
    });

    test('地址上换了实例：拒绝同步，什么都不推', () async {
      await phone.createNote(title: 'a');
      server.metaInstanceId = '0192f3a4-ffff-7fff-8fff-ffffffffffff';
      expect((await phone.sync()).status, SyncStatus.instanceChanged);
      expect(server.pushed, isEmpty);
      expect(await phone.pending(), hasLength(1));
    });

    test('实例和 App 不能一起用：拒绝同步，什么都不推；下次同步再查 meta', () async {
      await phone.createNote(title: 'a');
      for (final status in [SyncStatus.serverTooOld, SyncStatus.appTooOld]) {
        final engine = SyncEngine(
          db: phone.db,
          api: server.client(),
          instanceId: instanceId,
          owner: 'phone',
          clock: () => phone.now,
          compatibility: (meta) => status,
        );
        expect((await engine.sync()).status, status);
      }
      expect(server.pushed, isEmpty);
      expect(await phone.pending(), hasLength(1));
      // 没记下核对的时间：每次同步都重新读 meta，实例更新之后马上能用
      expect(server.requests.where((r) => r.endsWith('/meta')), hasLength(2));
      expect((await phone.sync()).status, SyncStatus.ok);
      expect(server.pushed, hasLength(1));
    });

    test('遇到实例没有的接口（unknown_endpoint）：按实例版本太旧处理', () async {
      await phone.createNote(title: 'a');
      server.pushError = (status: 404, code: 'unknown_endpoint', retryAfter: null);
      expect((await phone.sync()).status, SyncStatus.serverTooOld);
      expect(await phone.pending(), hasLength(1));
    });

    test('meta 隔一段时间才核对一次', () async {
      await expectSynced();
      await expectSynced();
      expect(server.requests.where((r) => r.endsWith('/meta')), hasLength(1));
      phone.now += const Duration(hours: 1).inMilliseconds;
      await expectSynced();
      expect(server.requests.where((r) => r.endsWith('/meta')), hasLength(2));
    });

    test('会话失效：要重新登录，本地的改动留着', () async {
      await expectSynced();
      await phone.createNote(title: 'a');
      server.unauthenticated = true;
      expect((await phone.sync()).status, SyncStatus.needsLogin);
      expect(await phone.pending(), hasLength(1));
    });

    test('服务端的状态记在 server 列里，和接口的 JSON 一致', () async {
      server.otherCreateNote(noteA, title: 'A', markdown: 'x');
      await expectSynced();
      final snapshot = jsonDecode((await phone.note(noteA))!.server!) as Map<String, Object?>;
      expect(snapshot, server.notes[noteA]!.json);
    });
  });
}
