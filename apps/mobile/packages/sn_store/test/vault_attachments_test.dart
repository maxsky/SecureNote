// 私密附件的上传队列（M11 阶段 6）：初始化交的是密文的那一套（和 Web 的 upload.ts 一样），只在解锁时传，
// 服务端上了锁时私密的留着；传完记进 vault_attachments，引用它的私密笔记再推一次（推之前按新的版本号重新加密）；
// 被拒绝的通知记在私密笔记本里；私密笔记本在别处重建时连同还没传完的一起清掉。库的升级在 queries_test.dart。
import 'dart:io';
import 'dart:typed_data';

import 'package:sn_crypto/sn_crypto.dart';
import 'package:sn_crypto/vault_items.dart';
import 'package:sn_store/sn_store.dart';
import 'package:test/test.dart';

import 'support/device.dart';
import 'support/fake_server.dart';

const vkId = '0192f3a4-0000-7000-8000-0000000a0001';

void main() {
  late SnCrypto crypto;
  late FakeServer server;
  late Device phone;
  late Directory dir;
  late AttachmentFiles files;
  late AttachmentUploader uploader;
  late VaultKeyring keyring;
  late VaultCipher cipher;
  late VaultLibrary vault;

  setUpAll(() async {
    crypto = await SnCrypto.init();
  });

  setUp(() {
    server = FakeServer()..vaultUnlocked = true;
    phone = Device(server);
    dir = Directory.systemTemp.createTempSync('sn-vault-attachments-');
    files = AttachmentFiles(phone.db, dir, crypto: crypto, clock: () => phone.now, limit: () => 100000);
    uploader = AttachmentUploader(db: phone.db, files: files, owner: 'phone', clock: () => phone.now);
    keyring = VaultKeyring(crypto, instanceId: instanceId, vkId: vkId, vaultKey: crypto.generateKey());
    cipher = VaultCipher(keyring);
    vault = VaultLibrary(phone.db, cipher, clock: () => phone.now);
  });

  tearDown(() async {
    cipher.dispose();
    keyring.dispose();
    await phone.close();
    dir.deleteSync(recursive: true);
  });

  Future<SyncReport> sync() => phone.engine.sync(vault: cipher);
  List<int> bytes(int n, [int seed = 0]) => List.generate(n, (i) => (i + seed) % 251);

  /// 本机选好了一个私密附件：文件和缩略图已经加密好放进 files/（这里的内容只是当作密文的字节），排进队列
  Future<String> pickVault(List<int> cipherBytes, {List<int>? thumb, String? noteId}) async {
    final id = uuidv7(phone.now);
    phone.now += 1;
    await files.dir.create(recursive: true);
    await files.fileOf(id).writeAsBytes(cipherBytes);
    if (thumb != null) await files.fileOf(id, thumb: true).writeAsBytes(thumb);
    await uploader.enqueue(
      id: id,
      noteId: noteId,
      name: '',
      mime: 'application/octet-stream',
      kind: 'file',
      size: cipherBytes.length,
      thumbSize: thumb?.length ?? 0,
      scope: 'vault',
      metaEnc: 'meta-$id',
      wrappedDek: 'dek-$id',
      noncePrefix: 'prefix-$id',
    );
    return id;
  }

  Future<String> pickNormal(List<int> data) async {
    final id = uuidv7(phone.now);
    phone.now += 1;
    await files.sealBytes(id, Uint8List.fromList(data));
    await uploader.enqueue(id: id, name: 'a.png', mime: 'image/png', kind: 'image', size: data.length);
    return id;
  }

  Future<List<UploadRow>> queue() => phone.db.select(phone.db.uploads).get();

  test('初始化交的是密文的那一套，缩略图按密文传；传完记进 vault_attachments，引用它的私密笔记再推一次，'
      '推之前按新的版本号重新加密，服务端认了这个引用', () async {
    final note = await vault.createNote(title: '有图的私密笔记');
    await sync();
    final id = await pickVault(bytes(300), thumb: bytes(40, 7), noteId: note);
    await vault.saveContent(
      note,
      NoteBody(format: 'markdown', markdown: '![a](sn-attachment:$id)', schemaVersion: 0, attachmentIds: [id]),
    );
    await sync();
    // 正文先推上去时附件还没传完：服务端忽略了这个 id
    expect(server.references[note] ?? {}, isEmpty);
    final versionBefore = server.vaultNotes[note]!.json['content_version'] as int;

    final report = await uploader.run(server.client(), vault: true);
    expect(report.status, UploadStatus.ok);
    expect(report.uploaded, 1);
    final sent = server.attachments[id]!;
    expect(sent.json['scope'], 'vault');
    expect(sent.json['kind'], 'file');
    expect(sent.json['name'], '');
    expect(sent.json['mime'], 'application/octet-stream');
    expect(sent.json['sha256'], isNull);
    expect(sent.json['meta_enc'], 'meta-$id');
    expect(sent.json['wrapped_dek'], 'dek-$id');
    expect(sent.json['nonce_prefix'], 'prefix-$id');
    expect(sent.body, bytes(300));
    expect(sent.thumb, bytes(40, 7));
    expect(await queue(), isEmpty);

    final local = await (phone.db.select(phone.db.vaultAttachments)..where((t) => t.id.equals(id))).getSingle();
    expect(local.status, 'committed');
    expect(local.metaEnc, 'meta-$id');
    expect(local.wrappedDek, 'dek-$id');
    expect(local.noncePrefix, 'prefix-$id');
    expect(local.hasThumb, isTrue);
    expect(await phone.db.select(phone.db.attachments).get(), isEmpty, reason: '普通的附件表里没有它');
    final pending = await phone.pending();
    expect(pending.map((p) => (p.type, p.scope)), [(MutationKind.notePutContent, 'vault')]);

    await sync();
    expect(server.references[note], {id});
    // 再推一次的正文按服务端的新版本号加密：Web 一侧解得开
    final json = server.vaultNotes[note]!.json;
    final version = json['content_version'] as int;
    expect(version, versionBefore + 1);
    final dek = keyring.openDek(json['wrapped_dek'] as String, note);
    final content = keyring.openNoteContent(
      dek,
      note,
      version,
      server.vaultNotes[note]!.content['content_enc'] as String,
    );
    expect(content.markdown, '![a](sn-attachment:$id)');
    // 私密流拉下来的还是这一行，普通流里没有它
    expect(await phone.db.select(phone.db.vaultAttachments).get(), hasLength(1));
    expect(await phone.db.select(phone.db.attachments).get(), isEmpty);
  });

  test('只在解锁时传：vault 为假（后台）时私密的不动；服务端上了锁时私密的留着、普通的照常传', () async {
    final secret = await pickVault(bytes(10));
    final normal = await pickNormal(bytes(10, 3));

    var report = await uploader.run(server.client());
    expect(report.uploaded, 1);
    expect(report.vaultLocked, isFalse);
    expect(server.attachments.keys, [normal]);
    expect((await queue()).map((r) => r.id), [secret]);

    server.vaultUnlocked = false;
    final later = await pickNormal(bytes(10, 5));
    report = await uploader.run(server.client(), vault: true);
    expect(report.status, UploadStatus.ok);
    expect(report.vaultLocked, isTrue);
    expect(report.uploaded, 1);
    expect(server.attachments.containsKey(later), isTrue);
    final left = (await queue()).single;
    expect(left.id, secret);
    expect(left.attempts, 0, reason: '上了锁不算出错');

    server.vaultUnlocked = true;
    report = await uploader.run(server.client(), vault: true);
    expect(report.uploaded, 1);
    expect(report.vaultLocked, isFalse);
    expect(await queue(), isEmpty);
  });

  test('被拒绝：通知记在私密笔记本里，不写文件名；本机的密文删掉', () async {
    server.attachmentMaxBytes = 50;
    final id = await pickVault(bytes(60), thumb: bytes(5));
    final report = await uploader.run(server.client(), vault: true);
    expect(report.rejected, 1);
    final notice = (await phone.notices()).single;
    expect(notice.kind, NoticeKind.uploadFailed);
    expect(notice.scope, 'vault');
    expect(notice.entity, 'attachment');
    expect(notice.entityId, id);
    expect(notice.title, '');
    expect(notice.code, 'too_large');
    expect(files.fileOf(id).existsSync(), isFalse);
    expect(files.fileOf(id, thumb: true).existsSync(), isFalse);
  });

  test('私密笔记本在别处重建：连同还没传完的私密附件一起清掉，返回它们的 id', () async {
    await phone.db.write(() => phone.db.adoptVaultKey(vkId));
    final pendingId = await pickVault(bytes(10));
    final normal = await pickNormal(bytes(10));
    final otherId = uuidv7(phone.now + 5);
    server.otherVaultUpload(otherId, bytes(20), metaEnc: 'm', wrappedDek: 'w', noncePrefix: 'p');
    await sync();
    expect(await phone.db.select(phone.db.vaultAttachments).get(), hasLength(1));

    final cleared = await phone.db.write(() => phone.db.switchVaultKey('another-vk', now: phone.now));
    expect(cleared!.attachmentIds, unorderedEquals([otherId, pendingId]));
    expect((await queue()).map((r) => r.id), [normal]);
    expect(await phone.db.select(phone.db.vaultAttachments).get(), isEmpty);
  });

  test('私密附件排队时三样密文缺一不可', () async {
    await files.dir.create(recursive: true);
    expect(
      () => uploader.enqueue(
        id: uuidv7(phone.now),
        name: '',
        mime: 'application/octet-stream',
        kind: 'file',
        size: 1,
        scope: 'vault',
        metaEnc: 'm',
      ),
      throwsArgumentError,
    );
  });
}
