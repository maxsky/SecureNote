// 解锁期间私密笔记本在内存里的样子（M11 阶段 4）：解开的列表、回收站、搜索标题和正文，和普通区的查询规则一样；
// 解不开的条目单独列出（文件夹照样在树上，笔记不进列表）；改过的条目才重新解。
import 'package:drift/drift.dart' hide isNull, isNotNull;
import 'package:sn_crypto/sn_crypto.dart';
import 'package:sn_crypto/vault_items.dart';
import 'package:sn_store/sn_store.dart';
import 'package:test/test.dart';

import 'support/device.dart';
import 'support/fake_server.dart';

const vkId = '0192f3a4-0000-7000-8000-0000000b0001';

void main() {
  late SnCrypto crypto;
  late Device phone;
  late VaultKeyring keyring;
  late VaultCipher cipher;
  late VaultLibrary vault;
  late VaultReader reader;

  setUpAll(() async {
    crypto = await SnCrypto.init();
  });

  setUp(() {
    phone = Device(FakeServer());
    keyring = VaultKeyring(crypto, instanceId: instanceId, vkId: vkId, vaultKey: crypto.generateKey());
    cipher = VaultCipher(keyring);
    vault = VaultLibrary(phone.db, cipher, clock: () => phone.now);
    reader = VaultReader(phone.db, cipher, brokenFolderName: '（解不开）');
  });
  tearDown(() async {
    cipher.dispose();
    keyring.dispose();
    await phone.close();
  });

  NoteBody markdown(String text) => NoteBody(format: 'markdown', markdown: text, excerpt: text, schemaVersion: 0);

  test('lists, trash and the folder tree are computed from the decrypted metadata', () async {
    final work = await vault.createFolder(name: '工作');
    final archive = await vault.createFolder(name: '归档', parentId: work);
    phone.now += 1000;
    final a = await vault.createNote(folderId: work, title: '甲', body: markdown('一'));
    phone.now += 1000;
    final b = await vault.createNote(folderId: archive, title: '乙', body: markdown('二'));
    phone.now += 1000;
    final c = await vault.createNote(title: '丙', body: markdown('三'));
    final d = await vault.createNote(title: '丁', body: markdown('四'));
    await vault.updateNote(a, pinned: true);

    var index = await reader.read();
    expect(index.broken, isEmpty);
    expect({for (final f in index.folders) f.id: f.name}, {work: '工作', archive: '归档'});
    // 最外层只有没放进文件夹的
    expect(index.notesIn(order: NoteOrder.updatedDesc, limit: 50).map((n) => n.id).toSet(), {c, d});
    expect(index.notesIn(order: NoteOrder.updatedAsc, limit: 50).map((n) => n.id).toSet(), {c, d});
    expect(index.notesIn(folderId: archive, order: NoteOrder.updatedDesc, limit: 50).map((n) => n.id), [b]);
    expect(index.notesIn(folderId: work, order: NoteOrder.updatedDesc, limit: 50).map((n) => n.id), [a]);
    expect(index.notes[c]!.title, '丙');
    expect(index.notes[c]!.excerpt, '三');
    // 多给一篇：知道还有没有
    expect(index.notesIn(order: NoteOrder.updatedDesc, limit: 1), hasLength(2));

    // 删了文件夹「工作」：它下面的「归档」和两篇笔记都找不到了（文件夹进不去），回收站里只列「工作」本身
    await vault.deleteFolder(work);
    await vault.deleteNote(c);
    await vault.deleteNote(d);
    index = await reader.read();
    expect(index.notesIn(order: NoteOrder.updatedDesc, limit: 50), isEmpty);
    final trash = index.trash(limit: 50);
    expect(trash.folders.map((f) => f.id), [work]);
    expect(trash.notes.map((n) => n.id).toSet(), {c, d});
    expect(FolderTree(index.folders, compare: compareFoldersBySortKey).childrenOf(null), isEmpty);
  });

  test('search matches titles and decrypted bodies, case-insensitively', () async {
    final a = await vault.createNote(title: 'Shopping', body: markdown('milk'));
    phone.now += 1000;
    final b = await vault.createNote(title: '旅行', body: markdown('Bring the PASSPORT'));
    phone.now += 1000;
    final trashed = await vault.createNote(title: 'passport copy', body: markdown(''));
    await vault.deleteNote(trashed);
    final index = await reader.read();

    expect((await reader.search(index, 'shop', limit: 50)).map((n) => n.id), [a]);
    expect((await reader.search(index, 'passport', limit: 50)).map((n) => n.id), [b]);
    expect(await reader.search(index, '  ', limit: 50), isEmpty);
    expect(await reader.search(index, 'nothing', limit: 50), isEmpty);
  });

  test('undecryptable items are listed separately; a broken folder stays on the tree', () async {
    final folder = await vault.createFolder(name: '好的');
    final note = await vault.createNote(folderId: folder, title: '好的', body: markdown('x'));
    // 另一把 Vault Key 加密的条目（比如重建之前的）：这把钥匙解不开
    final other = VaultKeyring(crypto, instanceId: instanceId, vkId: vkId, vaultKey: crypto.generateKey());
    final otherCipher = VaultCipher(other);
    final foreign = VaultLibrary(phone.db, otherCipher, clock: () => phone.now);
    final badFolder = await foreign.createFolder(name: '别人的');
    final badNote = await foreign.createNote(title: '别人的', body: markdown('y'));
    otherCipher.dispose();
    other.dispose();

    final index = await reader.read();
    expect(index.broken.map((item) => (item.id, item.folder)), unorderedEquals([(badFolder, true), (badNote, false)]));
    expect({for (final f in index.folders) f.id: f.name}, {folder: '好的', badFolder: '（解不开）'});
    expect(index.notes.keys, [note]);
    expect(await reader.noteById(badNote), isNull);

    // 改个名就修好（换一把新的 DEK）
    await vault.renameFolder(badFolder, '修好了');
    final fixed = await reader.read();
    expect(fixed.broken.map((item) => item.id), [badNote]);
    expect({for (final f in fixed.folders) f.id: f.name}[badFolder], '修好了');

    // 解不开的笔记只能彻底删除
    await vault.purgeNote(badNote);
    expect((await reader.read()).broken, isEmpty);
  });

  test('note rows and contents decrypt on demand; a bad body is marked undecryptable', () async {
    final id = await vault.createNote(title: '标题', body: markdown('正文'));
    final row = await reader.noteById(id);
    expect(row!.title, '标题');
    expect(row.excerpt, '正文');
    final content = await reader.watchContent(id).first;
    expect(content!.markdown, '正文');
    expect(content.format, 'markdown');

    // 正文的修订号对不上（被换过）：解不开
    await (phone.db.update(
      phone.db.vaultContents,
    )..where((t) => t.noteId.equals(id))).write(const VaultContentsCompanion(revision: Value(7)));
    final broken = await reader.watchContent(id).first;
    expect(broken!.format, vaultUndecryptableFormat);
    expect(broken.markdown, isEmpty);
  });

  test('unchanged items are not decrypted again', () async {
    final id = await vault.createNote(title: '一', body: markdown('x'));
    await reader.read();
    // 上锁了（Vault Key 清零）：再读一次只用缓存里的，不用再解
    keyring.dispose();
    cipher.dispose();
    final index = await reader.read();
    expect(index.notes[id]!.title, '一');
  });
}
