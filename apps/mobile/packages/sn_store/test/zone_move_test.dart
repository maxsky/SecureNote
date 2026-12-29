// 普通区和私密笔记本之间移动用到的本地库部分（docs/09-sync-protocol.md 第 9 节）：带着原来的时间新建、在租约里
// 马上推上去、没被接受时留在队列里由调用方撤销、彻底删除带「安全清除」、彻底删除文件夹分批、别的连接占着租约。
import 'dart:async';
import 'dart:convert';

import 'package:sn_api/sn_api.dart' show ApiException;
import 'package:sn_crypto/sn_crypto.dart';
import 'package:sn_crypto/vault_items.dart' show VaultKeyring;
import 'package:sn_store/sn_store.dart';
import 'package:test/test.dart';

import 'support/device.dart';
import 'support/fake_server.dart';

const vkId = '0192f3a4-0000-7000-8000-0000000a0001';
const attachmentId = '0192f3a4-0000-7000-8000-0000000a7701';

void main() {
  late SnCrypto crypto;
  late FakeServer server;
  late Device phone;

  setUpAll(() async {
    crypto = await SnCrypto.init();
  });

  setUp(() {
    server = FakeServer()..vaultUnlocked = true;
    phone = Device(server);
  });
  tearDown(() => phone.close());

  Future<PushOutcome> pushNow(String scope, String id, {VaultCipher? vault}) =>
      phone.engine.hold(() => phone.engine.pushNow(scope, id, vault: vault));

  test('普通区：带着原来的标题、置顶和时间新建，马上推上去；移走之后的彻底删除带安全清除，平时的不带', () async {
    final id = await phone.library.importNote(
      title: '旧笔记',
      pinned: true,
      body: const NoteBody(
        format: 'markdown',
        markdown: '正文 ![](sn-attachment:$attachmentId)',
        excerpt: '正文',
        schemaVersion: 0,
        attachmentIds: [attachmentId],
      ),
      createdAt: 1700000000000,
      updatedAt: 1700000001000,
    );
    expect((await pushNow('normal', id)).accepted, isTrue);
    final sent = server.pushed.single;
    expect(sent, containsPair('type', 'note.create'));
    expect(sent, containsPair('title', '旧笔记'));
    expect(sent, containsPair('pinned', true));
    expect(sent, containsPair('created_at', 1700000000000));
    expect(sent, containsPair('updated_at', 1700000001000));
    expect(sent['attachment_ids'], [attachmentId]);
    expect(await phone.pending(), isEmpty);
    expect((await phone.note(id))!.server, isNotNull);
    expect((await phone.content(id))!.baseVersion, 1);

    await phone.library.purgeNote(id, secure: true);
    expect(await phone.note(id), isNull);
    expect((await pushNow('normal', id)).accepted, isTrue);
    expect(server.pushed.last, containsPair('type', 'note.purge'));
    expect(server.pushed.last, containsPair('secure', true));
    expect(server.notes, isEmpty);
    expect(await phone.pending(), isEmpty);

    // 平时的彻底删除（回收站里）不带
    final other = await phone.createNote(title: '另一篇');
    await phone.sync();
    await phone.library.purgeNote(other);
    await phone.sync();
    expect(server.pushed.last, containsPair('type', 'note.purge'));
    expect(server.pushed.last.containsKey('secure'), isFalse);
  });

  test('没被接受：留在队列里、不记通知，由调用方撤销（本地和队列里都没有了）', () async {
    server.databaseFull = true;
    final id = await phone.library.importFolder(name: '工作', createdAt: 1700000000000, updatedAt: 1700000000000);
    final outcome = await pushNow('normal', id);
    expect(outcome.accepted, isFalse);
    expect(outcome.status, 'rejected');
    expect(outcome.code, 'database_full');
    expect(await phone.pending(), hasLength(1));
    expect(await phone.notices(), isEmpty);

    await phone.library.dropImported(id, folder: true);
    expect(await phone.folder(id), isNull);
    expect(await phone.pending(), isEmpty);
  });

  test('连不上时抛出，队列里的留着；租约放掉了', () async {
    final id = await phone.library.importNote(
      title: 't',
      pinned: false,
      body: const NoteBody(format: 'markdown', markdown: 'm', schemaVersion: 0),
      createdAt: 1,
      updatedAt: 2,
    );
    server.offline = true;
    await expectLater(pushNow('normal', id), throwsA(isA<ApiException>()));
    expect(await phone.pending(), hasLength(1));
    server.offline = false;
    final other = SyncEngine(db: phone.db, api: server.client(), instanceId: instanceId, owner: 'background');
    expect((await other.sync()).status, SyncStatus.ok);
    expect(server.notes.keys, [id]);
  });

  test('彻底删除文件夹没删完（has_more）：同一个变更接着发，直到删完', () async {
    final folder = await phone.library.createFolder(name: 'A');
    await phone.sync();
    server.folderPurgeBatches = 2;
    await phone.library.purgeFolder(folder);
    expect((await pushNow('normal', folder)).accepted, isTrue);
    final purges = server.pushed.where((m) => m['type'] == 'folder.purge').toList();
    expect(purges, hasLength(3));
    expect({for (final m in purges) m['mutation_id']}, hasLength(1));
    expect(server.folders, isEmpty);
    expect(await phone.pending(), isEmpty);
  });

  group('私密笔记本', () {
    late VaultKeyring keyring;
    late VaultCipher cipher;
    late VaultLibrary vault;

    setUp(() {
      keyring = VaultKeyring(crypto, instanceId: instanceId, vkId: vkId, vaultKey: crypto.generateKey());
      cipher = VaultCipher(keyring);
      vault = VaultLibrary(phone.db, cipher, clock: () => phone.now);
    });
    tearDown(() {
      cipher.dispose();
      keyring.dispose();
    });

    test('新建时在本机加密，带着原来的排序和时间；彻底删除带安全清除', () async {
      final folder = await vault.importFolder(
        name: '暗号文件夹',
        sortKey: 'a5',
        createdAt: 1700000000000,
        updatedAt: 1700000002000,
      );
      final note = await vault.importNote(
        folderId: folder,
        title: '暗号标题',
        pinned: true,
        body: const NoteBody(format: 'markdown', markdown: '暗号正文', excerpt: '暗号正文', schemaVersion: 0),
        createdAt: 1700000000000,
        updatedAt: 1700000003000,
      );
      expect((await pushNow('vault', folder, vault: cipher)).accepted, isTrue);
      expect((await pushNow('vault', note, vault: cipher)).accepted, isTrue);
      final sentFolder = server.pushed.firstWhere((m) => m['id'] == folder);
      expect(sentFolder, containsPair('sort_key', 'a5'));
      expect(sentFolder, containsPair('created_at', 1700000000000));
      expect(sentFolder, containsPair('updated_at', 1700000002000));
      final sentNote = server.pushed.firstWhere((m) => m['id'] == note);
      expect(sentNote, containsPair('pinned', true));
      expect(sentNote, containsPair('folder_id', folder));
      expect(sentNote, containsPair('created_at', 1700000000000));
      expect(sentNote, containsPair('updated_at', 1700000003000));
      expect(jsonEncode(server.pushed), isNot(contains('暗号')));
      final row = (await phone.db.vaultNoteById(note))!;
      expect(cipher.noteMeta(row).title, '暗号标题');
      expect(cipher.content(row, (await phone.db.vaultContentById(note))!).markdown, '暗号正文');
      expect(cipher.folderMeta((await phone.db.vaultFolderById(folder))!).name, '暗号文件夹');

      await vault.purgeNote(note, secure: true);
      expect((await pushNow('vault', note)).accepted, isTrue);
      expect(server.pushed.last, containsPair('type', 'note.purge'));
      expect(server.pushed.last, containsPair('secure', true));
      expect(server.vaultNotes, isEmpty);
    });

    test('服务端上了锁：抛出 vault_locked，队列里的留着', () async {
      server.vaultUnlocked = false;
      final folder = await vault.importFolder(name: 'x', createdAt: 1, updatedAt: 1);
      await expectLater(
        pushNow('vault', folder, vault: cipher),
        throwsA(isA<ApiException>().having((error) => error.code, 'code', 'vault_locked')),
      );
      expect(await phone.pending(), hasLength(1));
    });
  });

  test('别的连接占着租约：等不到就抛出 SyncBusyException；放掉之后能占', () async {
    final other = SyncEngine(db: phone.db, api: server.client(), instanceId: instanceId, owner: 'background');
    final held = Completer<void>();
    final release = Completer<void>();
    final holding = other.hold(() async {
      held.complete();
      await release.future;
    });
    await held.future;
    await expectLater(phone.engine.hold(() async => 1, wait: Duration.zero), throwsA(isA<SyncBusyException>()));
    release.complete();
    await holding;
    expect(await phone.engine.hold(() async => 1), 1);
  });
}
