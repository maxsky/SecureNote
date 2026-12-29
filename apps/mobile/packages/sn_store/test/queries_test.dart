// 界面用的列表查询和文件夹树：排序和筛选和服务端、Web 的规则一致；每条列表查询都走索引（没有 USE TEMP B-TREE）；
// 旧版本（1、2、3）的库升级后有这些索引、列和表。
import 'dart:io';

import 'package:drift/drift.dart' hide isNull, isNotNull;
import 'package:drift/native.dart';
import 'package:sn_store/sn_store.dart';
import 'package:sqlite3/sqlite3.dart' as sqlite;
import 'package:test/test.dart';

import 'support/device.dart';
import 'support/fake_server.dart';

void main() {
  late Device phone;

  setUp(() => phone = Device(FakeServer()));
  tearDown(() => phone.close());

  Future<String> note(String title, {String? folderId, String markdown = '', bool pinned = false}) async {
    phone.now += 1000;
    final id = await phone.createNote(title: title, folderId: folderId, markdown: markdown);
    if (pinned) await phone.library.updateNote(id, pinned: true);
    return id;
  }

  Future<List<String>> titles({
    String? folderId,
    bool recent = false,
    NoteOrder order = NoteOrder.updatedDesc,
    int limit = 50,
  }) async => [
    for (final item in await phone.db.notesIn(
      scope: recent ? const RecentNotes() : FolderNotes(folderId),
      order: order,
      limit: limit,
    ))
      item.title,
  ];

  group('笔记列表', () {
    test('置顶的在前，再按编辑时间（或创建时间）排；升序、降序都对', () async {
      await note('一');
      await note('二', pinned: true);
      final three = await note('三');
      await note('四', pinned: true);
      // 改标题算编辑：「三」变成最近编辑的
      phone.now += 1000;
      await phone.library.updateNote(three, title: '三改');
      expect(await titles(), ['四', '二', '三改', '一']);
      expect(await titles(order: NoteOrder.updatedAsc), ['二', '四', '一', '三改']);
      expect(await titles(order: NoteOrder.createdDesc), ['四', '二', '三改', '一']);
      expect(await titles(order: NoteOrder.createdAsc), ['二', '四', '一', '三改']);
    });

    test('按标题排时不排序、不限数量（App 按拼音排）', () async {
      for (final title in ['b', 'a', 'c']) {
        await note(title);
      }
      expect((await titles(order: NoteOrder.titleAsc, limit: 1))..sort(), ['a', 'b', 'c']);
    });

    test('多取一篇：超过条数时知道后面还有，置顶的不够时用其余的补', () async {
      for (var i = 0; i < 3; i++) {
        await note('置顶$i', pinned: true);
      }
      for (var i = 0; i < 3; i++) {
        await note('普通$i');
      }
      expect(await titles(limit: 2), ['置顶2', '置顶1', '置顶0']);
      expect(await titles(limit: 4), ['置顶2', '置顶1', '置顶0', '普通2', '普通1']);
      expect(await titles(limit: 6), hasLength(6));
    });

    test('文件夹里只有它自己的笔记，最外层只有没放进文件夹的；「最新」里没有进了回收站的，也没有在已删除的文件夹（及其下级）里的', () async {
      final work = await phone.library.createFolder(name: '工作');
      final sub = await phone.library.createFolder(name: '项目', parentId: work);
      final other = await phone.library.createFolder(name: '生活');
      await note('根下的');
      await note('工作的', folderId: work);
      await note('项目的', folderId: sub);
      await note('生活的', folderId: other);
      final gone = await note('删掉的');
      await phone.library.deleteNote(gone);
      expect(await titles(folderId: work), ['工作的']);
      expect(await titles(), ['根下的']);
      expect((await titles(recent: true))..sort(), ['工作的', '根下的', '生活的', '项目的']..sort());

      await phone.library.deleteFolder(work);
      expect((await titles(recent: true))..sort(), ['根下的', '生活的']..sort());
      // 恢复之后又回来了
      await phone.library.restoreFolder(work);
      expect(await titles(recent: true), hasLength(4));
    });

    test('「最新」只按编辑时间，不看置顶，也不跟排序的偏好；条数的规则一样', () async {
      final work = await phone.library.createFolder(name: '工作');
      await note('一', pinned: true);
      await note('二', folderId: work);
      await note('三', pinned: true);
      await note('四');
      expect(await titles(recent: true), ['四', '三', '二', '一']);
      expect(await titles(recent: true, order: NoteOrder.titleAsc), ['四', '三', '二', '一']);
      expect(await titles(recent: true, order: NoteOrder.createdAsc), ['四', '三', '二', '一']);
      expect(await titles(recent: true, limit: 2), ['四', '三', '二']);
    });
  });

  group('回收站', () {
    test('只列直接进了回收站的：已删除的文件夹里单独删过的不列，文件夹恢复后才出现；最近删的在前', () async {
      final work = await phone.library.createFolder(name: '工作');
      final inside = await note('文件夹里的', folderId: work);
      final loose = await note('根下的');
      phone.now += 1000;
      await phone.library.deleteNote(inside);
      phone.now += 1000;
      await phone.library.deleteNote(loose);
      phone.now += 1000;
      await phone.library.deleteFolder(work);

      var trash = await phone.db.trash(limit: 50);
      expect(trash.folders.map((f) => f.name), ['工作']);
      expect(trash.notes.map((n) => n.title), ['根下的']);

      await phone.library.restoreFolder(work);
      trash = await phone.db.trash(limit: 50);
      expect(trash.folders, isEmpty);
      expect(trash.notes.map((n) => n.title), ['根下的', '文件夹里的']);
      expect(trash.hasMoreNotes, isFalse);
      expect((await phone.db.trash(limit: 1)).hasMoreNotes, isTrue);
    });
  });

  group('搜索', () {
    test('三个字以上走全文索引，标题、正文都搜；一两个字逐篇找；英文不分大小写；回收站里的搜不到；最近编辑的在前', () async {
      await note('周会记录', markdown: '讨论了 SecureNote 的发布计划');
      await note('购物清单', markdown: '牛奶、面包');
      final gone = await note('旧的周会', markdown: '发布计划');
      await phone.library.deleteNote(gone);
      Future<List<String>> search(String keyword) async => [
        for (final item in await phone.db.searchNotes(keyword, limit: 50)) item.title,
      ];

      expect(await search('发布计划'), ['周会记录']);
      expect(await search('securenote'), ['周会记录']);
      expect(await search('周会'), ['周会记录']);
      expect(await search('奶'), ['购物清单']);
      expect(await search('清单'), ['购物清单']);
      expect(await search('  '), isEmpty);
      // 引号不会破坏全文索引的查询
      expect(await search('"发布'), isEmpty);
      await note('周会二', markdown: '周会');
      expect(await search('周会'), ['周会二', '周会记录']);
    });
  });

  group('通知、被拒绝的、待推送', () {
    test('没看过的通知新的在前，看过的不再出现；待推送的条数', () async {
      await phone.db.addNotice(NoticeKind.conflictCopy, entityId: 'a', title: '一', now: 1);
      await phone.db.addNotice(NoticeKind.trashedElsewhere, entityId: 'b', title: '二', now: 2);
      var notices = await phone.db.watchNotices().first;
      expect(notices.map((n) => n.title), ['二', '一']);
      await phone.db.markNoticeSeen(notices.first.id);
      notices = await phone.db.watchNotices().first;
      expect(notices.map((n) => n.title), ['一']);

      await note('一篇');
      expect(await phone.db.watchPendingCount().first, 1);
      expect(await phone.db.watchRejectedIds().first, isEmpty);
    });
  });

  group('索引', () {
    test('每条列表查询都走索引：查询计划里没有 USE TEMP B-TREE', () async {
      final plans = <String>[];
      for (final (sql, variables) in LibraryQueries.listQueriesForTest) {
        final rows = await phone.db.customSelect('EXPLAIN QUERY PLAN $sql', variables: variables).get();
        final plan = rows.map((row) => row.read<String>('detail')).join('\n');
        plans.add(plan);
        expect(plan, isNot(contains('TEMP B-TREE')), reason: '$sql\n$plan');
        // 笔记表不能整表扫
        expect(plan, isNot(matches(RegExp(r'SCAN notes\b(?! USING)'))), reason: '$sql\n$plan');
      }
      expect(plans, hasLength(11));
    });

    /// 新建一个库，退回第 [version] 版的样子（去掉之后各版加的东西），关掉。返回库文件
    Future<File> oldStore(int version, {int cursor = 0}) async {
      driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
      final dir = Directory.systemTemp.createTempSync('sn-migrate-');
      addTearDown(() => dir.deleteSync(recursive: true));
      final file = File('${dir.path}/old.sn');
      final db = StoreDatabase(NativeDatabase(file, setup: (raw) => StoreDatabase.configure(raw)));
      await db.writeState(SyncStateCompanion(cursor: Value(cursor), metaCheckedAt: const Value(1)));
      if (version < 13) await db.customStatement('ALTER TABLE sync_state DROP COLUMN vault_password_reset');
      if (version < 12) await db.customStatement('ALTER TABLE sync_state DROP COLUMN external_image_proxy');
      if (version == 10) await db.customStatement('ALTER TABLE otp_seen DROP COLUMN digest');
      if (version < 10) {
        for (final column in ['otp_id', 'otp_capable', 'otp_epoch', 'otp_cursor', 'otp_after', 'otp_resync_gen']) {
          await db.customStatement('ALTER TABLE sync_state DROP COLUMN $column');
        }
        await db.customStatement('DROP TABLE otp_items');
        await db.customStatement('DROP TABLE otp_seen');
      }
      if (version < 9) await db.customStatement('ALTER TABLE sync_state DROP COLUMN zone_move');
      if (version < 8) {
        for (final column in _cacheColumnsV8) {
          await db.customStatement('ALTER TABLE attachment_cache DROP COLUMN $column');
        }
      }
      if (version < 7) {
        for (final column in _uploadColumnsV7) {
          await db.customStatement('ALTER TABLE uploads DROP COLUMN $column');
        }
      }
      if (version < 6) {
        for (final index in ['pending_scope', 'vault_folders_parent', 'vault_notes_folder']) {
          await db.customStatement('DROP INDEX $index');
        }
        await db.customStatement('ALTER TABLE pending_mutations DROP COLUMN scope');
        await db.customStatement('ALTER TABLE sync_notices DROP COLUMN scope');
        for (final column in ['vault_epoch', 'vault_cursor', 'vault_resync_gen', 'vault_vk_id']) {
          await db.customStatement('ALTER TABLE sync_state DROP COLUMN $column');
        }
        for (final table in ['vault_folders', 'vault_notes', 'vault_contents', 'vault_attachments']) {
          await db.customStatement('DROP TABLE $table');
        }
      }
      if (version < 5) {
        await db.customStatement('ALTER TABLE sync_state DROP COLUMN shares_enabled');
        await db.customStatement('DROP TABLE share_links');
      }
      if (version < 4) {
        for (final column in ['attachments_enabled', 'attachment_max_bytes', 'allow_video_upload']) {
          await db.customStatement('ALTER TABLE sync_state DROP COLUMN $column');
        }
        await db.customStatement('DROP TABLE uploads');
        await db.customStatement('DROP TABLE attachment_cache');
        await db.customStatement('DELETE FROM sync_lease WHERE id = 2');
      }
      if (version < 3) await db.customStatement('ALTER TABLE sync_state DROP COLUMN push_pause_reason');
      if (version < 2) {
        for (final name in [
          'notes_list_updated',
          'notes_list_created',
          'notes_folder_updated',
          'notes_folder_created',
          'notes_trash',
          'folders_trash',
        ]) {
          await db.customStatement('DROP INDEX $name');
        }
      }
      await db.customStatement('PRAGMA user_version = $version');
      await db.close();
      return file;
    }

    StoreDatabase reopen(File file) =>
        StoreDatabase(NativeDatabase(file, setup: (raw) => StoreDatabase.configure(raw)));

    /// 不经过 drift 打开（不触发升级），往旧库里放数据
    sqlite.Database reopenRaw(File file) => sqlite.sqlite3.open(file.path);

    test('旧版本（1）的库打开时补上列表的索引', () async {
      final db = reopen(await oldStore(1));
      await db.readState();
      final indexes = await db
          .customSelect(
            "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE '%_trash' OR name LIKE 'notes_%'",
          )
          .map((row) => row.read<String>('name'))
          .get();
      expect(indexes, containsAll(['notes_list_updated', 'notes_folder_created', 'notes_trash', 'folders_trash']));
      expect((await db.readState()).pushPauseReason, isNull);
      await db.close();
    });

    test('版本 2 的库打开时补上推送暂停的原因这一列，原有数据还在', () async {
      final db = reopen(await oldStore(2, cursor: 42));
      expect((await db.readState()).cursor, 42);
      await db.writeState(const SyncStateCompanion(pushPauseReason: Value('quota_exhausted')));
      expect((await db.readState()).pushPauseReason, 'quota_exhausted');
      await db.close();
    });

    test('版本 3 的库打开时补上附件的表和列、上传的租约，下次同步重新核对 meta', () async {
      final db = reopen(await oldStore(3, cursor: 7));
      final state = await db.readState();
      expect(state.cursor, 7);
      expect(state.metaCheckedAt, isNull);
      expect(state.attachmentsEnabled, isNull);
      expect(await db.select(db.uploads).get(), isEmpty);
      expect(await db.select(db.attachmentCache).get(), isEmpty);
      expect((await db.select(db.syncLease).get()).map((row) => row.id), [1, 2]);
      await db.close();
    });

    test('版本 4 的库打开时补上能不能分享这一列、分享链接的表，下次同步重新核对 meta', () async {
      final db = reopen(await oldStore(4, cursor: 9));
      final state = await db.readState();
      expect(state.cursor, 9);
      expect(state.metaCheckedAt, isNull);
      expect(state.sharesEnabled, isNull);
      await db.rememberShareLink(id: 's1', noteId: 'n1', url: 'https://x/s/s1#t', expiresAt: 100, createdAt: 1);
      expect(await db.knownShareLinks(noteId: 'n1', now: 2), {'s1': 'https://x/s/s1#t'});
      await db.close();
    });

    test('版本 6 的库打开时补上上传队列的作用域和私密附件的三样密文，原来排着的算普通附件', () async {
      final file = await oldStore(6, cursor: 11);
      final old = reopenRaw(file);
      old.execute(
        "INSERT INTO uploads (id, name, mime, kind, size, created_at) VALUES ('u1', 'a.png', 'image/png', 'image', 1, 1)",
      );
      old.close();
      final db = reopen(file);
      expect((await db.readState()).cursor, 11);
      final row = (await db.select(db.uploads).get()).single;
      expect((row.id, row.scope, row.metaEnc, row.wrappedDek, row.noncePrefix), ('u1', 'normal', null, null, null));
      await db.close();
    });

    test('版本 9 的库打开时建好验证码器的表和流的状态（都是空的），原有数据还在', () async {
      final file = await oldStore(9, cursor: 42);
      final db = reopen(file);
      final state = await db.readState();
      expect(state.cursor, 42);
      expect(
        (state.otpId, state.otpEpoch, state.otpCursor, state.otpAfter, state.otpResyncGen),
        (null, null, 0, null, null),
      );
      expect(await db.otpItemList(), isEmpty);
      await db.writeOtpItem('0192f3a4-0000-7000-8000-0000000c0001', 1, Uint8List.fromList([1, 2, 3]));
      final row = (await db.otpItemList()).single;
      expect((row.version, row.base, row.dirty), (1, 0, true));
      expect(row.envelope, [1, 2, 3]);
      await db.noteOtpVersion(row.id, 4, Uint8List.fromList([4]));
      expect(await db.otpSeenVersion(row.id), 4);
      expect((await db.otpSeenRow(row.id))?.digest, otpDigest(Uint8List.fromList([4])));
      await db.close();
    });

    test('版本 10 的库打开时给见过的版本补上摘要这一列（原有的记录没有摘要，同一版再见到时补上）', () async {
      final file = await oldStore(10, cursor: 42);
      final old = reopenRaw(file);
      old.execute("INSERT INTO otp_seen (id, max_version) VALUES ('o1', 3)");
      old.close();
      final db = reopen(file);
      expect((await db.readState()).cursor, 42);
      final row = await db.otpSeenRow('o1');
      expect(row?.maxVersion, 3);
      expect(row?.digest, isNull);
      // 更旧的不动；同一版补上摘要；之后同一版的另一份不改摘要
      await db.noteOtpVersion('o1', 2, Uint8List.fromList([2]));
      expect((await db.otpSeenRow('o1'))?.digest, isNull);
      await db.noteOtpVersion('o1', 3, Uint8List.fromList([3]));
      expect((await db.otpSeenRow('o1'))?.digest, otpDigest(Uint8List.fromList([3])));
      await db.noteOtpVersion('o1', 3, Uint8List.fromList([9]));
      expect((await db.otpSeenRow('o1'))?.digest, otpDigest(Uint8List.fromList([3])));
      await db.noteOtpVersion('o1', 5, Uint8List.fromList([5]));
      final newer = await db.otpSeenRow('o1');
      expect(newer?.maxVersion, 5);
      expect(newer?.digest, otpDigest(Uint8List.fromList([5])));
      await db.close();
    });

    test('版本 11 的库打开时补上能不能代取外部图片这一列，下次同步重新核对 meta，原有数据还在', () async {
      final db = reopen(await oldStore(11, cursor: 42));
      final state = await db.readState();
      expect(state.cursor, 42);
      expect(state.externalImageProxy, isNull);
      expect(state.metaCheckedAt, isNull);
      await db.close();
    });

    test('版本 12 的库打开时补上能不能凭恢复密钥设二级密码这一列，下次同步重新核对 meta，原有数据还在', () async {
      final db = reopen(await oldStore(12, cursor: 42));
      final state = await db.readState();
      expect(state.cursor, 42);
      expect(state.vaultPasswordReset, isNull);
      expect(state.metaCheckedAt, isNull);
      await db.close();
    });

    test('版本 8 的库打开时补上移动的记录这一列（没有记录），原有数据还在', () async {
      final file = await oldStore(8, cursor: 42);
      final db = reopen(file);
      final state = await db.readState();
      expect(state.cursor, 42);
      expect(state.zoneMove, isNull);
      await db.writeState(const SyncStateCompanion(zoneMove: Value('{"v":1}')));
      expect((await db.readState()).zoneMove, '{"v":1}');
      await db.close();
    });

    test('版本 7 的库打开时补上缓存文件的钥匙：私密附件的（记过的、排着的）标成 vault，普通的没有钥匙（明文）', () async {
      final file = await oldStore(7);
      final old = reopenRaw(file);
      old.execute(
        "INSERT INTO vault_attachments (id, status, size, meta_enc, wrapped_dek, nonce_prefix, has_thumb, created_at, change_seq) "
        "VALUES ('v1', 'committed', 10, 'm', 'w', 'n', 0, 1, 1)",
      );
      old.execute(
        "INSERT INTO uploads (id, scope, name, mime, kind, size, created_at) "
        "VALUES ('v2', 'vault', '', 'application/octet-stream', 'file', 10, 1), ('n2', 'normal', 'a.png', 'image/png', 'image', 1, 1)",
      );
      for (final (id, variant, pinned) in [
        ('v1', 'body', 0),
        ('v1', 'thumb', 0),
        ('v2', 'body', 1),
        ('n1', 'body', 0),
        ('n2', 'body', 1),
      ]) {
        old.execute('INSERT INTO attachment_cache (id, variant, size, last_used_at, pinned) VALUES (?, ?, 10, 1, ?)', [
          id,
          variant,
          pinned,
        ]);
      }
      old.close();
      final db = reopen(file);
      final rows = await (db.select(
        db.attachmentCache,
      )..orderBy([(t) => OrderingTerm.asc(t.id), (t) => OrderingTerm.asc(t.variant)])).get();
      expect(
        [for (final r in rows) (r.id, r.variant, r.scope, r.fileKey)],
        [
          ('n1', 'body', 'normal', null),
          ('n2', 'body', 'normal', null),
          ('v1', 'body', 'vault', null),
          ('v1', 'thumb', 'vault', null),
          ('v2', 'body', 'vault', null),
        ],
      );
      await db.close();
    });
  });

  group('私密笔记本的表（版本 6）', () {
    test('版本 5 的库打开时补上私密笔记本的四张表、队列和通知的 scope、私密流的位置；原来的改动算普通区的', () async {
      driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
      final dir = Directory.systemTemp.createTempSync('sn-migrate-');
      addTearDown(() => dir.deleteSync(recursive: true));
      final file = File('${dir.path}/old.sn');
      final old = StoreDatabase(NativeDatabase(file, setup: (raw) => StoreDatabase.configure(raw)));
      await old.writeState(const SyncStateCompanion(cursor: Value(5)));
      for (final index in ['pending_scope', 'vault_folders_parent', 'vault_notes_folder']) {
        await old.customStatement('DROP INDEX $index');
      }
      await old.customStatement('ALTER TABLE pending_mutations DROP COLUMN scope');
      await old.customStatement('ALTER TABLE sync_notices DROP COLUMN scope');
      for (final column in ['vault_epoch', 'vault_cursor', 'vault_resync_gen', 'vault_vk_id']) {
        await old.customStatement('ALTER TABLE sync_state DROP COLUMN $column');
      }
      for (final table in ['vault_folders', 'vault_notes', 'vault_contents', 'vault_attachments']) {
        await old.customStatement('DROP TABLE $table');
      }
      for (final column in _uploadColumnsV7) {
        await old.customStatement('ALTER TABLE uploads DROP COLUMN $column');
      }
      for (final column in _cacheColumnsV8) {
        await old.customStatement('ALTER TABLE attachment_cache DROP COLUMN $column');
      }
      await old.customStatement('ALTER TABLE sync_state DROP COLUMN vault_password_reset');
      await old.customStatement('ALTER TABLE sync_state DROP COLUMN external_image_proxy');
      await old.customStatement('ALTER TABLE sync_state DROP COLUMN zone_move');
      for (final column in ['otp_id', 'otp_capable', 'otp_epoch', 'otp_cursor', 'otp_after', 'otp_resync_gen']) {
        await old.customStatement('ALTER TABLE sync_state DROP COLUMN $column');
      }
      await old.customStatement('DROP TABLE otp_items');
      await old.customStatement('DROP TABLE otp_seen');
      await old.customStatement(
        "INSERT INTO pending_mutations (mutation_id, entity, entity_id, type, created_at) VALUES ('m1', 'note', 'n1', 'note.delete', 1)",
      );
      await old.customStatement(
        "INSERT INTO sync_notices (kind, entity, entity_id, title, created_at) VALUES ('rejected', 'note', 'n1', 't', 1)",
      );
      await old.customStatement('PRAGMA user_version = 5');
      await old.close();

      final db = StoreDatabase(NativeDatabase(file, setup: (raw) => StoreDatabase.configure(raw)));
      final state = await db.readState();
      expect((state.cursor, state.vaultCursor, state.vaultEpoch, state.vaultVkId), (5, 0, null, null));
      expect((await db.select(db.pendingMutations).getSingle()).scope, 'normal');
      expect((await db.select(db.syncNotices).getSingle()).scope, 'normal');
      expect(await db.select(db.vaultNotes).get(), isEmpty);
      expect(await db.select(db.vaultAttachments).get(), isEmpty);
      await db.close();
    });
  });

  group('分享的链接', () {
    test('按笔记取；到期的删掉；服务器上没有了的不再记着', () async {
      final db = phone.db;
      await db.rememberShareLink(id: 'a', noteId: 'n1', url: 'u-a', expiresAt: 100, createdAt: 1);
      await db.rememberShareLink(id: 'b', noteId: 'n1', url: 'u-b', expiresAt: 300, createdAt: 2);
      await db.rememberShareLink(id: 'c', noteId: 'n2', url: 'u-c', expiresAt: 300, createdAt: 3);
      expect(await db.knownShareLinks(noteId: 'n1', now: 50), {'a': 'u-a', 'b': 'u-b'});
      expect(await db.knownShareLinks(noteId: 'n1', now: 100), {'b': 'u-b'});
      // 只看 n1：c 不受影响
      await db.keepShareLinks(const [], noteId: 'n1');
      expect(await db.knownShareLinks(now: 100), {'c': 'u-c'});
      await db.rememberShareLink(id: 'd', noteId: 'n2', url: 'u-d', expiresAt: 300, createdAt: 4);
      await db.keepShareLinks(const ['d']);
      expect(await db.knownShareLinks(now: 100), {'d': 'u-d'});
      await db.forgetShareLink('d');
      expect(await db.knownShareLinks(now: 100), isEmpty);
    });
  });

  group('文件夹树', () {
    Future<FolderTree> tree() async => FolderTree(await phone.db.allFolders());

    test('还在树上的：已删除的文件夹和它下面的都不在；同一层按排序键排', () async {
      final a = await phone.library.createFolder(name: 'A');
      final b = await phone.library.createFolder(name: 'B');
      final a1 = await phone.library.createFolder(name: 'A1', parentId: a);
      await phone.library.createFolder(name: 'A1x', parentId: a1);
      await phone.library.deleteFolder(b);
      var t = await tree();
      expect(t.childrenOf(null).map((f) => f.name), ['A']);
      expect(t.pathOf(a1).map((f) => f.name), ['A', 'A1']);
      expect(t.subtreeHeight(a), 3);
      await phone.library.deleteFolder(a);
      t = await tree();
      expect(t.byId, isEmpty);
    });

    test('移到…：不能放到自己下面、不能超过 16 层；能选的位置里没有它自己下面的，它现在的上级不能选', () async {
      final a = await phone.library.createFolder(name: 'A');
      final b = await phone.library.createFolder(name: 'B');
      final a1 = await phone.library.createFolder(name: 'A1', parentId: a);
      var t = await tree();
      expect(t.planMoveInto(a, a1).error, MovePlanError.cycle);
      expect(t.planMoveInto(a1, b).error, isNull);
      expect(t.planMoveInto(a1, b).parentId, b);
      final targets = t.moveTargets(a, '最外层');
      expect(targets.map((m) => m.label), ['最外层', 'A', 'B']);
      expect(targets.map((m) => m.disabled), [true, true, false]);
      expect(t.flatten('最外层').map((m) => '${m.depth}${m.label}'), ['0最外层', '1A', '2A1', '1B']);

      // 15 层深的一支，再放一个两层的进去就超了
      String? parent;
      for (var i = 0; i < 15; i++) {
        parent = await phone.library.createFolder(name: 'd$i', parentId: parent);
      }
      t = await tree();
      expect(t.planMoveInto(a, parent).error, MovePlanError.tooDeep);
      expect(t.planMoveInto(b, parent).error, isNull);
      expect(t.canCreateIn(parent), isTrue);
    });

    test('上移下移：手动排序时只改它自己；按名称排时按看到的顺序重排这一层', () async {
      final ids = [
        for (final name in ['C', 'A', 'B']) await phone.library.createFolder(name: name),
      ];
      var t = await tree();
      // 手动的顺序是建的顺序 C、A、B：把 B 上移
      var steps = t.planShiftManual(ids[2], -1);
      expect(steps, hasLength(1));
      for (final step in steps) {
        await phone.library.moveFolder(step.id, parentId: step.parentId, sortKey: step.sortKey);
      }
      t = await tree();
      expect(t.childrenOf(null).map((f) => f.name), ['C', 'B', 'A']);
      expect(t.planShiftManual(ids[0], -1), isEmpty);

      // 按名称排（A、B、C）时把 C 上移：看到的顺序变成 A、C、B，记成手动的顺序
      final byName = FolderTree(await phone.db.allFolders(), compare: (x, y) => x.name.compareTo(y.name));
      steps = byName.planShift(ids[0], -1);
      for (final step in steps) {
        await phone.library.moveFolder(step.id, parentId: step.parentId, sortKey: step.sortKey);
      }
      t = await tree();
      expect(t.childrenOf(null).map((f) => f.name), ['A', 'C', 'B']);
    });
  });
}

/// 第 7 版给上传队列加的列（私密附件，M11 阶段 6）
const _uploadColumnsV7 = ['scope', 'meta_enc', 'wrapped_dek', 'nonce_prefix'];

/// 第 8 版给附件缓存加的列（缓存加密，M12 阶段 5）
const _cacheColumnsV8 = ['scope', 'file_key', 'nonce_prefix'];
