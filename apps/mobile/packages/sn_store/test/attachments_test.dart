// 附件在本机（docs/11-attachments.md 第 2 节，D37）：上传队列（整个传、分片、断点续传、缺分片补传、被拒绝），
// 传完之后引用它的笔记再推一次正文；缓存（下载、按最近使用淘汰、没传完的不淘汰）；核对 meta 时记下附件启用没有和限额。
// 缓存加密（M12 阶段 5，D44）：普通附件的文件加密存放，下载时边下边加密、上传时边解边传，升级前的明文怎么处理。
import 'dart:io';

import 'package:drift/drift.dart' hide isNull, isNotNull;
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_store/sn_store.dart';
import 'package:test/test.dart';

import 'support/device.dart';
import 'support/fake_server.dart';

void main() {
  late sc.SnCrypto crypto;
  late FakeServer server;
  late Device phone;
  late Directory dir;
  late AttachmentFiles files;
  late AttachmentUploader uploader;
  var uploadedCalls = 0;

  setUpAll(() async => crypto = await sc.SnCrypto.init());

  setUp(() {
    server = FakeServer();
    phone = Device(server);
    dir = Directory.systemTemp.createTempSync('sn-attachments-');
    files = AttachmentFiles(phone.db, dir, crypto: crypto, clock: () => phone.now, limit: () => 1000);
    uploadedCalls = 0;
    uploader = AttachmentUploader(
      db: phone.db,
      files: files,
      owner: 'phone',
      clock: () => phone.now,
      onUploaded: () => uploadedCalls++,
    );
  });

  tearDown(() async {
    await phone.close();
    dir.deleteSync(recursive: true);
  });

  /// 本机选好了一个文件：加密进 files/，排进队列。返回附件 id
  Future<String> pick(
    List<int> data, {
    String kind = 'image',
    String mime = 'image/png',
    String name = 'a.png',
    List<int>? thumb,
    String? noteId,
  }) async {
    final id = uuidv7(phone.now);
    phone.now += 1;
    await files.sealBytes(id, Uint8List.fromList(data));
    if (thumb != null) await files.sealBytes(id, Uint8List.fromList(thumb), thumb: true);
    await uploader.enqueue(
      id: id,
      noteId: noteId,
      name: name,
      mime: mime,
      kind: kind,
      size: data.length,
      thumbSize: thumb?.length ?? 0,
    );
    return id;
  }

  List<int> bytes(int n) => List.generate(n, (i) => i % 251);
  Future<List<UploadRow>> queue() => phone.db.select(phone.db.uploads).get();
  Future<CachedFileRow?> cacheRow(String id, [String variant = 'body']) => (phone.db.select(
    phone.db.attachmentCache,
  )..where((t) => t.id.equals(id) & t.variant.equals(variant))).getSingleOrNull();
  int puts(String what) => server.requests.where((r) => r.startsWith('PUT') && r.contains(what)).length;

  group('上传', () {
    test('小文件整个传，带缩略图；传完记进附件表、可以淘汰，引用它的笔记再推一次正文，服务端认了这个引用', () async {
      // 笔记先推上去：那时附件还没传完，服务端忽略了这个 id
      final note = await phone.createNote(title: '有图');
      final id = await pick(bytes(300), thumb: bytes(20), noteId: note);
      await phone.library.saveContent(
        note,
        NoteBody(format: 'markdown', markdown: '![a](sn-attachment:$id)', schemaVersion: 0, attachmentIds: [id]),
      );
      await phone.sync();
      expect(server.references[note] ?? {}, isEmpty);
      expect((await cacheRow(id))!.pinned, isTrue);

      final progress = <int>[];
      final report = await uploader.run(server.client(), onProgress: (p) => progress.add(p.sent));
      expect(report.status, UploadStatus.ok);
      expect(report.uploaded, 1);
      expect(server.attachments[id]!.body, bytes(300));
      expect(server.attachments[id]!.thumb, bytes(20));
      expect(server.attachments[id]!.json['has_thumb'], isTrue);
      expect(progress.last, 300);
      expect(await queue(), isEmpty);
      expect((await cacheRow(id))!.pinned, isFalse);
      final local = await (phone.db.select(phone.db.attachments)..where((t) => t.id.equals(id))).getSingle();
      expect(local.status, 'committed');
      expect(uploadedCalls, 1);
      expect((await phone.pending()).map((p) => p.type), [MutationKind.notePutContent]);

      await phone.sync();
      expect(server.references[note], {id});
    });

    test('大文件分片；传到一半断网，下次只补没传的；完成时服务端说缺分片就补上', () async {
      server.singleMax = 100;
      server.partSize = 100;
      final data = bytes(450);
      final id = await pick(data, kind: 'video', mime: 'video/mp4', name: 'v.mp4');
      server.dropPart = 3;
      final first = await uploader.run(server.client());
      expect(first.status, UploadStatus.offline);
      expect(server.attachments[id]!.parts.keys, unorderedEquals([1, 2]));
      expect(await queue(), hasLength(1), reason: '没传完的留着');

      server.requests.clear();
      server.forgetParts = {1};
      final second = await uploader.run(server.client());
      expect(second.status, UploadStatus.ok);
      // 第 3、4、5 片，加上完成时说缺的第 1 片
      expect(puts('/parts/'), 4);
      expect(puts('/parts/2'), 0);
      expect(server.attachments[id]!.body, data);
      expect(server.attachments[id]!.committed, isTrue);
    });

    test('被拒绝：太大、容量满了、不许传视频，记通知、删掉本机的副本，不再重试；后面排着的照常传', () async {
      server.attachmentMaxBytes = 500;
      final big = await pick(bytes(600), name: '大图.png');
      final ok = await pick(bytes(10), name: '小图.png');
      final report = await uploader.run(server.client());
      expect(report.status, UploadStatus.ok);
      expect(report.uploaded, 1);
      expect(report.rejected, 1);
      expect(server.attachments.containsKey(big), isFalse);
      expect(server.attachments[ok]!.committed, isTrue);
      expect(files.fileOf(big).existsSync(), isFalse);
      expect(await cacheRow(big), isNull);
      final notice = (await phone.notices()).single;
      expect(notice.kind, NoticeKind.uploadFailed);
      expect(notice.title, '大图.png');
      expect(notice.code, 'too_large');

      server.storageFull = true;
      await pick(bytes(10), name: 'b.png');
      await uploader.run(server.client());
      server.storageFull = false;
      server.allowVideoUpload = false;
      await pick(bytes(10), kind: 'video', mime: 'video/mp4', name: 'c.mp4');
      await uploader.run(server.client());
      final codes = [for (final n in await phone.notices()) n.code];
      expect(codes, ['too_large', 'storage_full', 'attachment_type_disabled']);
      expect(await queue(), isEmpty);
    });

    test('写保护时这次不传了，文件留在队列里；会话失效时停下', () async {
      await pick(bytes(10));
      server.unauthenticated = true;
      expect((await uploader.run(server.client())).status, UploadStatus.needsLogin);
      server.unauthenticated = false;
      server.offline = true;
      expect((await uploader.run(server.client())).status, UploadStatus.offline);
      server.offline = false;
      expect((await uploader.run(server.client())).status, UploadStatus.ok);
      expect(await queue(), isEmpty);
    });

    test('另一边（前台或后台）正在传：这次跳过', () async {
      await pick(bytes(10));
      await phone.db.customStatement(
        "UPDATE sync_lease SET owner = 'background', expires_at = ${phone.now + 60000} WHERE id = 2",
      );
      expect((await uploader.run(server.client())).status, UploadStatus.busy);
      phone.now += 61000;
      expect((await uploader.run(server.client())).status, UploadStatus.ok);
    });

    test('同一个文件再初始化一次（上次传完了但没收到回应）：直接算传完', () async {
      final id = await pick(bytes(10));
      await uploader.run(server.client());
      // 退回「还在队列里」的样子，再传一次
      await uploader.enqueue(id: id, name: 'a.png', mime: 'image/png', kind: 'image', size: 10);
      server.requests.clear();
      expect((await uploader.run(server.client())).uploaded, 1);
      expect(puts('/body'), 0);
    });
  });

  group('直接传（普通区和私密笔记本之间移动时）', () {
    UploadRow row(String id, int size, {int thumbSize = 0}) => UploadRow(
      id: id,
      scope: 'normal',
      name: 'moved.png',
      mime: 'image/png',
      kind: 'image',
      size: size,
      thumbSize: thumbSize,
      createdAt: phone.now,
      attempts: 0,
    );

    test('不进队列，马上传完：记进附件表，文件可以淘汰；还没有笔记引用它，不排推送', () async {
      final id = uuidv7(phone.now);
      await files.sealBytes(id, Uint8List.fromList(bytes(40)));
      await files.sealBytes(id, Uint8List.fromList(bytes(5)), thumb: true);
      await uploader.uploadDirect(server.client(), row(id, 40, thumbSize: 5));
      expect(server.attachments[id]!.body, bytes(40));
      expect(server.attachments[id]!.thumb, bytes(5));
      expect(server.attachments[id]!.committed, isTrue);
      expect(await queue(), isEmpty);
      final stored = await (phone.db.select(phone.db.attachments)..where((t) => t.id.equals(id))).getSingle();
      expect(stored.name, 'moved.png');
      expect((await cacheRow(id))!.pinned, isFalse);
      expect((await cacheRow(id, 'thumb'))!.pinned, isFalse);
      expect(await phone.pending(), isEmpty);
      expect(uploadedCalls, 1);
    });

    test('服务端不收：抛出 AttachmentRejected，不记通知；文件留着由调用方删', () async {
      server.storageFull = true;
      final id = uuidv7(phone.now);
      await files.sealBytes(id, Uint8List.fromList(bytes(40)));
      await expectLater(
        uploader.uploadDirect(server.client(), row(id, 40)),
        throwsA(isA<AttachmentRejected>().having((error) => error.code, 'code', 'storage_full')),
      );
      expect(await phone.notices(), isEmpty);
      expect(files.fileOf(id).existsSync(), isTrue);
    });
  });

  group('缓存', () {
    test('没有时下载，有了就不再下载；超过上限从最久没用的删起，没传完的不删', () async {
      final a = server.otherUpload(uuidv7(phone.now), bytes(400));
      final b = server.otherUpload(uuidv7(phone.now + 1), bytes(400));
      final c = server.otherUpload(uuidv7(phone.now + 2), bytes(400));
      final pinned = await pick(bytes(300));

      final fileA = await files.fetch(server.client(), a);
      expect(await fileA.readAll(), bytes(400));
      server.requests.clear();
      phone.now += 10;
      await files.fetch(server.client(), a);
      expect(server.requests, isEmpty);

      phone.now += 10;
      await files.fetch(server.client(), b);
      // 上限 1000（按磁盘上的密文算，每个多 16 字节）：a、b 共 832，再来 c 就超了，删最久没用的 a；没传完的不算
      phone.now += 10;
      await files.fetch(server.client(), c);
      expect(await files.cached(a), isNull);
      expect(await files.cached(b), isNotNull);
      expect(await files.cached(c), isNotNull);
      expect(await files.usage(), 832);
      expect(await files.usage(pinned: true), 316);

      await files.clear();
      expect(await files.usage(), 0);
      expect(await files.cached(pinned), isNotNull);
    });

    test('下载失败不留半个文件；不认识的 id 不拼路径', () async {
      await expectLater(files.fetch(server.client(), uuidv7(phone.now)), throwsA(isA<ApiException>()));
      expect(files.dir.listSync(), isEmpty);
      expect(await files.cached('../secret'), isNull);
      expect(() => files.fileOf('../secret'), throwsArgumentError);
    });
  });

  group('缓存加密', () {
    /// 明文里挑一段（中间的 32 字节），在密文里找不到才算加密了
    bool containsBytes(List<int> haystack, List<int> needle) {
      outer:
      for (var i = 0; i + needle.length <= haystack.length; i++) {
        for (var j = 0; j < needle.length; j++) {
          if (haystack[i + j] != needle[j]) continue outer;
        }
        return true;
      }
      return false;
    }

    Future<List<int>> readRange(CachedFile file, int start, int end) async => [
      for (final piece in await file.read(start, end).toList()) ...piece,
    ];

    // 不是循环的内容：免得「找不到这一段」碰巧在别处出现
    List<int> noisy(int n) => List.generate(n, (i) => (i * 7919 + (i >> 8) * 31) & 0xff);

    test('下载进缓存的是密文（.part 里也是），按范围读出来跨块也对得上；每个文件的钥匙不一样', () async {
      final data = noisy(2 * sc.chunkPlainBytes + 1000);
      final big = server.otherUpload(uuidv7(phone.now), data);
      final small = server.otherUpload(uuidv7(phone.now + 1), bytes(50));
      files = AttachmentFiles(phone.db, dir, crypto: crypto, clock: () => phone.now, limit: () => 1 << 30);
      final parts = <int>[];
      final file = await files.fetch(
        server.client(),
        big,
        onProgress: (received, total) {
          final partial = File('${files.fileOf(big).path}.part');
          if (partial.existsSync()) parts.add(partial.lengthSync());
        },
      );
      expect(file.sealed, isTrue);
      expect(file.size, data.length);
      final disk = files.fileOf(big).readAsBytesSync();
      expect(disk.length, sc.cipherSize(data.length));
      expect(containsBytes(disk, data.sublist(5000, 5032)), isFalse);
      expect(containsBytes(disk, data.sublist(sc.chunkPlainBytes + 7, sc.chunkPlainBytes + 39)), isFalse);
      expect(parts, isNotEmpty, reason: '边下边写进 .part');
      // 跨两个块的一段、最后一块里的一段、整个
      final from = sc.chunkPlainBytes - 10;
      expect(await readRange(file, from, from + 30), data.sublist(from, from + 30));
      expect(await readRange(file, data.length - 5, data.length), data.sublist(data.length - 5));
      expect(await file.readAll(), data);

      await files.fetch(server.client(), small);
      final rows = await phone.db.select(phone.db.attachmentCache).get();
      expect(rows.map((r) => r.scope).toSet(), {'normal'});
      expect(rows.every((r) => r.fileKey!.length == 32 && r.noncePrefix!.length == 19), isTrue);
      expect(rows.first.fileKey, isNot(rows.last.fileKey));

      // 交给别的 App 打开时的那一份是明文
      final copy = File('${dir.path}/copy');
      await file.copyTo(copy);
      expect(copy.readAsBytesSync(), data);
    });

    test('缩略图也加密；被改过的缓存文件读不出来', () async {
      final id = server.otherUpload(uuidv7(phone.now), bytes(30), thumb: bytes(20));
      final thumb = await files.fetch(server.client(), id, thumb: true);
      expect(await thumb.readAll(), bytes(20));
      final disk = files.fileOf(id, thumb: true);
      expect(disk.readAsBytesSync(), isNot(bytes(20)));
      final tampered = disk.readAsBytesSync()..[3] ^= 1;
      disk.writeAsBytesSync(tampered);
      await expectLater((await files.cached(id, thumb: true))!.readAll(), throwsA(isA<sc.DecryptError>()));
    });

    test('上传时边解边传：分片的边界和加密的块不对齐也一样', () async {
      server.singleMax = 1000;
      server.partSize = 700 * 1024;
      final data = noisy(sc.chunkPlainBytes * 2 + 333);
      files = AttachmentFiles(phone.db, dir, crypto: crypto, clock: () => phone.now, limit: () => 1 << 30);
      uploader = AttachmentUploader(db: phone.db, files: files, owner: 'phone', clock: () => phone.now);
      final id = await pick(data, kind: 'file', mime: 'application/pdf', name: 'a.pdf', thumb: bytes(9));
      expect((await uploader.run(server.client())).uploaded, 1);
      expect(server.attachments[id]!.parts.length, 3);
      expect(server.attachments[id]!.body, data);
    });

    test('私密附件的密文原样存放，不再套一层', () async {
      final id = server.otherUpload(uuidv7(phone.now), bytes(64));
      final file = await files.fetch(server.client(), id, vault: true);
      expect(file.sealed, isFalse);
      expect(files.fileOf(id).readAsBytesSync(), bytes(64));
      expect((await cacheRow(id))!.scope, 'vault');
    });

    test('升级前的明文：排着等上传的在传之前就地加密，传上去的还是原来的内容；别的删掉', () async {
      await files.dir.create(recursive: true);
      Future<String> legacy(List<int> data, {required bool pinned}) async {
        final id = uuidv7(phone.now);
        phone.now += 1;
        await files.fileOf(id).writeAsBytes(data);
        await phone.db
            .into(phone.db.attachmentCache)
            .insert(
              AttachmentCacheCompanion.insert(
                id: id,
                variant: 'body',
                size: data.length,
                lastUsedAt: phone.now,
                pinned: Value(pinned),
              ),
            );
        return id;
      }

      final waiting = await legacy(noisy(3000), pinned: true);
      await phone.db
          .into(phone.db.uploads)
          .insert(
            UploadsCompanion.insert(
              id: waiting,
              name: 'a.bin',
              mime: 'application/octet-stream',
              kind: 'file',
              size: 3000,
              createdAt: phone.now,
            ),
          );
      final old = await legacy(noisy(500), pinned: false);
      // 上次就地加密到一半被结束：.sealing 留着，钥匙没记下
      File('${files.fileOf(waiting).path}.sealing').writeAsBytesSync([1, 2, 3]);

      await files.dropLegacy();
      expect(files.fileOf(old).existsSync(), isFalse);
      expect(await cacheRow(old), isNull);
      expect(files.fileOf(waiting).readAsBytesSync(), noisy(3000), reason: '没传完的留给上传之前加密');

      // 正在传的地方不会读到加密了一半的：上传拿着租约时才加密
      server.offline = true;
      expect((await uploader.run(server.client())).status, UploadStatus.offline);
      final row = (await cacheRow(waiting))!;
      expect(row.fileKey, isNotNull);
      expect(containsBytes(files.fileOf(waiting).readAsBytesSync(), noisy(3000).sublist(100, 132)), isFalse);
      expect(File('${files.fileOf(waiting).path}.sealing').existsSync(), isFalse);
      expect(row.size, sc.cipherSize(3000));

      server.offline = false;
      expect((await uploader.run(server.client())).uploaded, 1);
      expect(server.attachments[waiting]!.body, noisy(3000));
    });

    test('就地加密时钥匙记下了、还没换上就被结束：下次换上', () async {
      final id = uuidv7(phone.now);
      final data = noisy(800);
      await files.sealBytes(id, Uint8List.fromList(data), pinned: true);
      // 退回「密文在 .sealing、原处还是明文」的样子
      final file = files.fileOf(id);
      file.renameSync('${file.path}.sealing');
      file.writeAsBytesSync(data);
      await files.sealLegacy();
      expect(File('${file.path}.sealing').existsSync(), isFalse);
      expect(await (await files.entry(id))!.readAll(), data);
    });
  });

  test('核对 meta 时记下附件启用没有、单个附件的上限、允许不允许视频，以及能不能分享、能不能代取外部图片、能不能凭恢复密钥设二级密码', () async {
    server.attachmentMaxBytes = 12345;
    server.allowVideoUpload = false;
    await phone.sync();
    var state = await phone.db.readState();
    expect(state.attachmentsEnabled, isTrue);
    expect(state.attachmentMaxBytes, 12345);
    expect(state.allowVideoUpload, isFalse);
    expect(state.sharesEnabled, isTrue);
    expect(state.externalImageProxy, isTrue);
    expect(state.vaultPasswordReset, isTrue);

    server.attachmentsEnabled = false;
    server.sharesEnabled = false;
    server.externalImageProxy = false;
    server.vaultPasswordReset = false;
    await phone.db.writeState(const SyncStateCompanion(metaCheckedAt: Value(null)));
    await phone.sync();
    state = await phone.db.readState();
    expect(state.attachmentsEnabled, isFalse);
    expect(state.sharesEnabled, isFalse);
    expect(state.externalImageProxy, isFalse);
    expect(state.vaultPasswordReset, isFalse);
  });
}
