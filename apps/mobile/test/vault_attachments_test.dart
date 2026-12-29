// M11 阶段 6：私密附件。私密笔记里选的文件先加密（缓存、上传队列、传上去的都是密文，选择器的副本和暂存的明文删掉）；
// 回环服务给私密笔记的是现解密的内容（缓存里的密文按范围解，视频按 Range 向实例要对应的密文块），普通笔记拿不到；
// 文件卡片先说明会以明文交给别的应用，交出去的副本上锁时删掉；上锁时清掉显示过私密笔记的编辑页；Wi-Fi 下预先下载
// 私密的图片（密文）；私密笔记本在别处重建时缓存里旧的密文删掉；服务端拒绝的私密附件，通知里不写文件名。
// 加解密是真的（sn_crypto），「Web」用同一把 Vault Key 往假服务端放密文（support/fake_vault.dart）。
import 'dart:io';

import 'package:cupertino_ui/cupertino_ui.dart' show Key;
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/editor/loopback_server.dart';
import 'package:securenote/domain/attachments/attachments.dart';
import 'package:securenote/domain/attachments/vault_attachments.dart';
import 'package:sn_crypto/sn_crypto.dart';

import 'support/app_harness.dart';
import 'support/fake_editor.dart';
import 'support/fake_instance.dart';
import 'support/fake_vault.dart';
import 'support/library_helpers.dart';

const vaultNoteId = '0192f3a4-0000-7000-8000-0000000d000a';
const imageId = '0192f3a4-0000-7000-8000-0000000d00a1';
const videoId = '0192f3a4-0000-7000-8000-0000000d00a2';
const pdfId = '0192f3a4-0000-7000-8000-0000000d00a3';
const vaultPassword = 'vault pass 123';

void main() {
  late SnCrypto crypto;

  setUpAll(() async {
    crypto = await SnCrypto.init();
  });

  /// 登录着的实例：启用了附件，私密笔记本已经在 Web 上创建好，里面一篇笔记。[also]：再往服务端放点东西
  Future<(Harness, VaultServer, AttachmentServer)> pumpVault(
    WidgetTester tester, {
    FakeEditorRuntime? editor,
    void Function(Harness h, VaultServer vault)? also,
  }) async {
    late VaultServer vault;
    late AttachmentServer instance;
    final h = await pumpLoggedIn(
      tester,
      crypto: crypto,
      editor: editor,
      prepare: (h) async {
        vault = VaultServer(h.server, crypto);
        instance = AttachmentServer(h.server, vaultUnlocked: () => vault.unlocked);
        await vault.seed(password: vaultPassword);
        vault.webNote(vaultNoteId, title: '体检报告', markdown: '血压正常');
        also?.call(h, vault);
      },
    );
    return (h, vault, instance);
  }

  Future<void> unlock(WidgetTester tester, {String password = vaultPassword}) async {
    await openVault(tester);
    await tester.enterText(find.byKey(const Key('vault-password')), password);
    await tester.tap(find.byKey(const Key('vault-unlock-submit')));
    await settleIo(tester, until: () => find.byKey(const Key('vault-banner')).evaluate().isNotEmpty);
    await settleIo(tester);
  }

  /// 在假时钟里发起、来回放开真实的时间直到它完成（里面既查本地库、又读写文件）
  Future<T> io<T>(WidgetTester tester, Future<T> Function() action) async {
    late T result;
    Object? failure;
    var done = false;
    action().then(
      (value) {
        result = value;
        done = true;
      },
      onError: (Object error) {
        failure = error;
        done = true;
      },
    );
    await settleIo(tester, until: () => done);
    if (failure case final error?) throw error;
    return result;
  }

  Future<List<int>> readAll(WidgetTester tester, AttachmentSource source, [int start = 0, int? end]) async {
    final chunks = await io(tester, () => source.read(start, end ?? source.size).toList());
    return [for (final chunk in chunks) ...chunk];
  }

  List<int> pattern(int length, [int step = 1]) => List.generate(length, (i) => (i * step) % 251);

  testWidgets('私密笔记里插入图片：选的文件先加密，缓存、上传队列、传上去的都是密文，选择器的副本和暂存的明文删掉；'
      '回环服务给私密笔记的是解密后的图片和缩略图，普通笔记拿不到', (tester) async {
    final editor = FakeEditorRuntime();
    final (h, vault, instance) = await pumpVault(tester, editor: editor);
    await unlock(tester);
    await tapKey(tester, 'note-$vaultNoteId');
    await tapKey(tester, 'note-edit');
    h.attachments.thumbSize = 30;
    final plain = pattern(3000);
    final picked = h.attachments.file('scan.png', plain);
    h.attachments.next = [picked];
    await tapTool(tester, 'tool-upload');
    await settleIo(tester, until: () => h.server.calls.any((call) => call.endsWith('/complete')));
    await settleIo(tester);

    final inserted = editor.inserted.single;
    expect((inserted['kind'], inserted['name'], inserted['size']), ('image', 'scan.png', 3000));
    final id = inserted['id']! as String;
    // 交给服务端的只有密文：种类一律是 file，名称、类型、尺寸、哈希都不给
    final init = instance.inits.single;
    expect(init['scope'], 'vault');
    expect((init['kind'], init['name'], init['mime']), ('file', '', 'application/octet-stream'));
    expect((init['sha256'], init['width'], init['height'], init['duration_ms']), (null, null, null, null));
    expect(init['size'], cipherSize(3000));
    expect(init['thumb_size'], 30 + envelopeOverheadBytes);
    expect(instance.files[id], isNot(plain));
    final opened = vault.openUploaded(init, instance.files[id]!, instance.thumbs[id]);
    expect(opened.plain, plain);
    expect((opened.meta.name, opened.meta.mime, opened.meta.size), ('scan.png', 'image/png', 3000));
    expect((opened.meta.width, opened.meta.height, opened.meta.thumbMime), (640, 480, 'image/jpeg'));
    expect(opened.thumb, List.filled(30, 7));

    // 选择器的副本、暂存的明文都不在了；缓存里是密文
    expect(File(picked.path).existsSync(), isFalse);
    final scratch = Directory('${h.attachments.dir.path}/vault-scratch');
    expect(scratch.existsSync() ? scratch.listSync() : const <FileSystemEntity>[], isEmpty);
    final files = (await io(tester, () => h.container.read(attachmentFilesProvider.future)))!;
    expect(files.fileOf(id).readAsBytesSync(), instance.files[id]);
    final db = storeOf(h);
    expect((await (db.select(db.vaultAttachments)..where((t) => t.id.equals(id))).getSingle()).status, 'committed');
    expect(await db.select(db.uploads).get(), isEmpty);
    expect(await db.select(db.attachments).get(), isEmpty, reason: '普通的附件表里没有它');

    // 回环服务：私密笔记拿到的是解密后的（整个、中间一段），缩略图也是；普通笔记拿不到
    final resolver = h.container.read(attachmentResolverProvider);
    final body = (await io(tester, () => resolver(id, vault: true)))!;
    expect((body.mime, body.size), ('image/png', 3000));
    expect(await readAll(tester, body), plain);
    expect(await readAll(tester, body, 100, 200), plain.sublist(100, 200));
    final thumb = (await io(tester, () => resolver(id, thumb: true, vault: true)))!;
    expect(thumb.mime, 'image/jpeg');
    expect(await readAll(tester, thumb), List.filled(30, 7));
    expect(await io(tester, () => resolver(id)), isNull);
    expect(await io(tester, () => resolver(id, thumb: true)), isNull);

    // 正文推上去时带着它（私密流）
    await tester.pump(const Duration(seconds: 5));
    await settleIo(tester);
    expect(vault.pushed.any((m) => (m['attachment_ids'] as List?)?.contains(id) ?? false), isTrue);
    expect(pushedContains(vault, 'scan.png'), isFalse);
  });

  testWidgets('Web 传的私密附件：图片把密文下载进缓存再解密着给；视频不进缓存，按要的范围向实例要对应的密文块，'
      '跨块、从中间到结尾都对', (tester) async {
    final image = pattern(4000, 3);
    final video = pattern(2 * chunkPlainBytes + 5000, 7);
    final (h, vault, _) = await pumpVault(
      tester,
      also: (h, vault) {
        vault.webAttachment(imageId, image, name: '扫描件.png', mime: 'image/png', thumb: List.filled(20, 9));
        vault.webAttachment(videoId, video, name: '录像.mp4', mime: 'video/mp4');
      },
    );
    await unlock(tester);
    final db = storeOf(h);
    expect(await db.select(db.vaultAttachments).get(), hasLength(2));
    final resolver = h.container.read(attachmentResolverProvider);
    final files = (await io(tester, () => h.container.read(attachmentFilesProvider.future)))!;

    final picture = (await io(tester, () => resolver(imageId, vault: true)))!;
    expect(picture, isA<DecryptingFileAttachment>());
    expect(await readAll(tester, picture), image);
    expect(files.fileOf(imageId).lengthSync(), cipherSize(4000), reason: '缓存里是密文');
    final thumb = (await io(tester, () => resolver(imageId, thumb: true, vault: true)))!;
    expect(await readAll(tester, thumb), List.filled(20, 9));

    vault.fileRanges.clear();
    final clip = (await io(tester, () => resolver(videoId, vault: true)))!;
    expect(clip, isA<DecryptingRemoteAttachment>());
    expect((clip.mime, clip.size), ('video/mp4', video.length));
    // 跨过第一、二块的边界：要前两块的密文
    expect(
      await readAll(tester, clip, chunkPlainBytes - 10, chunkPlainBytes + 10),
      video.sublist(chunkPlainBytes - 10, chunkPlainBytes + 10),
    );
    expect(vault.fileRanges.single, 'bytes=0-${2 * chunkCipherBytes - 1}');
    // 从最后一块的中间到结尾
    vault.fileRanges.clear();
    final from = 2 * chunkPlainBytes + 100;
    expect(await readAll(tester, clip, from, video.length), video.sublist(from));
    expect(vault.fileRanges.single, 'bytes=${2 * chunkCipherBytes}-${cipherSize(video.length) - 1}');
    expect(await files.has(videoId), isFalse, reason: '视频边下边解，不进缓存');
  });

  testWidgets('点私密笔记里的文件卡片：先说明会以明文交给别的应用，取消就什么都不做；交出去的是解密的副本，上锁时删掉'
      '（刚交出去的等 15 秒）；上锁时清掉显示过私密笔记的编辑页，回环服务不再给私密附件', (tester) async {
    final editor = FakeEditorRuntime();
    final pdf = pattern(5000, 5);
    final (h, vault, _) = await pumpVault(
      tester,
      editor: editor,
      also: (h, vault) => vault.webAttachment(pdfId, pdf, name: '合同.pdf', mime: 'application/pdf'),
    );
    await unlock(tester);
    await tapKey(tester, 'note-$vaultNoteId');
    expect(editor.vaultShown, isTrue);

    editor.emit('openAttachment', {'id': pdfId});
    await settleIo(tester, until: () => find.byKey(const Key('vault-open-confirm')).evaluate().isNotEmpty);
    expect(find.text('交给别的应用打开？'), findsOneWidget);
    expect(find.textContaining('「合同.pdf」会解密后交给别的应用'), findsOneWidget);
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();
    expect(h.attachments.opened, isEmpty);
    expect(vault.fileRanges, isEmpty, reason: '没下载');

    editor.emit('openAttachment', {'id': pdfId});
    await settleIo(tester, until: () => find.byKey(const Key('vault-open-confirm')).evaluate().isNotEmpty);
    await tester.tap(find.byKey(const Key('vault-open-confirm')));
    await tester.pump();
    await settleIo(tester, until: () => h.attachments.opened.isNotEmpty);
    final (path, mime) = h.attachments.opened.single;
    expect(mime, 'application/pdf');
    expect(path, contains('/open/vault/'));
    expect(path, endsWith('/合同.pdf'));
    expect(File(path).readAsBytesSync(), pdf);
    await settleIo(tester);

    // 上锁：编辑页清理过、重新加载；刚交出去的副本先留着，15 秒后删
    await back(tester);
    await tapKey(tester, 'vault-lock');
    await settleIo(tester);
    expect((editor.scrubs, editor.reloads), (1, 1));
    expect(editor.vaultShown, isFalse);
    expect(File(path).existsSync(), isTrue);
    // App 被冻住时 Dart 的计时器不走：同一个目录也交给原生的任务到时删
    final (expired, after) = h.attachments.expiredHandOffs.single;
    expect(expired, [File(path).parent.path]);
    expect(after, lessThanOrEqualTo(const Duration(seconds: 15)));
    expect(h.attachments.handOffWatches, 0, reason: '私密的副本跟着上锁删，不看手机锁没锁');
    await tester.pump(const Duration(seconds: 16));
    expect(File(path).existsSync(), isFalse);
    final resolver = h.container.read(attachmentResolverProvider);
    expect(await io(tester, () => resolver(pdfId, vault: true)), isNull);
  });

  testWidgets('外部图片和音视频按笔记所在的区用各自的设置：普通笔记「点击后加载」，私密笔记「不加载」', (tester) async {
    final editor = FakeEditorRuntime();
    await pumpVault(tester, editor: editor);
    await openWelcome(tester);
    expect(editor.externalMedia, 'click');
    await back(tester);
    await back(tester);
    await unlock(tester);
    await tapKey(tester, 'note-$vaultNoteId');
    await settleIo(tester);
    expect(editor.externalMedia, 'never');
    expect(editor.mediaPolicies.last, ('never', 'clear'), reason: '上一篇先清掉、策略先换好，再放这一篇');
  });

  testWidgets('只看过普通笔记就上锁：编辑页不清理', (tester) async {
    final editor = FakeEditorRuntime();
    await pumpVault(tester, editor: editor);
    await openWelcome(tester);
    await back(tester);
    await back(tester);
    await unlock(tester);
    await tapKey(tester, 'vault-lock');
    await settleIo(tester);
    expect(editor.scrubs, 0);
  });

  testWidgets('Wi-Fi 下预先下载：解锁着时也下载私密的图片（只下密文），视频不下；私密笔记本在别处重建后，缓存里旧的密文删掉', (tester) async {
    final image = pattern(4000, 11);
    final (h, vault, _) = await pumpVault(
      tester,
      also: (h, vault) {
        vault.webAttachment(imageId, image, name: 'a.png', mime: 'image/png');
        vault.webAttachment(videoId, pattern(5000), name: 'b.mp4', mime: 'video/mp4');
      },
    );
    h.attachments.unmeteredNetwork = true;
    final files = (await io(tester, () => h.container.read(attachmentFilesProvider.future)))!;
    await unlock(tester);
    await settleIo(tester, until: () => files.fileOf(imageId).existsSync());
    await settleIo(tester);
    expect(await files.has(imageId), isTrue);
    expect(files.fileOf(imageId).readAsBytesSync(), isNot(image));
    expect(await files.has(videoId), isFalse);

    // 别处重建了私密笔记本：新的二级密码、新的 Vault Key。解锁时本地旧的私密数据清掉，缓存里的密文也删掉
    await tapKey(tester, 'vault-lock');
    vault.attachments.clear();
    vault.notes.clear();
    vault.bodies.clear();
    await vault.seed(password: 'another pass 456');
    await unlock(tester, password: 'another pass 456');
    await settleIo(tester, until: () => !files.fileOf(imageId).existsSync());
    expect(await files.has(imageId), isFalse);
  });

  testWidgets('私密附件被服务端拒绝：私密笔记本里的通知不写文件名', (tester) async {
    final editor = FakeEditorRuntime();
    final (h, _, _) = await pumpVault(tester, editor: editor);
    h.server.routes['POST $origin/api/v1/attachments'] = (_, _) => apiError(507, 'storage_full');
    await unlock(tester);
    await tapKey(tester, 'note-$vaultNoteId');
    await tapKey(tester, 'note-edit');
    h.attachments.next = [h.attachments.file('病历.pdf', pattern(100))];
    await tapTool(tester, 'tool-upload');
    await settleIo(tester, until: () => h.server.calls.any((call) => call.endsWith('/api/v1/attachments')));
    await settleIo(tester);
    final db = storeOf(h);
    final notice = (await db.select(db.syncNotices).get()).single;
    expect((notice.scope, notice.title, notice.code), ('vault', '', 'storage_full'));
    await back(tester);
    expect(find.textContaining('一个私密附件上传失败：附件总容量已达上限'), findsOneWidget);
    expect(find.textContaining('「病历.pdf」上传失败'), findsNothing);
  });
}
