// M11 阶段 6：私密附件，在模拟器上对本机起的、带本地 R2 的全新实例跑（真的 WebView、真的加解密和 Argon2id）：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791 --attachments
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --port 8791 --out build/screens/vault-attachments -- \
//     flutter test integration_test/vault_attachments_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// tool/screens.py 看到 `SNSHOT` 截屏，`SNPUSH` 把电脑上用 ffmpeg 生成的视频写进 App 的缓存目录（support/host_samples.dart），
// `SNBACK` 按返回键（交给别的应用打开之后回来）。私密笔记本留在服务端上，每次要重新起实例。
//
// 走一遍：
// - App 登录、创建私密笔记本（直接调会话，向导的截图在 vault_screens_test）。「Web」（这台手机上另一个会话，自己用二级密码
//   解锁、解开 Vault Key）传一张图、一段约 3 MB 的视频（跨四块密文）、一个文本文件，都在本机加密好再传；App 写一篇
//   引用它们的私密笔记；
// - App 打开这篇：图片显示出来（密文下载进缓存，回环服务现解密），视频能播、能拖到最后一块里（按 Range 向实例要
//   对应的密文块、边下边解，不进缓存）；
// - App 在这篇里插入一张图、一段视频（走真的平台通道：类型、尺寸、时长、缩略图）：服务端收到的是密文，「Web」用
//   Vault Key 解开和原来的一样，缩略图也解得开；编辑器里插入的图片从本机的密文现解密显示；
// - 点文本文件的卡片：先说明会以明文交给别的应用；交出去（模拟器上没有能打开的应用时提示，副本马上删掉）；
// - 上锁：编辑页清理过（回环服务换了端口和令牌）、重新加载好了；交出去的副本、加密前的暂存都没了；App 的目录里
//   找不到这几个附件的明文；
// - 移除实例。
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/core/editor/editor_runtime.dart';
import 'package:securenote/core/platform/attachment_platform.dart';
import 'package:securenote/domain/attachments/attachments.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
import 'package:securenote/domain/instances/instances_controller.dart';
import 'package:securenote/domain/library/library_actions.dart';
import 'package:securenote/domain/library/space.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/domain/vault/vault_session.dart';
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_crypto/vault_items.dart';
import 'package:sn_store/sn_store.dart';

import 'editor_test.dart' show password, removeInstance;
import 'support/host_samples.dart';
import 'support/sample_media.dart';
import 'support/vault_entry.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const vaultPassword = 'Vault-Secret-2026!';

void log(String line) {
  // ignore: avoid_print
  print(line);
}

bool present(String key) => find.byKey(Key(key)).evaluate().isNotEmpty;

/// 等到条件成立，只用计时器等、不 pump（交给别的应用打开时 App 不在前台）。帧策略是 fullyLive
Future<void> waitFor(
  Future<bool> Function() done, {
  required String what,
  Duration timeout = const Duration(seconds: 90),
}) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await Future<void>.delayed(const Duration(milliseconds: 250));
    if (await done()) return;
  }
  fail('timed out: $what');
}

Future<void> shot(WidgetTester tester, String name) async {
  await tester.pumpAndSettle();
  log('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

Future<void> tapKey(WidgetTester tester, String key) async {
  await tester.tap(find.byKey(Key(key)));
  await tester.pumpAndSettle();
}

Future<void> back(WidgetTester tester) async {
  await tester.tap(find.byType(CupertinoNavigationBarBackButton).last);
  await tester.pumpAndSettle();
}

/// [haystack] 里有没有 [needle]
bool containsBytes(Uint8List haystack, List<int> needle) {
  outer:
  for (var i = 0; i + needle.length <= haystack.length; i++) {
    for (var j = 0; j < needle.length; j++) {
      if (haystack[i + j] != needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy =
      LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('私密附件：Web 传的看得到、视频能拖；App 插入的只传密文；文件卡片先说明；上锁后不留明文', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final temp = await getTemporaryDirectory();
    Future<File> write(String name, List<int> bytes) async =>
        File('${temp.path}/${DateTime.now().microsecondsSinceEpoch}-$name')..writeAsBytesSync(bytes);

    // ---- App：连接、登录，创建私密笔记本
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tapKey(tester, 'connect-next');
    await waitFor(() async => present('login-password'), what: 'login');
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tapKey(tester, 'login-submit');
    await waitFor(() async => find.byType(LibraryPage).evaluate().isNotEmpty, what: 'library');
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    final instanceId = container.read(instancesProvider).currentId!;
    final session = container.read(vaultSessionProvider.notifier);
    final prepared = await session.prepareCreation(vaultPassword);
    await session.commitCreation(prepared, reauth: () async => fail('reauth required'));
    await waitFor(() async => container.read(editorEngineProvider) is! EditorWarming, what: 'webview warm');
    final engine = container.read(editorEngineProvider);
    if (engine is! EditorReady) {
      log('WebView unavailable; private attachments need the editor');
      await removeInstance(tester);
      return;
    }
    WebEditorRuntime runtime() => (container.read(editorEngineProvider) as EditorReady).runtime as WebEditorRuntime;
    Future<Object?> js(String script) => runtime().controller.runJavaScriptReturningResult(script);
    Future<num> jsNumber(String script) async => num.tryParse('${await js(script)}') ?? -1;
    final db = (await container.read(currentStoreProvider.future))!;
    final files = (await container.read(attachmentFilesProvider.future))!;
    await waitFor(() async => (await db.readState()).attachmentsEnabled == true, what: 'capabilities');

    // ---- 「Web」：另一个会话，自己用二级密码解锁、解开 Vault Key
    final web = ApiClient(baseUrl: baseUrl);
    final crypto = await sc.SnCrypto.init();
    final params = await web.call((api) => api.auth.getAuthParams());
    web.token = (await web.call(
      (api) async => api.auth.login(
        body: LoginRequest(
          loginAuth: await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson())),
          deviceName: 'vault_attachments_test (web)',
          client: ClientKind.app,
        ),
      ),
    )).token;
    final vaultParams = (await web.call((api) => api.vault.getVault())).params!;
    final keys = await crypto.deriveVaultPasswordKeys(
      vaultPassword,
      vaultParams.kdfSalt,
      sc.KdfParams.fromJson(vaultParams.kdf.toJson()),
    );
    final grant = await web.call(
      (api) => api.vault.unlockVault(
        body: VaultUnlockRequest(method: VaultUnlockRequestMethod.password, auth: keys.auth),
      ),
    );
    final ring = VaultKeyring(
      crypto,
      instanceId: instanceId,
      vkId: grant.vkId,
      vaultKey: crypto.unwrapVaultKey(
        keys.kek,
        sc.fromBase64Url(grant.keyslot.wrappedVk),
        instanceId: instanceId,
        vkId: grant.vkId,
        slotId: grant.keyslot.id,
      ),
    );

    /// 「Web」传一个私密附件：本机加密（和 Web 的 vault-attachments.ts 一样），服务端只拿到密文
    Future<String> webUpload(List<int> bytes, {required String name, required String mime, Uint8List? thumb}) async {
      final id = uuidv7();
      final made = ring.newDek(id);
      final prefix = crypto.generateNoncePrefix();
      final sealed = crypto.encryptBytes(
        made.dek,
        prefix,
        sc.ChunkAad(instanceId: instanceId, attachmentId: id),
        Uint8List.fromList(bytes),
      );
      final sealedThumb = thumb == null ? null : ring.sealThumbnail(made.dek, id, thumb);
      await web.call(
        (api) => api.attachments.initAttachmentUpload(
          body: AttachmentInit(
            id: id,
            scope: SyncScope.vault,
            kind: AttachmentKind.file,
            size: sealed.length,
            thumbSize: sealedThumb?.length ?? 0,
            name: '',
            mime: 'application/octet-stream',
            metaEnc: ring.sealAttachmentMeta(
              made.dek,
              id,
              AttachmentMeta(
                name: name,
                mime: mime,
                size: bytes.length,
                thumbMime: thumb == null ? null : 'image/jpeg',
              ),
            ),
            wrappedDek: made.wrapped,
            noncePrefix: sc.toBase64Url(prefix),
          ),
        ),
      );
      final body = await write('$id.sealed', sealed);
      await web.putFile('/api/v1/attachments/$id/body', body, length: sealed.length);
      await body.delete();
      if (sealedThumb != null) {
        final thumbFile = await write('$id.thumb.sealed', sealedThumb);
        await web.putFile(
          '/api/v1/attachments/$id/thumb',
          thumbFile,
          length: sealedThumb.length,
          contentType: 'application/octet-stream',
        );
        await thumbFile.delete();
      }
      await web.call((api) => api.attachments.completeAttachmentUpload(id: id));
      return id;
    }

    final webImageBytes = await samplePng(300, 200);
    // 「Web」传的视频约 3 MB，跨四块密文：拖到后面时要的是后面几块；App 插入的是竖拍的那段（核对宽高、时长）
    final longVideo = await (await hostSample('chunks.mp4')).readAsBytes();
    final video = await (await hostSample('portrait.mp4')).readAsBytes();
    final textBytes = utf8.encode('私密附件的说明：只在明文里出现的一句话 7f3a9c。');
    final webImage = await webUpload(
      webImageBytes,
      name: '网页的图.png',
      mime: 'image/png',
      thumb: await samplePng(48, 32),
    );
    final webVideo = await webUpload(longVideo, name: '网页的视频.mp4', mime: 'video/mp4');
    final webText = await webUpload(textBytes, name: '说明.txt', mime: 'text/plain');
    log('web uploaded image ${webImageBytes.length} video ${longVideo.length} text ${textBytes.length}');

    // ---- App：写一篇引用它们的私密笔记，同步（推上去、拉下私密附件）
    final writer = await container.read(libraryActionsProvider(Space.vault)).writer();
    const title = '私密附件样例';
    final markdown =
        '图：\n\n![网页的图](sn-attachment:$webImage)\n\n![网页的视频](sn-attachment:$webVideo#video)\n\n'
        '[说明.txt](sn-attachment:$webText)\n';
    final note = await writer.createNote(
      title: title,
      body: NoteBody(
        format: 'markdown',
        markdown: markdown,
        excerpt: '图：',
        schemaVersion: 0,
        attachmentIds: [webImage, webVideo, webText],
      ),
    );
    await container.read(syncControllerProvider.notifier).syncNow();
    await waitFor(
      () async => (await db.select(db.vaultAttachments).get()).length == 3,
      what: 'vault attachments pulled',
    );
    expect(await db.select(db.attachments).get(), isEmpty, reason: '普通的附件表里没有它们');

    // ---- 阅读视图：图片显示出来（密文下载进缓存，现解密），视频能播、能拖（边下边解，不进缓存）
    await openVault(tester);
    await tester.tap(find.text(title));
    await tester.pumpAndSettle();
    await waitFor(
      () async => await jsNumber("document.querySelector('.sn-host.is-viewer img')?.naturalWidth ?? 0") == 300,
      what: 'private image shown',
    );
    expect(await files.has(webImage), isTrue);
    final cachedImage = await files.fileOf(webImage).readAsBytes();
    expect(cachedImage.length, sc.cipherSize(webImageBytes.length), reason: '缓存里是密文');
    expect(containsBytes(cachedImage, webImageBytes.sublist(40, 72)), isFalse);
    await waitFor(
      () async => await jsNumber("document.querySelector('.sn-host.is-viewer video')?.readyState ?? -1") >= 1,
      what: 'private video metadata',
    );
    expect(await jsNumber("document.querySelector('.sn-host.is-viewer video').duration"), closeTo(12, 0.2));
    // 拖到最后一块里：播放器按 Range 要后面的，回环服务向实例要对应的密文块
    await js("document.querySelector('.sn-host.is-viewer video').currentTime = 10.5");
    await waitFor(
      () async =>
          await js(
            "(v => !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - 10.5) < 0.3)("
            "document.querySelector('.sn-host.is-viewer video'))",
          ) ==
          true,
      what: 'private video seeked',
    );
    expect(await files.has(webVideo), isFalse, reason: '视频边下边解，不放进缓存');
    await shot(tester, '60-vault-note-media');

    // ---- 编辑：插入一张图、一段视频（和工具栏选好文件之后走的是同一条路）
    await tapKey(tester, 'note-edit');
    await waitFor(() async => await js("document.querySelector('.cm-content') !== null") == true, what: 'source');
    final uploads = container.read(uploadControllerProvider.notifier);
    var tokens = 0;
    final pickedPaths = <String>[];
    Future<InsertedAttachment> insert(String name, List<int> bytes) async {
      final file = await write(name, bytes);
      pickedPaths.add(file.path);
      final token = 'it-${tokens++}';
      expect(await runtime().request('beginUpload', {'token': token, 'name': name}), true);
      final inserted = await uploads.add(PickedFile(file.path, name), noteId: note, space: Space.vault);
      await runtime().request('finishUpload', {'token': token, 'attachment': inserted.toJson()});
      expect(file.existsSync(), isFalse, reason: '选择器的副本挪走、加密后删掉了');
      return inserted;
    }

    final photoBytes = await samplePng(1200, 800);
    final photo = await insert('手机的图.png', photoBytes);
    final clip = await insert('手机的视频.mp4', video);
    expect([photo.kind, clip.kind], ['image', 'video']);
    final queued = await (db.select(db.uploads)).get();
    for (final row in queued) {
      expect((row.scope, row.name, row.mime, row.kind), ('vault', '', 'application/octet-stream', 'file'));
      expect((row.width, row.height, row.durationMs, row.sha256), (null, null, null, null));
    }
    expect(containsBytes(await files.fileOf(photo.id).readAsBytes(), photoBytes.sublist(40, 72)), isFalse);
    await waitFor(() async => (await db.select(db.uploads).get()).isEmpty, what: 'uploaded');
    final scratch = Directory('${temp.path}/vault-scratch');
    expect(scratch.existsSync() ? scratch.listSync() : const <FileSystemEntity>[], isEmpty, reason: '暂存的明文删掉了');

    // 「Web」读到的：密文，用 Vault Key 解开和原来的一样；元数据、缩略图也解得开
    final page = await web.call((api) => api.sync.getSyncChanges(scope: SyncScope.vault, cursor: 0, limit: 500));
    VaultAttachment sealedOf(String id) => page.vaultAttachments.firstWhere((a) => a.id == id);
    Future<List<int>> serverFile(String id, {bool thumb = false}) async {
      final target = File('${temp.path}/check-$id${thumb ? '-thumb' : ''}');
      await web.downloadFile(id, target, thumb: thumb);
      final bytes = await target.readAsBytes();
      await target.delete();
      return bytes;
    }

    Future<({AttachmentMeta meta, List<int> body, Uint8List? thumb})> webOpen(String id) async {
      final row = sealedOf(id);
      final dek = ring.openDek(row.wrappedDek, id);
      final meta = ring.openAttachmentMeta(dek, id, row.metaEnc);
      final body = crypto.decryptBytes(
        dek,
        sc.fromBase64Url(row.noncePrefix),
        sc.ChunkAad(instanceId: instanceId, attachmentId: id),
        Uint8List.fromList(await serverFile(id)),
      );
      final thumb = row.hasThumb
          ? ring.openThumbnail(dek, id, Uint8List.fromList(await serverFile(id, thumb: true)))
          : null;
      return (meta: meta, body: body, thumb: thumb);
    }

    final openedPhoto = await webOpen(photo.id);
    expect(openedPhoto.body, photoBytes);
    expect((openedPhoto.meta.name, openedPhoto.meta.mime), ('手机的图.png', 'image/png'));
    expect((openedPhoto.meta.width, openedPhoto.meta.height, openedPhoto.meta.thumbMime), (1200, 800, 'image/jpeg'));
    expect(openedPhoto.thumb, isNotNull);
    final openedClip = await webOpen(clip.id);
    expect(openedClip.body, video);
    expect(openedClip.meta.mime, 'video/mp4');
    expect(openedClip.meta.duration, closeTo(4000, 100));
    expect((openedClip.meta.width, openedClip.meta.height), (720, 1280), reason: '竖拍的视频按旋转之后的宽高记');
    expect(openedClip.thumb, isNotNull, reason: '视频取了第一帧做缩略图，加密成种类 7');
    log('app uploaded: photo ${sealedOf(photo.id).size} bytes sealed, clip ${sealedOf(clip.id).size}');

    // 编辑器里插入的图片从本机的密文现解密显示
    await tapKey(tester, 'view-preview');
    await waitFor(
      () async =>
          await jsNumber(
            "[...document.querySelectorAll('.sn-md-preview img')].filter(i => i.naturalWidth === 1200).length",
          ) ==
          1,
      what: 'inserted private image shown',
    );
    await shot(tester, '61-vault-inserted');
    await tapKey(tester, 'view-source');
    await tapKey(tester, 'note-done');

    // ---- 点文本文件的卡片：先说明会以明文交给别的应用
    await waitFor(
      () async => await js("document.querySelector('.sn-host.is-viewer .sn-file') !== null") == true,
      what: 'file card',
    );
    await js("document.querySelector('.sn-host.is-viewer .sn-file').click()");
    await waitFor(() async {
      await tester.pump();
      return present('vault-open-confirm');
    }, what: 'open confirm');
    await shot(tester, '62-vault-open-confirm');
    final openDir = Directory('${(await container.read(attachmentOpenDirProvider.future)).path}/vault');
    await tapKey(tester, 'vault-open-confirm');
    // 模拟器上有能打开文本的应用就交出去（App 到了后台），按返回键回来；没有就提示，副本马上删掉
    var handedOff = false;
    await waitFor(() async {
      if (WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) handedOff = true;
      return handedOff || find.text('手机上没有能打开这种文件的应用。').evaluate().isNotEmpty;
    }, what: 'handed off or no app');
    if (handedOff) {
      log('handed off to another app');
      await Future<void>.delayed(const Duration(seconds: 3));
      log('SNBACK');
      await waitFor(
        () async => WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed,
        what: 'back from the other app',
      );
      final copies = openDir.listSync(recursive: true).whereType<File>().toList();
      expect(copies.single.path, endsWith('/说明.txt'));
      expect(copies.single.readAsBytesSync(), textBytes);
    } else {
      log('no app can open text/plain here');
      expect(openDir.existsSync() ? openDir.listSync(recursive: true).whereType<File>() : const <File>[], isEmpty);
    }
    await tester.pumpAndSettle();

    // ---- 上锁：编辑页清理过、重新加载好；交出去的副本、暂存都没了；App 的目录里没有这几个附件的明文
    final portBefore = runtime().server.port;
    await back(tester);
    await tapKey(tester, 'vault-lock');
    await waitFor(() async => container.read(editorEngineProvider) is EditorReady, what: 'editor reloaded');
    expect(runtime().server.port, isNot(portBefore), reason: '回环服务停掉再起，换了端口和令牌');
    expect(runtime().vaultShown, isFalse);
    // 刚交出去的等 15 秒再删
    await Future<void>.delayed(const Duration(seconds: 16));
    expect(openDir.existsSync() ? openDir.listSync(recursive: true).whereType<File>() : const <File>[], isEmpty);
    expect(scratch.existsSync() ? scratch.listSync() : const <FileSystemEntity>[], isEmpty);
    await shot(tester, '63-vault-locked');

    // 测试自己放的视频样例（明文）不算
    final samples = Directory('${temp.path}/samples');
    if (samples.existsSync()) samples.deleteSync(recursive: true);
    final dataRoot = (await getApplicationSupportDirectory()).parent;
    final markers = {
      '网页的图': webImageBytes.sublist(40, 72),
      '视频': video.sublist(video.length ~/ 2, video.length ~/ 2 + 32),
      '网页的视频': longVideo.sublist(longVideo.length ~/ 2, longVideo.length ~/ 2 + 32),
      '说明': utf8.encode('只在明文里出现的一句话 7f3a9c'),
      '手机的图': photoBytes.sublist(40, 72),
    };
    var scanned = 0;
    for (final entity in dataRoot.listSync(recursive: true, followLinks: false)) {
      if (entity is! File) continue;
      final Uint8List bytes;
      try {
        if (entity.lengthSync() > 64 * 1024 * 1024) continue;
        bytes = entity.readAsBytesSync();
      } on FileSystemException {
        continue;
      }
      scanned++;
      for (final MapEntry(key: name, value: marker) in markers.entries) {
        expect(containsBytes(bytes, marker), isFalse, reason: '$name 的明文出现在 ${entity.path}');
      }
    }
    log('scanned $scanned files under ${dataRoot.path}: no plaintext of the private attachments');
    for (final path in pickedPaths) {
      expect(File(path).existsSync(), isFalse);
    }

    ring.dispose();
    web.close();
    await tapKey(tester, 'tab-notes');
    await removeInstance(tester);
  });
}
