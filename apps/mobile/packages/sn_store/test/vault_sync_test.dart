// 私密流（M11）：对着假服务端，用真的加解密（sn_crypto）。本地表和请求里只有密文；冲突副本、另存为新笔记、
// 推送前按新的修订号重新加密、全量重同步、服务端上了锁、私密笔记本在别处重建。
//
// 「Web」一侧（另一台设备）用同一把 Vault Key 直接往假服务端写密文，App 一侧拉下来解开；反过来也核对。
import 'dart:convert';

import 'package:drift/drift.dart' hide isNull, isNotNull;
import 'package:sn_crypto/sn_crypto.dart';
import 'package:sn_crypto/vault_items.dart';
import 'package:sn_store/sn_store.dart';
import 'package:test/test.dart';

import 'support/device.dart';
import 'support/fake_server.dart';

const vkId = '0192f3a4-0000-7000-8000-0000000a0001';
const noteA = '0192f3a4-0000-7000-8000-00000000a00a';
const noteB = '0192f3a4-0000-7000-8000-00000000a00b';
const folderX = '0192f3a4-0000-7000-8000-00000000a0f1';

/// 只有明文里才有的字：请求、本地表里都不该出现
const secret = '只在明文里的暗号';

void main() {
  late SnCrypto crypto;
  late FakeServer server;
  late Device phone;
  late VaultKeyring keyring;
  late VaultCipher cipher;
  late VaultLibrary vault;

  setUpAll(() async {
    crypto = await SnCrypto.init();
  });

  setUp(() {
    server = FakeServer()..vaultUnlocked = true;
    phone = Device(server);
    keyring = VaultKeyring(crypto, instanceId: instanceId, vkId: vkId, vaultKey: crypto.generateKey());
    cipher = VaultCipher(keyring);
    vault = VaultLibrary(phone.db, cipher, clock: () => phone.now);
  });
  tearDown(() async {
    cipher.dispose();
    keyring.dispose();
    await phone.close();
  });

  Future<SyncReport> sync([VaultCipher? with_]) => phone.engine.sync(vault: with_ ?? cipher);

  // ---------------------------------------------------------------- 「Web」一侧

  Uint8List webDek(Map<String, Object?> json) => keyring.openDek(json['wrapped_dek'] as String, json['id'] as String);

  void webFolder(String id, String name) {
    final made = keyring.newDek(id);
    server.otherVault('folder.put', id, {
      'meta_enc': keyring.sealFolderMeta(made.dek, id, FolderMeta(name: name)),
      'wrapped_dek': made.wrapped,
      'sort_key': 'a1',
    });
  }

  void webNote(String id, {String title = '', String markdown = '', String? folderId}) {
    final made = keyring.newDek(id);
    server.otherVault('note.create', id, {
      'folder_id': folderId,
      'meta_enc': keyring.sealNoteMeta(made.dek, id, NoteMeta(title: title, excerpt: markdown)),
      'wrapped_dek': made.wrapped,
      'format': 'markdown',
      'schema_version': 0,
      'content_enc': keyring.sealNoteContent(made.dek, id, 1, NoteContent(format: 'markdown', markdown: markdown)),
    });
  }

  void webSave(String id, String markdown) {
    final note = server.vaultNotes[id]!;
    final version = note.json['content_version'] as int;
    final dek = webDek(note.json);
    server.otherVault('note.put_content', id, {
      'base_content_version': version,
      'format': 'markdown',
      'schema_version': 0,
      'content_enc': keyring.sealNoteContent(dek, id, version + 1, NoteContent(format: 'markdown', markdown: markdown)),
    });
  }

  /// Web 改标题：和 Web 一样，摘要照服务端现在的一起重新加密
  void webRename(String id, String title) {
    final note = server.vaultNotes[id]!;
    final dek = webDek(note.json);
    final meta = keyring.openNoteMeta(dek, id, note.json['meta_enc'] as String);
    server.otherVault('note.put_meta', id, {
      'meta_enc': keyring.sealNoteMeta(dek, id, NoteMeta(title: title, excerpt: meta.excerpt)),
    });
  }

  /// Web 改正文：和 Web 一样，摘要跟着变，标题照服务端现在的一起重新加密
  void webSaveWithExcerpt(String id, String markdown) {
    final note = server.vaultNotes[id]!;
    final version = note.json['content_version'] as int;
    final dek = webDek(note.json);
    final meta = keyring.openNoteMeta(dek, id, note.json['meta_enc'] as String);
    server.otherVault('note.put_content', id, {
      'base_content_version': version,
      'format': 'markdown',
      'schema_version': 0,
      'content_enc': keyring.sealNoteContent(dek, id, version + 1, NoteContent(format: 'markdown', markdown: markdown)),
      'meta_enc': keyring.sealNoteMeta(dek, id, NoteMeta(title: meta.title, excerpt: markdown)),
    });
  }

  /// 服务端上这篇的摘要
  String webExcerpt(String id) {
    final note = server.vaultNotes[id]!;
    return keyring.openNoteMeta(webDek(note.json), id, note.json['meta_enc'] as String).excerpt;
  }

  /// 服务端上这篇的标题和正文，按 Web 的方式解开
  (String, String) webRead(String id) {
    final note = server.vaultNotes[id]!;
    final dek = webDek(note.json);
    final meta = keyring.openNoteMeta(dek, id, note.json['meta_enc'] as String);
    final content = keyring.openNoteContent(
      dek,
      id,
      note.json['content_version'] as int,
      note.content['content_enc'] as String,
    );
    return (meta.title, content.markdown);
  }

  // ---------------------------------------------------------------- 「这台手机」一侧

  Future<String> title(String id) async => cipher.noteMeta((await phone.db.vaultNoteById(id))!).title;

  Future<String> body(String id) async {
    final note = (await phone.db.vaultNoteById(id))!;
    return cipher.content(note, (await phone.db.vaultContentById(id))!).markdown;
  }

  NoteBody markdown(String text) => NoteBody(format: 'markdown', markdown: text, excerpt: text, schemaVersion: 0);

  /// 本地库里私密的四张表、队列、通知，全部转成文本
  Future<String> localDump() async {
    final rows = [
      ...await phone.db.select(phone.db.vaultFolders).get(),
      ...await phone.db.select(phone.db.vaultNotes).get(),
      ...await phone.db.select(phone.db.vaultContents).get(),
      ...await phone.pending(),
      ...await phone.notices(),
    ];
    return rows.map((row) => row.toString()).join('\n');
  }

  group('什么时候同步私密流', () {
    test('服务端没有解锁态：私密流不同步，普通流照常；报告里是 locked，本地的改动留着', () async {
      server.vaultUnlocked = false;
      server.otherCreateNote(noteB, title: '普通的');
      await vault.createNote(title: '私密的');
      final report = await sync();
      expect(report.status, SyncStatus.ok, reason: '$report');
      expect(report.vault, VaultSyncOutcome.locked);
      expect(await phone.note(noteB), isNotNull);
      expect((await phone.pending()).single.scope, vaultScope);
    });

    test('不给 Vault Key（后台同步）：不碰私密流，报告里没有 vault', () async {
      webNote(noteA, title: 't');
      await vault.createNote(title: '私密的');
      final report = await phone.sync();
      expect(report.vault, isNull);
      expect(server.requests.where((r) => r.contains('scope=vault')), isEmpty);
      expect(server.vaultNotes, hasLength(1));
      expect(await phone.db.select(phone.db.vaultNotes).get(), hasLength(1));
    });
  });

  group('拉取', () {
    test('Web 建的私密文件夹、笔记、正文拉下来：本地是密文，解得开；两条流的游标各走各的', () async {
      server.otherCreateNote(noteB, title: '普通');
      webFolder(folderX, '证件');
      webNote(noteA, title: secret, markdown: '正文 $secret', folderId: folderX);
      final report = await sync();
      expect(report.vault, VaultSyncOutcome.synced);
      final folder = (await phone.db.vaultFolderById(folderX))!;
      expect(cipher.folderMeta(folder).name, '证件');
      expect((await phone.db.vaultNoteById(noteA))!.folderId, folderX);
      expect(await title(noteA), secret);
      expect(await body(noteA), '正文 $secret');
      final state = await phone.db.readState();
      expect((state.cursor, state.vaultCursor, state.vaultVkId), (server.seq, server.vaultSeq, vkId));
      expect(await localDump(), isNot(contains(secret)));
      // 不进全文索引
      expect(await phone.search('暗号'), isEmpty);
    });

    test('fetchVaultContentNow：点开还没下载的私密笔记，马上取这一篇（存密文，不需要 Vault Key）', () async {
      webNote(noteA, title: 't', markdown: 'A');
      await phone.db.write(() => phone.db.applyServerVaultNote(server.vaultNotes[noteA]!.json));
      expect(await phone.db.vaultContentById(noteA), isNull);
      expect(await phone.engine.fetchVaultContentNow(noteA), isTrue);
      expect(await body(noteA), 'A');
    });

    test('Web 彻底删除了：本地跟着删；在别处进了回收站、本地正在改正文：留着改动，记一条没有标题的通知', () async {
      webNote(noteA, title: 'a');
      webNote(noteB, title: 'b');
      await sync();
      server.otherVault('note.purge', noteA);
      await vault.saveContent(noteB, markdown('改了'));
      server.otherVault('note.delete', noteB);
      await sync();
      expect(await phone.db.vaultNoteById(noteA), isNull);
      final notices = await phone.notices();
      expect(notices.single.kind, NoticeKind.trashedElsewhere);
      expect((notices.single.scope, notices.single.title, notices.single.entityId), (vaultScope, '', noteB));
      expect(webRead(noteB).$2, '改了');
    });
  });

  group('推送', () {
    test('本地新建文件夹和笔记、改名、移动、保存：推上去的只有密文，Web 解得开', () async {
      final folder = await vault.createFolder(name: '文件夹 $secret');
      final note = await vault.createNote(folderId: folder, title: '标题 $secret', body: markdown('正文 $secret'));
      expect((await sync()).vault, VaultSyncOutcome.synced);
      expect(await phone.pending(), isEmpty);
      expect(webRead(note), ('标题 $secret', '正文 $secret'));

      await vault.renameFolder(folder, '改过的名字');
      await vault.updateNote(note, title: '新标题', pinned: true);
      await vault.saveContent(note, markdown('第二版'));
      await sync();
      final serverFolder = server.vaultFolders[folder]!.json;
      expect(keyring.openFolderMeta(webDek(serverFolder), folder, serverFolder['meta_enc'] as String).name, '改过的名字');
      expect(webRead(note), ('新标题', '第二版'));
      expect(server.vaultNotes[note]!.json['pinned'], isTrue);
      expect(server.vaultNotes[note]!.json['content_version'], 2);
      expect(jsonEncode(server.pushed), isNot(contains(secret)));
      expect(server.pushed.every((m) => !m.containsKey('title') && !m.containsKey('markdown')), isTrue);
      expect(await localDump(), isNot(contains(secret)));
    });

    test('新建发出去了、响应丢了，期间又改了正文：重试新建之后，正文按修订号 2 重新加密再推', () async {
      final note = await vault.createNote(title: 't', body: markdown('一'));
      server.loseNextPushResponse = true;
      expect((await sync()).status, SyncStatus.offline);
      // 新建已经定下了请求内容（第 1 版），这次改动另排一个保存正文（本地按基准 0 加密成修订号 1）
      await vault.saveContent(note, markdown('二'));
      expect((await phone.db.vaultContentById(note))!.revision, 1);
      await sync();
      expect(await phone.pending(), isEmpty);
      expect(webRead(note).$2, '二');
      expect(server.vaultNotes[note]!.json['content_version'], 2);
      final local = (await phone.db.vaultContentById(note))!;
      expect((local.revision, local.baseVersion), (2, 2));
      expect(await body(note), '二');
    });

    test('一边改正文、另一边改标题（私密的标题和摘要加密在同一段密文里）：两样都留下，不算冲突', () async {
      webNote(noteA, title: '周会', markdown: '原来');
      await sync();
      // 本机改正文（摘要跟着变），Web 改标题（摘要还是原来的）
      await vault.saveContent(noteA, markdown('手机上改的'));
      webRename(noteA, 'Web 改的标题');
      expect((await sync()).conflicts, 0);
      expect((await title(noteA), await body(noteA)), ('Web 改的标题', '手机上改的'));
      expect(webRead(noteA), ('Web 改的标题', '手机上改的'));
      expect(webExcerpt(noteA), '手机上改的');

      // 反过来：本机改标题，Web 改正文（摘要跟着变）
      await vault.updateNote(noteA, title: '手机改的标题');
      webSaveWithExcerpt(noteA, 'Web 上改的');
      expect((await sync()).conflicts, 0);
      expect((await title(noteA), await body(noteA)), ('手机改的标题', 'Web 上改的'));
      expect(webRead(noteA), ('手机改的标题', 'Web 上改的'));
      expect(webExcerpt(noteA), 'Web 上改的');
    });

    test('冲突：两边都改了正文，本地的另存成冲突副本（新的 DEK，解得开），原笔记换成服务端的', () async {
      webNote(noteA, title: '周会', markdown: '原来');
      await sync();
      await vault.saveContent(noteA, markdown('手机上改的'));
      webSave(noteA, 'Web 上改的');
      final report = await sync();
      expect(report.conflicts, 1);
      expect(await body(noteA), 'Web 上改的');
      final copies = (await phone.db.select(phone.db.vaultNotes).get()).where((n) => n.id != noteA).toList();
      expect(copies, hasLength(1));
      final copy = copies.single;
      expect(copy.wrappedDek, isNot((await phone.db.vaultNoteById(noteA))!.wrappedDek));
      expect(await title(copy.id), startsWith('周会（冲突副本 '));
      expect(await body(copy.id), '手机上改的');
      expect(webRead(copy.id), (await title(copy.id), '手机上改的'));
      final notice = (await phone.notices()).single;
      expect(
        (notice.kind, notice.scope, notice.title, notice.entityId),
        (NoticeKind.conflictCopy, vaultScope, '', copy.id),
      );
    });

    test('别处彻底删除了正在改的笔记：本地的改动另存成新笔记', () async {
      webNote(noteA, title: '草稿', markdown: '原来');
      await sync();
      await vault.saveContent(noteA, markdown('没推上去的'));
      server.otherVault('note.purge', noteA);
      await sync();
      expect(await phone.db.vaultNoteById(noteA), isNull);
      final saved = (await phone.db.select(phone.db.vaultNotes).get()).single;
      expect((await title(saved.id), await body(saved.id)), ('草稿', '没推上去的'));
      expect(webRead(saved.id).$2, '没推上去的');
      expect((await phone.notices()).single.kind, NoticeKind.savedAsNew);
    });

    test('推送时服务端已经上锁（423）：改动留着，不算失败；下次解锁再推', () async {
      await sync();
      await vault.createNote(title: 't');
      server
        ..vaultUnlocked = false
        // head 还说解锁着（刚好在两次请求之间过期），推送时才得到 423
        ..vaultHeadStale = true;
      final report = await phone.engine.sync(vault: cipher);
      expect(server.requests.where((r) => r == 'POST /api/v1/sync/push'), hasLength(1));
      expect(report.vault, VaultSyncOutcome.locked);
      final pending = (await phone.pending()).single;
      expect((pending.attempts, pending.lastError), (0, null));
      server.vaultUnlocked = true;
      await sync();
      expect(await phone.pending(), isEmpty);
      expect(server.vaultNotes, hasLength(1));
    });

    test('被拒绝（元数据的密文超长）：改动留着，通知里没有标题、scope 是 vault', () async {
      await vault.createNote(title: 'x' * 7000);
      await sync();
      final pending = (await phone.pending()).single;
      expect(pending.rejectedCode, 'too_large');
      final notice = (await phone.notices()).single;
      expect((notice.kind, notice.scope, notice.title), (NoticeKind.rejected, vaultScope, ''));
      expect(await phone.db.watchNotices().first, isEmpty, reason: '普通区的通知里没有它');
      expect(await phone.db.watchNotices(scope: vaultScope).first, hasLength(1));
    });

    test('彻底删除文件夹：连同里面的笔记，本地马上删，服务端那边也删', () async {
      webFolder(folderX, 'X');
      webNote(noteA, title: 'a', folderId: folderX);
      await sync();
      await vault.deleteFolder(folderX);
      await vault.purgeFolder(folderX);
      expect(await phone.db.vaultNoteById(noteA), isNull);
      await sync();
      expect(server.vaultFolders, isEmpty);
      expect(server.vaultNotes, isEmpty);
    });
  });

  group('全量重同步和换了 Vault Key', () {
    test('纪元变了：私密流从头拉；本地改过的正文和服务端一样就不推，不一样另存副本', () async {
      webNote(noteA, title: 'a', markdown: '一');
      webNote(noteB, title: 'b', markdown: '一');
      await sync();
      await vault.saveContent(noteA, markdown('一'));
      await vault.saveContent(noteB, markdown('手机上的'));
      server.epoch = 2;
      final report = await sync();
      expect(report.vault, VaultSyncOutcome.synced);
      expect((await phone.db.readState()).vaultEpoch, 2);
      expect(await phone.pending(), isEmpty);
      expect(server.vaultNotes[noteA]!.json['content_version'], 1, reason: '一样的不再推');
      expect(await body(noteB), '一');
      final copy = (await phone.db.select(phone.db.vaultNotes).get()).where((n) => n.id != noteA && n.id != noteB);
      expect(await body(copy.single.id), '手机上的');
    });

    test('服务端恢复到过去：私密笔记没改过的正文也重新下载', () async {
      webNote(noteA, title: 'a', markdown: '一');
      await sync();
      final note = server.vaultNotes[noteA]!;
      note.content['content_enc'] = keyring.sealNoteContent(
        webDek(note.json),
        noteA,
        1,
        const NoteContent(format: 'markdown', markdown: '恢复后的'),
      );
      server.epoch = 2;
      expect((await sync()).vault, VaultSyncOutcome.synced);
      expect(await body(noteA), '恢复后的');
    });

    test('私密笔记本在别处重建过（解锁拿到的是另一把 Vault Key）：本地的私密数据全部清掉，记一条通知写明丢了几个改动', () async {
      webNote(noteA, title: 'a');
      await sync();
      await vault.createNote(title: '旧的没推上去');
      await vault.saveContent(noteA, markdown('也没推上去'));

      // 重建：服务端的私密数据清空，新的 Vault Key
      server.vaultNotes.clear();
      server.vaultSeq = 0;
      final rebuilt = VaultKeyring(crypto, instanceId: instanceId, vkId: '${vkId}2', vaultKey: crypto.generateKey());
      final newCipher = VaultCipher(rebuilt);
      addTearDown(() {
        newCipher.dispose();
        rebuilt.dispose();
      });
      final report = await sync(newCipher);
      expect(report.vault, VaultSyncOutcome.synced);
      expect(report.vaultCleared?.dropped, 2);
      expect(await phone.db.select(phone.db.vaultNotes).get(), isEmpty);
      expect(await phone.pending(), isEmpty);
      expect((await phone.db.readState()).vaultVkId, '${vkId}2');
      final notice = (await phone.notices()).single;
      expect((notice.kind, notice.code, notice.scope), (NoticeKind.vaultReset, '2', vaultScope));
    });

    test('私密流的错误不影响普通流：连不上时照常报 offline', () async {
      await vault.createNote(title: 't');
      server.offline = true;
      expect((await sync()).status, SyncStatus.offline);
      server.offline = false;
      expect((await sync()).vault, VaultSyncOutcome.synced);
      expect(server.vaultNotes, hasLength(1));
    });
  });

  test('上锁之后（Vault Key 清零）再写会失败，不会悄悄写进明文', () async {
    keyring.dispose();
    cipher.dispose();
    expect(() => vault.createNote(title: 't'), throwsStateError);
    expect(await phone.db.select(phone.db.vaultNotes).get(), isEmpty);
  });
}
