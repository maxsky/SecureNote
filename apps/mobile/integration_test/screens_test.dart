// 阶段 5 的界面截图（docs/17-testing.md）：对本机起的全新实例，「Web」一侧先建一些像样的数据，App 登录后走一遍各页，
// 每到一页打印一行 `SNSHOT <名字>`，停两秒；tool/screens.py 看到这一行就用 adb 截屏（带系统栏，和真机看到的一样）。
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --out build/screens/api37 -- \
//     flutter test integration_test/screens_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// 首页的通知是直接写进本地库的（真实的冲突要两台设备配合，这里只为看样子）。结束时移除实例。
// 阶段 6 加了笔记页：阅读视图、编辑（键盘和工具栏）、标题级别和颜色的面板、Markdown 的源码和预览。
// 系统 WebView 低于 126 的模拟器（Android 14 的是 113）上笔记页是纯文本，那几张跳过。
// 阶段 7 加了附件：实例带本地 R2 时（test-instance.ts --attachments），第一篇里有「Web」传的图片和文件；编辑时
// 图片按钮的来源面板；断网插入一张图，顶上显示等着上传（要给 tool/screens.py 加 --port 8791）；上传被拒绝的通知；
// 设置里的附件一节。实例没启用附件时这几张跳过。
// 第一篇末尾还有一段「Web」传的录像（带缩略图），阅读视图滚到底截一张：视频是电脑上用 ffmpeg 生成、经 tool/screens.py
// 推进 App 的（support/host_samples.dart），所以要经 tool/screens.py 跑、电脑上要装 ffmpeg。
import 'dart:convert';
import 'dart:io';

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

import 'support/host_samples.dart';
import 'support/sample_media.dart';
import 'support/settings_nav.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');

/// 和 tool/test-instance.ts 的 TEST_PASSWORD 一致
const password = 'correct horse battery staple 中文口令';

Future<void> pumpUntil(WidgetTester tester, bool Function() done) async {
  final deadline = DateTime.now().add(const Duration(seconds: 90));
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 200));
    if (done()) return;
  }
  fail('timed out');
}

Future<void> shot(WidgetTester tester, String name) async {
  await tester.pumpAndSettle();
  // ignore: avoid_print
  print('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

Future<void> back(WidgetTester tester) => tap(tester, find.byType(CupertinoNavigationBarBackButton).last);

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('走一遍各页并截图', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    // 「Web」：建几个文件夹和一些笔记
    final web = ApiClient(baseUrl: baseUrl);
    final params = await web.call((api) => api.auth.getAuthParams());
    final crypto = await sc.SnCrypto.init();
    final auth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
    web.token = (await web.call(
      (api) => api.auth.login(
        body: LoginRequest(loginAuth: auth, deviceName: 'screens (web)', client: ClientKind.app),
      ),
    )).token;
    var n = 0;
    Future<void> push(String type, String id, Map<String, Object?> fields) async {
      final result = await web.pushMutations(SyncScope.normal, [
        {'mutation_id': 'screens-${DateTime.now().microsecondsSinceEpoch}-${n++}', 'type': type, 'id': id, ...fields},
      ]);
      expect(result.results.single.status, MutationStatus.ok);
    }

    // 实例启用了附件：「Web」传一张图、一个 PDF、一段录像，放进第一篇
    final meta = await web.call((api) => api.instance.getMeta());
    final attachments = meta.capabilities.contains(Capability.attachments);
    Future<String> webUpload(
      List<int> bytes, {
      required String kind,
      required String mime,
      required String name,
      MediaInfo? info,
      File? thumb,
    }) async {
      final id = uuidv7();
      final thumbSize = thumb?.lengthSync() ?? 0;
      await web.call(
        (api) => api.attachments.initAttachmentUpload(
          body: AttachmentInit(
            id: id,
            scope: SyncScope.normal,
            kind: AttachmentKind.fromJson(kind),
            size: bytes.length,
            name: name,
            mime: mime,
            thumbSize: thumbSize,
            width: info?.width,
            height: info?.height,
            durationMs: info?.durationMs,
          ),
        ),
      );
      final file = File('${(await getTemporaryDirectory()).path}/$id')..writeAsBytesSync(bytes);
      await web.putFile('/api/v1/attachments/$id/body', file, length: bytes.length);
      if (thumb != null) {
        await web.putFile('/api/v1/attachments/$id/thumb', thumb, length: thumbSize, contentType: 'image/jpeg');
      }
      await web.call((api) => api.attachments.completeAttachmentUpload(id: id));
      return id;
    }

    final pdf = utf8.encode('%PDF-1.4\n% 会议纪要\n');
    final image = attachments
        ? await webUpload(await samplePng(960, 540), kind: 'image', mime: 'image/png', name: '架构图.png')
        : null;
    final document = attachments ? await webUpload(pdf, kind: 'file', mime: 'application/pdf', name: '会议纪要.pdf') : null;
    String? recording;
    if (attachments) {
      // 缩略图用 App 的平台通道取（和 Web 一样是第一帧）
      final clip = await hostSample('meeting.mp4');
      final poster = File('${clip.path}.thumb');
      final info = await DeviceAttachmentPlatform().inspect(clip.path, '周会录像.mp4', thumb: true);
      if (info.thumbnail case final bytes?) await poster.writeAsBytes(bytes);
      recording = await webUpload(
        await clip.readAsBytes(),
        kind: 'video',
        mime: 'video/mp4',
        name: '周会录像.mp4',
        info: info,
        thumb: info.thumbnail != null ? poster : null,
      );
    }

    final work = uuidv7();
    final project = uuidv7();
    final life = uuidv7();
    final reading = uuidv7();
    await push('folder.put', work, {'name': '工作', 'sort_key': 'a1'});
    await push('folder.put', project, {'name': '项目 A', 'parent_id': work, 'sort_key': 'a1'});
    await push('folder.put', life, {'name': '生活', 'sort_key': 'a2'});
    await push('folder.put', reading, {'name': '读书笔记', 'sort_key': 'a3'});
    final notes = [
      (work, '周会记录 12-01', '讨论了 M10 的进度：本地库和同步已经完成，下周开始做原生界面。', 'rich', false),
      (work, '发布检查清单', '1. 跑完全部测试\n2. 看一眼 CI\n3. 推 `release` 分支\n4. 确认部署成功', 'markdown', true),
      (project, '需求整理', '用户希望断网时也能看、能写，联网后和 Web 端一致。', 'rich', false),
      (life, '购物清单', '牛奶、面包、鸡蛋、咖啡豆、洗衣液', 'rich', false),
      (life, '周末去爬山', '早上七点出发，带水和午饭，下午四点前下山。', 'rich', false),
      (reading, '《置身事内》读书笔记', '地方政府的财政和土地，是理解中国经济的一条线索。', 'markdown', false),
      (null, '随手记', '想到一个点子：笔记列表的左滑可以直接置顶。', 'rich', false),
    ];
    // 第一篇（富文本）多放几种格式，阅读视图看得出效果
    Map<String, Object?> t(String text, [List<String> marks = const []]) => {
      'type': 'text',
      'text': text,
      if (marks.isNotEmpty)
        'marks': [
          for (final mark in marks) {'type': mark},
        ],
    };
    Map<String, Object?> para(List<Object?> content) => {'type': 'paragraph', 'content': content};
    final richDoc = jsonEncode({
      'type': 'doc',
      'content': [
        {
          'type': 'heading',
          'attrs': {'level': 2},
          'content': [t('M10 进度')],
        },
        para([
          t('本地库和同步'),
          t('已经完成', ['bold']),
          t('，下周开始做'),
          t('原生界面', ['highlight']),
          t('。'),
        ]),
        {
          'type': 'bulletList',
          'content': [
            for (final item in ['首页和文件夹', '笔记列表的左滑', '回收站和搜索'])
              {
                'type': 'listItem',
                'content': [
                  para([t(item)]),
                ],
              },
          ],
        },
        if (image != null)
          {
            'type': 'image',
            'attrs': {'attachmentId': image, 'alt': '架构图'},
          },
        if (document != null)
          {
            'type': 'file',
            'attrs': {'attachmentId': document, 'name': '会议纪要.pdf', 'size': pdf.length},
          },
        {
          'type': 'blockquote',
          'content': [
            para([
              t('断网时也能看、能写，联网后和 Web 端一致。', ['italic']),
            ]),
          ],
        },
        para([
          t('同步间隔 '),
          {
            'type': 'inlineMath',
            'attrs': {'latex': r't = 60\,\mathrm{s}'},
          },
          t('，命令 '),
          t('yarn e2e', ['code']),
          t('。'),
        ]),
        {
          'type': 'codeBlock',
          'attrs': {'language': 'dart'},
          'content': [t("final note = await library.createNote(title: '周会');")],
        },
        if (recording != null) para([t('周会录像：')]),
        if (recording != null)
          {
            'type': 'video',
            'attrs': {'attachmentId': recording, 'title': '周会录像'},
          },
      ],
    });
    String? first;
    final idOf = <String, String>{};
    for (final (folder, title, body, format, pinned) in notes) {
      final id = uuidv7();
      idOf[title] = id;
      final isFirst = first == null;
      first ??= id;
      await push('note.create', id, {
        'title': title,
        'folder_id': folder,
        'format': format,
        if (format == 'rich')
          'doc': isFirst
              ? richDoc
              : '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"$body"}]}]}',
        'markdown': body,
        // 摘要是一行纯文本（Markdown 的换行和记号去掉）
        'excerpt': body.replaceAll('\n', ' ').replaceAll('`', ''),
        'schema_version': format == 'rich' ? 1 : 0,
        if (isFirst && image != null) 'attachment_ids': [image, document, recording],
      });
      if (pinned) await push('note.put_meta', id, {'pinned': true});
      await Future<void>.delayed(const Duration(milliseconds: 20));
    }
    final trashed = uuidv7();
    await push('note.create', trashed, {
      'title': '旧的草稿',
      'format': 'markdown',
      'markdown': '不要了',
      'excerpt': '不要了',
      'schema_version': 0,
    });
    await push('note.delete', trashed, {});
    // 「Web」分享过一篇（带密码、限 10 次），设置 · 分享里不止一条
    if (meta.capabilities.contains(Capability.shares)) {
      await web.call(
        (api) => api.shares.createShare(
          id: idOf['发布检查清单']!,
          body: const CreateShareRequest(expiresInHours: 30 * 24, password: 'release', maxViews: 10),
        ),
      );
    }

    // App：连接、登录，等首页列出来
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await pumpUntil(tester, () => find.byKey(const Key('login-password')).evaluate().isNotEmpty);
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tester.tap(find.byKey(const Key('login-submit')));
    await pumpUntil(
      tester,
      () => find.byKey(const Key('library-recent')).evaluate().isNotEmpty && find.text('工作').evaluate().isNotEmpty,
    );
    await Future<void>.delayed(const Duration(seconds: 1));
    await shot(tester, '01-home');
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    // 编辑页的 WebView 建好（或者确定用不了）
    await pumpUntil(tester, () => container.read(editorEngineProvider) is! EditorWarming);
    final engine = container.read(editorEngineProvider);
    final runtime = engine is EditorReady ? engine.runtime as WebEditorRuntime : null;
    Future<void> waitFor(String selector) async {
      if (runtime == null) return;
      final deadline = DateTime.now().add(const Duration(seconds: 20));
      while (DateTime.now().isBefore(deadline)) {
        await tester.pump(const Duration(milliseconds: 200));
        final found = await runtime.controller.runJavaScriptReturningResult(
          'document.querySelector(${jsonEncode(selector)}) !== null',
        );
        if (found == true) return;
      }
      // ignore: avoid_print
      print('SNSHOT timeout-${selector.replaceAll(RegExp('[^a-z]+'), '-')}');
      await Future<void>.delayed(const Duration(seconds: 2));
      fail('timed out waiting for $selector');
    }

    await tap(tester, find.text('工作'));
    await shot(tester, '02-folder');
    await tap(tester, find.text('周会记录 12-01'));
    await waitFor('.sn-host.is-viewer .katex');
    await Future<void>.delayed(const Duration(seconds: 1));
    await shot(tester, '03-note');
    if (runtime != null && recording != null) {
      // 滚到底：「Web」传的录像，封面是它的缩略图
      Future<void> scrollViewer(String to) =>
          runtime.controller.runJavaScript("document.querySelector('.sn-host.is-viewer').scrollTop = $to");
      await scrollViewer('1e6');
      await waitFor('.sn-host.is-viewer video[poster]');
      final until = DateTime.now().add(const Duration(seconds: 2));
      while (DateTime.now().isBefore(until)) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      await shot(tester, '03g-note-video');
      await scrollViewer('0');
      await tester.pump(const Duration(milliseconds: 300));
    }
    if (find.byKey(const Key('note-share')).evaluate().isNotEmpty) {
      // 分享（阶段 7½）：面板，建好之后的链接
      await tap(tester, find.byKey(const Key('note-share')));
      await pumpUntil(tester, () => find.byKey(const Key('share-create')).evaluate().isNotEmpty);
      await shot(tester, '03h-share-sheet');
      await tester.ensureVisible(find.byKey(const Key('share-create')));
      await tap(tester, find.byKey(const Key('share-create')));
      await pumpUntil(tester, () => find.text('刚创建').evaluate().isNotEmpty);
      await shot(tester, '03i-share-created');
      await tap(tester, find.byKey(const Key('share-close')));
    }
    if (runtime != null) {
      // 编辑：点正文弹出键盘，工具栏贴在键盘上方
      await tap(tester, find.byKey(const Key('note-edit')));
      await waitFor('.ProseMirror[contenteditable="true"]');
      await tester.tapAt(tester.getTopLeft(find.byKey(const Key('note-webview'))) + const Offset(200, 90));
      await pumpUntil(tester, () => tester.view.viewInsets.bottom > 0);
      await Future<void>.delayed(const Duration(seconds: 1));
      await shot(tester, '03a-note-edit');
      await tap(tester, find.byKey(const Key('tool-heading')));
      await shot(tester, '03b-heading');
      await tap(tester, find.text('取消'));
      await tester.ensureVisible(find.byKey(const Key('tool-text-color'), skipOffstage: false));
      await tester.pumpAndSettle();
      await tap(tester, find.byKey(const Key('tool-text-color')));
      await shot(tester, '03c-text-color');
      await tap(tester, find.text('取消'));
      await tap(tester, find.byKey(const Key('note-more')));
      await shot(tester, '03d-note-menu');
      await tap(tester, find.text('取消'));
      if (attachments) {
        // 图片按钮：先选来源
        final toolbar = find.descendant(of: find.byKey(const Key('editor-toolbar')), matching: find.byType(Scrollable));
        await tester.scrollUntilVisible(find.byKey(const Key('tool-image')), 120, scrollable: toolbar);
        await tester.pumpAndSettle();
        await tap(tester, find.byKey(const Key('tool-image')));
        await shot(tester, '03e-image-sheet');
        await tap(tester, find.text('取消'));
        // 断网时插入一张图：马上显示，顶上说等着上传（和选好文件之后走的是同一条路）
        // ignore: avoid_print
        print('SNNET offline');
        await Future<void>.delayed(const Duration(seconds: 2));
        final picked = File('${(await getTemporaryDirectory()).path}/whiteboard.png')
          ..writeAsBytesSync(await samplePng(800, 600));
        await runtime.request('beginUpload', {'token': 'shot', 'name': '白板.png'});
        final inserted = await container
            .read(uploadControllerProvider.notifier)
            .add(PickedFile(picked.path, '白板.png'), noteId: first);
        await runtime.request('finishUpload', {'token': 'shot', 'attachment': inserted.toJson()});
        final insertedAt = DateTime.now();
        await container.read(syncControllerProvider.notifier).syncNow();
        // 等插入的图片（本机的副本）显示出来
        final shown = DateTime.now().add(const Duration(seconds: 20));
        while (DateTime.now().isBefore(shown)) {
          await tester.pump(const Duration(milliseconds: 200));
          final width = await runtime.controller.runJavaScriptReturningResult(
            "[...document.querySelectorAll('.ProseMirror img')].filter(i => i.naturalWidth === 800).length",
          );
          if ('$width' == '1') break;
        }
        // ignore: avoid_print
        print(
          'inserted image shown: ${DateTime.now().isBefore(shown)} '
          'after ${DateTime.now().difference(insertedAt).inMilliseconds} ms',
        );
        await Future<void>.delayed(const Duration(seconds: 1));
        await shot(tester, '03f-upload-waiting');
        // ignore: avoid_print
        print('SNNET online');
        await Future<void>.delayed(const Duration(seconds: 2));
        await container.read(syncControllerProvider.notifier).syncNow();
        final db = (await container.read(currentStoreProvider.future))!;
        final deadline = DateTime.now().add(const Duration(seconds: 60));
        while ((await db.select(db.uploads).get()).isNotEmpty && DateTime.now().isBefore(deadline)) {
          await tester.pump(const Duration(milliseconds: 300));
        }
      }
      await tap(tester, find.byKey(const Key('note-done')));
    }
    await back(tester);
    if (runtime != null) {
      // Markdown 笔记：源码和预览
      await tap(tester, find.text('发布检查清单'));
      await waitFor('.sn-host.is-viewer');
      await tap(tester, find.byKey(const Key('note-edit')));
      await waitFor('.cm-content');
      await Future<void>.delayed(const Duration(seconds: 1));
      await shot(tester, '06a-markdown-source');
      await tap(tester, find.byKey(const Key('view-preview')));
      await waitFor('.sn-md-preview ol, .sn-md-preview p');
      await Future<void>.delayed(const Duration(seconds: 1));
      await shot(tester, '06b-markdown-preview');
      await tap(tester, find.byKey(const Key('view-source')));
      await back(tester);
    }
    await tester.drag(find.text('周会记录 12-01'), const Offset(-300, 0));
    await shot(tester, '04-swipe');
    await tester.tapAt(const Offset(40, 140));
    await tester.pumpAndSettle();
    await tester.longPress(find.text('需求整理').evaluate().isEmpty ? find.text('发布检查清单') : find.text('需求整理'));
    await shot(tester, '05-note-actions');
    await tap(tester, find.text('移动到…'));
    await shot(tester, '06-move-note');
    await tap(tester, find.text('取消'));
    await back(tester);

    await tap(tester, find.byKey(const Key('library-more')));
    await shot(tester, '07-home-menu');
    await tap(tester, find.byKey(const Key('library-new-folder')));
    await shot(tester, '08-new-folder');
    await tap(tester, find.text('取消'));
    await tap(tester, find.byKey(const Key('library-more')));
    await tap(tester, find.byKey(const Key('library-trash')));
    await shot(tester, '09-trash');
    await back(tester);

    // 首页顶上的通知（直接写进本地库）
    final db = (await container.read(currentStoreProvider.future))!;
    await db.addNotice(NoticeKind.conflictCopy, entityId: first, title: '周会记录 12-01', now: 1);
    await db.addNotice(NoticeKind.rejected, entityId: first, title: '需求整理', code: 'too_large', now: 2);
    if (attachments) {
      await db.addNotice(
        NoticeKind.uploadFailed,
        entity: 'attachment',
        entityId: uuidv7(),
        title: '旅行.mp4',
        code: 'storage_full',
        now: 3,
      );
    }
    await shot(tester, '10-notices');
    for (final notice in await db.watchNotices().first) {
      await db.markNoticeSeen(notice.id);
    }

    await tap(tester, find.byKey(const Key('library-search')));
    await tester.enterText(find.byKey(const Key('search-field')), '断网');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await shot(tester, '11-search');
    await openSettingsTop(tester);
    await shot(tester, '12-settings');
    await openSettings(tester, 'preferences');
    await shot(tester, '12c-settings-preferences');
    await tap(tester, find.byKey(const Key('settings-folder-sort')));
    await shot(tester, '13-folder-sort');
    await tap(tester, find.byKey(const Key('sort-manual')));
    // 时间显示（2026-12-14 定的）：选 UTC，看「上次同步」带「UTC」；拍完改回本地时间
    await tester.scrollUntilVisible(find.byKey(const Key('settings-time-display')), 300);
    await Scrollable.ensureVisible(tester.element(find.byKey(const Key('settings-time-display'))), alignment: 0.3);
    await tester.pumpAndSettle();
    await tap(tester, find.byKey(const Key('settings-time-display')));
    await shot(tester, '13a-time-display');
    await tap(tester, find.byKey(const Key('time-display-utc')));
    // 面板关掉、这一行的值从「本地时间」变成「UTC」（服务器回了偏好）才算改好
    await pumpUntil(tester, () => find.text('本地时间').evaluate().isEmpty && find.text('UTC').evaluate().isNotEmpty);
    // 上次同步在「同步和缓存」里
    await openSettings(tester, 'sync');
    await shot(tester, '13b-settings-utc');
    await openSettings(tester, 'preferences');
    await tester.scrollUntilVisible(find.byKey(const Key('settings-time-display')), 300);
    await tap(tester, find.byKey(const Key('settings-time-display')));
    await tap(tester, find.byKey(const Key('time-display-local')));
    await pumpUntil(tester, () => find.text('UTC').evaluate().isEmpty && find.text('本地时间').evaluate().isNotEmpty);
    // 设置 · 同步和缓存：附件一节
    await openSettings(tester, 'sync');
    await tester.scrollUntilVisible(find.byKey(const Key('settings-prefetch-images')), 300);
    await shot(tester, '12a-settings-attachments');
    // 设置 · 分享：「Web」分享的一条和上面在笔记页建的一条
    await openSettings(tester, 'shares');
    await pumpUntil(tester, () => find.byKey(const Key('shares-check-all')).evaluate().isNotEmpty);
    await shot(tester, '12b-settings-shares');
    await back(tester);

    // 移除实例，回到连接页（下一次从头开始）
    await openSettingsTop(tester);
    await tap(tester, find.byKey(const Key('settings-instances')));
    final row = find.byWidgetPredicate(
      (widget) => widget.key is ValueKey<String> && (widget.key! as ValueKey<String>).value.startsWith('instance-'),
    );
    await tester.drag(row.first, const Offset(-300, 0));
    await tester.pumpAndSettle();
    await tap(tester, find.text('移除').last);
    await tap(tester, find.byKey(const Key('instances-remove-confirm')));
    await pumpUntil(tester, () => find.byKey(const Key('connect-address')).evaluate().isNotEmpty);
    web.close();
  });
}
