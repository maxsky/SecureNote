// 附件（docs/11-attachments.md，D37「先插入、后台上传」），在模拟器上用真的 WebView、对本机起的、带本地 R2 的实例跑：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791 --attachments
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --port 8791 -- \
//     flutter test integration_test/attachments_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// tool/screens.py 看到 `SNNET offline` / `SNNET online` 就去掉、恢复 adb reverse（断网）；看到 `SNPUSH` 就把电脑上
// 用 ffmpeg 生成的视频写进 App 的缓存目录（support/host_samples.dart，电脑上要装 ffmpeg）。
// 视频像手机竖着拍的：H.264 High（有 B 帧）带 AAC 音轨，画面按 1280×720 存、带 90 度旋转，索引在文件末尾。
//
// 走一遍：
// - 「Web」传一张图、一段视频，建一篇引用它们的笔记；App 的阅读视图里图片显示出来（下载进缓存），视频能播、
//   能拖动进度（不进缓存，按 Range 转发给实例，索引在末尾也能播）；
// - App 在这篇里插入一张图、一段视频、一个文件（走真的平台通道：类型、尺寸、时长、缩略图），传上去，「Web」那边
//   读到的内容一样，有缩略图，引用也声明了；竖拍视频的宽高按旋转之后记（720×1280），缩略图也是竖的；
// - 断网时插入一张图：马上在编辑器里显示（本机的副本），插入一个 20 MiB 的文件排队；联网后传上去；
//   大文件分片传到一半再断网，联网后接着传完，内容一样；
// - 「交给系统打开」：没有 App 能打开的类型返回 false（FileProvider 的路径配置是对的）。
// - 缓存加密（M12 阶段 5）：缓存里的文件是密文，交出去的副本解密出来和原来的一样；最后扫一遍 App 的全部文件（数据目录、
//   缓存、WebView 的目录），找不到这几个附件的明文（图片、视频、文件、大文件中间的一段）。
// 真机上加 --dart-define=SN_PHYSICAL=true：不做「交给系统打开」那一步（真机上常有认领任何类型的 App）。
// 选择器（系统的相册、文件选择）在部件测试里测；这里从「选好了文件」开始，和工具栏按钮之后走的是同一条路。
// 结束时移除实例，回到连接页。
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:crypto/crypto.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/core/editor/editor_runtime.dart';
import 'package:securenote/core/platform/attachment_platform.dart';
import 'package:securenote/domain/attachments/attachments.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_store/sn_store.dart';

import 'editor_test.dart' show password, pumpUntil, removeInstance, tap;
import 'support/host_samples.dart';
import 'support/sample_media.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');

/// 在真机上跑（不是模拟器）
const physical = bool.fromEnvironment('SN_PHYSICAL');

void log(String line) {
  // ignore: avoid_print
  print(line);
}

/// [haystack] 里有没有连续的一段等于 [needle]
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

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Web 传的看得到、视频能拖；App 插入的传上去；断网插入、联网续传', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final temp = await getTemporaryDirectory();
    Future<File> write(String name, List<int> bytes) async =>
        File('${temp.path}/${DateTime.now().microsecondsSinceEpoch}-$name')..writeAsBytesSync(bytes);

    // ---- 「Web」：登录，传一张图、一段视频，建一篇引用它们的 Markdown 笔记
    final web = ApiClient(baseUrl: baseUrl);
    final params = await web.call((api) => api.auth.getAuthParams());
    final crypto = await sc.SnCrypto.init();
    final auth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
    web.token = (await web.call(
      (api) => api.auth.login(
        body: LoginRequest(loginAuth: auth, deviceName: 'attachments_test (web)', client: ClientKind.app),
      ),
    )).token;
    Future<String> webUpload(
      List<int> bytes, {
      required String kind,
      required String mime,
      required String name,
    }) async {
      final id = uuidv7();
      await web.call(
        (api) => api.attachments.initAttachmentUpload(
          body: AttachmentInit(
            id: id,
            scope: SyncScope.normal,
            kind: AttachmentKind.fromJson(kind),
            size: bytes.length,
            name: name,
            mime: mime,
          ),
        ),
      );
      final file = await write(name, bytes);
      await web.putFile('/api/v1/attachments/$id/body', file, length: bytes.length);
      // 「Web」一侧传完就删：最后扫 App 的目录找明文时不算它
      await file.delete();
      await web.call((api) => api.attachments.completeAttachmentUpload(id: id));
      return id;
    }

    final webImageBytes = await samplePng(300, 200);
    final webImage = await webUpload(webImageBytes, kind: 'image', mime: 'image/png', name: 'web.png');
    final video = await (await hostSample('portrait.mp4')).readAsBytes();
    final webVideo = await webUpload(video, kind: 'video', mime: 'video/mp4', name: 'web.mp4');
    final note = uuidv7();
    final run = DateTime.now().millisecondsSinceEpoch % 100000;
    final title = '附件样例 $run';
    final markdown = '图：\n\n![网页的图](sn-attachment:$webImage)\n\n![网页的视频](sn-attachment:$webVideo#video)\n';
    final created = await web.pushMutations(SyncScope.normal, [
      {
        'mutation_id': 'attachments-test-$run',
        'type': 'note.create',
        'id': note,
        'title': title,
        'format': 'markdown',
        'markdown': markdown,
        'excerpt': '图：',
        'schema_version': 0,
        'attachment_ids': [webImage, webVideo],
      },
    ]);
    expect(created.results.single.status, MutationStatus.ok);

    // ---- App：连接、登录
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await pumpUntil(tester, () async => find.byKey(const Key('login-password')).evaluate().isNotEmpty, what: 'login');
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tester.tap(find.byKey(const Key('login-submit')));
    await pumpUntil(tester, () async => find.text(title).evaluate().isNotEmpty, what: 'list');
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    await pumpUntil(tester, () async => container.read(editorEngineProvider) is! EditorWarming, what: 'webview warm');
    if (container.read(editorEngineProvider) case EditorUnavailable(:final info)) {
      // 系统 WebView 低于 126：笔记页只有纯文本，附件显示不了，也插入不了
      log('WebView unavailable: ${info?.versionName}; attachments need the editor');
      await removeInstance(tester);
      web.close();
      return;
    }
    final runtime = (container.read(editorEngineProvider) as EditorReady).runtime as WebEditorRuntime;
    Future<Object?> js(String script) => runtime.controller.runJavaScriptReturningResult(script);
    Future<num> jsNumber(String script) async => num.tryParse('${await js(script)}') ?? -1;
    final db = (await container.read(currentStoreProvider.future))!;
    final files = (await container.read(attachmentFilesProvider.future))!;
    // 核对 meta 时记下了附件启用、限额
    await pumpUntil(tester, () async => (await db.readState()).attachmentsEnabled == true, what: 'capabilities');

    // ---- 阅读视图：Web 传的图片显示出来（下载进了缓存），视频能播、能拖动进度（按 Range 转发，不进缓存）
    await tap(tester, find.text(title));
    await pumpUntil(
      tester,
      () async => await jsNumber("document.querySelector('.sn-host.is-viewer img')?.naturalWidth ?? 0") == 300,
      what: 'web image shown',
    );
    expect(await files.has(webImage), isTrue);
    await pumpUntil(
      tester,
      () async => await jsNumber("document.querySelector('.sn-host.is-viewer video')?.readyState ?? -1") >= 1,
      what: 'video metadata',
    );
    expect(await jsNumber("document.querySelector('.sn-host.is-viewer video').duration"), closeTo(4, 0.2));
    await js("document.querySelector('.sn-host.is-viewer video').currentTime = 3.25");
    await pumpUntil(
      tester,
      () async =>
          await js(
            "(v => !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - 3.25) < 0.3)("
            "document.querySelector('.sn-host.is-viewer video'))",
          ) ==
          true,
      what: 'video seeked',
    );
    expect(await files.has(webVideo), isFalse, reason: '视频边下边播，不放进缓存');

    // ---- 编辑：插入一张图、一段视频、一个文件（和工具栏选好文件之后走的是同一条路）
    await tap(tester, find.byKey(const Key('note-edit')));
    await pumpUntil(
      tester,
      () async => await js("document.querySelector('.cm-content') !== null") == true,
      what: 'source',
    );
    final uploads = container.read(uploadControllerProvider.notifier);
    var tokens = 0;
    Future<InsertedAttachment> insert(String name, List<int> bytes) async {
      final file = await write(name, bytes);
      final token = 'it-${tokens++}';
      expect(await runtime.request('beginUpload', {'token': token, 'name': name}), true);
      final inserted = await uploads.add(PickedFile(file.path, name), noteId: note);
      await runtime.request('finishUpload', {'token': token, 'attachment': inserted.toJson()});
      expect(file.existsSync(), isFalse, reason: '加密进了缓存，选好的明文删了');
      return inserted;
    }

    final photoBytes = await samplePng(1200, 800);
    final photo = await insert('手机的图.png', photoBytes);
    final clip = await insert('手机的视频.mp4', video);
    final text = await insert('说明.txt', utf8.encode('附件说明：本文件来自集成测试。'));
    expect([photo.kind, clip.kind, text.kind], ['image', 'video', 'file']);
    // 平台通道取到的信息：宽高、时长、缩略图
    final queued = {for (final row in await db.select(db.uploads).get()) row.id: row};
    for (final row in queued.values) {
      log('queued ${row.name} ${row.mime} ${row.width}x${row.height} ${row.durationMs}ms thumb ${row.thumbSize}');
    }
    // 传得快的可能已经传完了；没传完的看队列里记的
    Future<Attachment> serverAttachment(String id) async {
      final page = await web.call((api) => api.sync.getSyncChanges(scope: SyncScope.normal, cursor: 0, limit: 500));
      return page.attachments.firstWhere((a) => a.id == id);
    }

    await pumpUntil(
      tester,
      () async => (await db.select(db.uploads).get()).isEmpty,
      what: 'uploaded',
      timeout: const Duration(seconds: 60),
    );
    final serverPhoto = await serverAttachment(photo.id);
    expect((serverPhoto.width, serverPhoto.height, serverPhoto.hasThumb), (1200, 800, true));
    final serverClip = await serverAttachment(clip.id);
    expect(serverClip.mime, 'video/mp4');
    expect(serverClip.durationMs, closeTo(4000, 100));
    expect(serverClip.hasThumb, isTrue, reason: '视频取了第一帧做缩略图');
    expect((serverClip.width, serverClip.height), (720, 1280), reason: '竖拍的视频按旋转之后的宽高记');
    // 缩略图也转正了：竖的，最长边 480
    final thumbFile = File('${temp.path}/check-thumb-${clip.id}');
    await web.downloadFile(clip.id, thumbFile, thumb: true);
    final codec = await ui.instantiateImageCodec(await thumbFile.readAsBytes());
    final thumb = (await codec.getNextFrame()).image;
    log('video thumb ${thumb.width}x${thumb.height}');
    expect((thumb.width, thumb.height), (270, 480));
    thumb.dispose();
    codec.dispose();
    await thumbFile.delete();
    expect((await serverAttachment(text.id)).mime, 'text/plain');
    // 内容和本机的一样
    Future<List<int>> serverFile(String id) async {
      final target = File('${temp.path}/check-$id');
      await web.downloadFile(id, target);
      final bytes = await target.readAsBytes();
      await target.delete();
      return bytes;
    }

    expect(await serverFile(clip.id), video);
    expect(utf8.decode(await serverFile(text.id)), '附件说明：本文件来自集成测试。');
    // 编辑器里图片从回环服务显示（本机的副本）
    await tap(tester, find.byKey(const Key('view-preview')));
    await pumpUntil(
      tester,
      () async =>
          await jsNumber(
            "[...document.querySelectorAll('.sn-md-preview img')].filter(i => i.naturalWidth === 1200).length",
          ) ==
          1,
      what: 'inserted image shown',
    );
    await tap(tester, find.byKey(const Key('view-source')));
    // 停一下存进本地库、推上去：引用声明了（服务端「最大的附件」里列出这篇笔记）
    await pumpUntil(
      tester,
      () async {
        final largest = await web.call((api) => api.attachments.listLargestAttachments(limit: 50));
        final referenced = {
          for (final item in largest.items)
            if (item.notes.any((n) => n.id == note)) item.attachment.id,
        };
        return referenced.containsAll([webImage, webVideo, photo.id, clip.id, text.id]);
      },
      what: 'references declared',
      timeout: const Duration(seconds: 60),
    );

    // ---- 断网时插入：图片马上显示（本机的副本）；20 MiB 的文件排队
    log('SNNET offline');
    await Future<void>.delayed(const Duration(seconds: 2));
    final offlinePhotoBytes = await samplePng(640, 480);
    final offlinePhoto = await insert('断网的图.png', offlinePhotoBytes);
    final random = Random(7);
    final big = [for (var i = 0; i < 20 * 1024 * 1024; i++) random.nextInt(256)];
    final bigFile = await insert('大文件.bin', big);
    await tap(tester, find.byKey(const Key('view-preview')));
    await pumpUntil(
      tester,
      () async =>
          await jsNumber(
            "[...document.querySelectorAll('.sn-md-preview img')].filter(i => i.naturalWidth === 640).length",
          ) ==
          1,
      what: 'offline image shown from the local copy',
    );
    await tap(tester, find.byKey(const Key('view-source')));
    expect(find.byKey(const Key('note-uploading')), findsOneWidget);
    expect((await db.select(db.uploads).get()).map((row) => row.id), containsAll([offlinePhoto.id, bigFile.id]));

    // 联网：开始传；大文件传完第一片后再断网，联网后接着传完
    log('SNNET online');
    await Future<void>.delayed(const Duration(seconds: 2));
    unawaited(container.read(syncControllerProvider.notifier).syncNow());
    await pumpUntil(
      tester,
      () async {
        try {
          final session = await web.call((api) => api.attachments.getAttachmentUpload(id: bigFile.id));
          return session.upload.completedParts.isNotEmpty;
        } on ApiException {
          return false;
        }
      },
      what: 'first part uploaded',
      timeout: const Duration(seconds: 90),
    );
    log('SNNET offline');
    await Future<void>.delayed(const Duration(seconds: 3));
    log('SNNET online');
    await Future<void>.delayed(const Duration(seconds: 2));
    unawaited(container.read(syncControllerProvider.notifier).syncNow());
    await pumpUntil(
      tester,
      () async => (await db.select(db.uploads).get()).isEmpty,
      what: 'resumed and finished',
      timeout: const Duration(seconds: 120),
    );
    final serverBig = await serverFile(bigFile.id);
    expect(serverBig.length, big.length);
    expect(sha256.convert(serverBig), sha256.convert(big));
    expect((await serverAttachment(offlinePhoto.id)).width, 640);

    // ---- 交给系统打开：没有 App 能打开的类型返回 false，不报错（FileProvider 的路径配置是对的）。
    // 真机上常有认领任何类型的 App，会真的把它打开，所以真机（SN_PHYSICAL=true）上不做这一步
    if (!physical) {
      final openDir = await container.read(attachmentOpenDirProvider.future);
      final probe = File('${openDir.path}/probe/探测.sntest');
      await probe.create(recursive: true);
      await probe.writeAsString('probe');
      expect(await DeviceAttachmentPlatform().open(probe.path, 'application/x-securenote-test'), isFalse);
    }

    // ---- 缓存加密：缓存里是密文；交出去的那一份解密出来和原来的一样（交给别的 App 打开时走这一步）
    final cachedText = (await files.cached(text.id))!;
    expect(cachedText.sealed, isTrue);
    expect(containsBytes(await cachedText.file.readAsBytes(), utf8.encode('附件说明')), isFalse);
    final handOff = await container.read(attachmentHandOffsProvider).prepare('说明.txt');
    await cachedText.copyTo(handOff);
    expect(utf8.decode(await handOff.readAsBytes()), '附件说明：本文件来自集成测试。');
    await handOff.parent.delete(recursive: true);
    // 扫一遍 App 的全部文件：找不到明文（测试自己放的视频样例不算）
    final samples = Directory('${temp.path}/samples');
    if (samples.existsSync()) samples.deleteSync(recursive: true);
    final dataRoot = (await getApplicationSupportDirectory()).parent;
    final markers = {
      '网页的图': webImageBytes.sublist(40, 72),
      '手机的图': photoBytes.sublist(40, 72),
      '断网的图': offlinePhotoBytes.sublist(40, 72),
      '视频': video.sublist(video.length ~/ 2, video.length ~/ 2 + 32),
      '说明': utf8.encode('本文件来自集成测试'),
      '大文件': big.sublist(10 * 1024 * 1024, 10 * 1024 * 1024 + 32),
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
    log('scanned $scanned files under ${dataRoot.path}: no plaintext of the attachments');

    await tap(tester, find.byKey(const Key('note-done')));
    await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);
    await removeInstance(tester);
    web.close();
  });
}
