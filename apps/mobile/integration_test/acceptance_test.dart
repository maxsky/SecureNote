// M10 的验收（断网时可读可写，联网后与 Web 端的数据一致），由 tool/acceptance.py 跑：
//   uv run --no-project python3.13 tool/acceptance.py
// 它起一个全新的本地实例、转发端口，经 tool/screens.py 跑这条测试（SNNET 断网、联网，SNWEB 让电脑上的「Web」写），
// 最后在电脑上再核对一遍服务端。
//
// 走一遍：
// - 「Web」（手机上的接口客户端，联网时）建两个文件夹「工作」「生活」和四篇笔记：行程安排（生活）、周报草稿（工作）、
//   旧的待办、读书摘录；App 登录、同步下来；
// - 断网：
//   - 读：打开「读书摘录」，阅读视图里是它的正文；
//   - 写：新建文件夹「离线新建的文件夹」；新建一篇富文本「断网时新建的」，写正文；改「行程安排」的正文；
//     把「周报草稿」移到「生活」；删掉「旧的待办」；
//   - 「Web」在电脑上（tool/web-actor.ts）同时改「行程安排」的正文、在「工作」里新建一篇、给「生活」改名；
// - 联网、同步：「行程安排」是 Web 的版本，App 的改动另存成了冲突副本，首页有提示；Web 新建的、改的名字到了 App；
//   App 的改动都到了服务端；
// - 本地库和服务端逐字段一致（package:sn_store/testing.dart）。
// 结束时移除实例。
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/core/editor/editor_runtime.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_store/sn_store.dart';
import 'package:sn_store/testing.dart';

import 'editor_test.dart' show password, pumpUntil, removeInstance, tap;

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const package = 'cc.maxsky.securenote';

// 和 tool/web-actor.ts 里的一致
const webText = 'Web 改的：周六改去西山';
const webNote = 'Web 断网期间写的';
const webRenamed = '生活（Web 改名）';

const appTripText = '手机改的：周六去香山';
const appNewTitle = '断网时新建的';
const appNewText = '这篇是断网时在手机上写的';
const appFolder = '离线新建的文件夹';
const readingText = '专注是一种能力，需要刻意练习。';

void log(String line) {
  // ignore: avoid_print
  print(line);
}

/// 截一张图：先停下动画，打印标记，等 tool/screens.py 截完
Future<void> shot(WidgetTester tester, String name) async {
  await tester.pumpAndSettle();
  log('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

/// 让电脑上的「Web」做一件事（tool/web-actor.ts），等它把结果写进 cache/web/<命令>.json
Future<Map<String, Object?>> webStep(WidgetTester tester, String command) async {
  final file = File('${(await getTemporaryDirectory()).path}/web/$command.json');
  if (file.existsSync()) file.deleteSync();
  log('SNWEB $package $command');
  await pumpUntil(tester, () async => file.existsSync(), what: 'web step $command (run through tool/acceptance.py)');
  final result = (jsonDecode(file.readAsStringSync()) as Map).cast<String, Object?>();
  if (result['error'] case final error?) fail('web-actor $command: $error');
  return result;
}

Map<String, Object?> rich(List<Map<String, Object?>> content) => {'type': 'doc', 'content': content};

Map<String, Object?> paragraph(String text) => {
  'type': 'paragraph',
  'content': [
    {'type': 'text', 'text': text},
  ],
};

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('断网时可读可写，联网后和 Web 一致', timeout: const Timeout(Duration(minutes: 10)), (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=... (tool/acceptance.py does)');

    // ---- 「Web」：两个文件夹、四篇笔记
    final web = ApiClient(baseUrl: baseUrl);
    final params = await web.call((api) => api.auth.getAuthParams());
    final crypto = await sc.SnCrypto.init();
    final auth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
    web.token = (await web.call(
      (api) => api.auth.login(
        body: LoginRequest(loginAuth: auth, deviceName: 'acceptance_test (web)', client: ClientKind.app),
      ),
    )).token;
    var n = 0;
    Future<void> push(String type, String id, Map<String, Object?> fields) async {
      final result = await web.pushMutations(SyncScope.normal, [
        {
          'mutation_id': 'acceptance-${DateTime.now().millisecondsSinceEpoch}-${n++}',
          'type': type,
          'id': id,
          ...fields,
        },
      ]);
      expect(result.results.single.status, MutationStatus.ok, reason: '$type $id');
    }

    final work = uuidv7();
    final life = uuidv7();
    final trip = uuidv7();
    final weekly = uuidv7();
    final oldTodo = uuidv7();
    final reading = uuidv7();
    await push('folder.put', work, {'name': '工作', 'sort_key': 'a0'});
    await push('folder.put', life, {'name': '生活', 'sort_key': 'a1'});
    Future<void> createRich(String id, String title, String text, {String? folder}) => push('note.create', id, {
      'title': title,
      'folder_id': folder,
      'format': 'rich',
      'doc': jsonEncode(rich([paragraph(text)])),
      'markdown': text,
      'excerpt': text,
      'schema_version': 3,
    });
    Future<void> createMarkdown(String id, String title, String text, {String? folder}) => push('note.create', id, {
      'title': title,
      'folder_id': folder,
      'format': 'markdown',
      'markdown': text,
      'excerpt': text,
      'schema_version': 0,
    });
    await createRich(trip, '行程安排', '周六去爬山', folder: life);
    await createMarkdown(weekly, '周报草稿', '- 本周完成了验收脚本', folder: work);
    await createMarkdown(oldTodo, '旧的待办', '- 已经不需要了');
    await createRich(reading, '读书摘录', readingText);

    // ---- App：连接、登录、同步下来
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await pumpUntil(tester, () async => find.byKey(const Key('login-password')).evaluate().isNotEmpty, what: 'login');
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tester.tap(find.byKey(const Key('login-submit')));
    // 「最新」列着所有文件夹里的笔记
    await pumpUntil(tester, () async => find.byKey(const Key('library-recent')).evaluate().isNotEmpty, what: 'home');
    // 首页是滑进来的，等转场走完再点
    await tester.pump(const Duration(milliseconds: 1500));
    await tap(tester, find.byKey(const Key('library-recent')));
    await pumpUntil(tester, () async => find.byKey(Key('note-$reading')).evaluate().isNotEmpty, what: 'list');
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    final db = (await container.read(currentStoreProvider.future))!;
    // 正文都取下来了（断网时要读得到）
    await pumpUntil(tester, () async => (await db.contentById(reading)) != null, what: 'contents downloaded');
    await pumpUntil(tester, () async => container.read(editorEngineProvider) is EditorReady, what: 'webview warm');
    final runtime = (container.read(editorEngineProvider) as EditorReady).runtime as WebEditorRuntime;
    Future<Object?> js(String script) => runtime.controller.runJavaScriptReturningResult(script);
    Future<bool> exists(String selector) async =>
        await js('document.querySelector(${jsonEncode(selector)}) !== null') == true;

    /// 在编辑器里打字：点正文弹出键盘，富文本用 execCommand 插入（中文也行）
    Future<void> typeInEditor(String text) async {
      await pumpUntil(tester, () => exists('.sn-host.is-rich .ProseMirror[contenteditable="true"]'), what: 'editor');
      await tester.tapAt(tester.getTopLeft(find.byKey(const Key('note-webview'))) + const Offset(200, 40));
      await pumpUntil(
        tester,
        () async => tester.view.viewInsets.bottom > 0,
        what: 'keyboard',
        timeout: const Duration(seconds: 15),
      );
      await js("document.querySelector('.sn-host .ProseMirror').focus()");
      await js('document.execCommand(${jsonEncode('insertText')}, false, ${jsonEncode(text)})');
    }

    /// 「最新」里的一行笔记：列表按需建，先滚到它，停在屏幕中间
    Future<Finder> row(String id) async {
      final finder = find.byKey(Key('note-$id'));
      final list = find.descendant(of: find.byType(LibraryPage).last, matching: find.byType(Scrollable)).first;
      await tester.scrollUntilVisible(finder, 300, scrollable: list);
      await Scrollable.ensureVisible(tester.element(finder), alignment: 0.5);
      await tester.pumpAndSettle();
      return finder;
    }

    Future<NoteRow?> note(String id) => (db.select(db.notes)..where((t) => t.id.equals(id))).getSingleOrNull();

    // ---- 断网
    log('SNNET offline');
    await Future<void>.delayed(const Duration(seconds: 2));

    // 读：阅读视图里是正文
    await tap(tester, await row(reading));
    await pumpUntil(tester, () => exists('.sn-host.is-viewer'), what: 'viewer');
    await pumpUntil(
      tester,
      () async => await js("document.querySelector('.sn-host').innerText.includes(${jsonEncode(readingText)})") == true,
      what: 'reading offline',
    );
    await shot(tester, 'acceptance-1-read-offline');
    await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);

    // 新建文件夹（在首页，「最新」的菜单里没有），再回到「最新」
    await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);
    await tap(tester, find.byKey(const Key('library-more')));
    await tap(tester, find.byKey(const Key('library-new-folder')));
    await tester.enterText(find.byKey(const Key('name-dialog-field')), appFolder);
    await tap(tester, find.byKey(const Key('name-dialog-confirm')));
    await pumpUntil(
      tester,
      () async => (await db.select(db.folders).get()).any((f) => f.name == appFolder),
      what: 'folder created',
    );
    await tap(tester, find.byKey(const Key('library-recent')));

    // 新建一篇富文本，写标题和正文
    await tap(tester, find.byKey(const Key('library-more')));
    await tap(tester, find.byKey(const Key('library-new-rich')));
    await pumpUntil(tester, () async => find.byKey(const Key('note-title')).evaluate().isNotEmpty, what: 'new note');
    await tester.enterText(find.byKey(const Key('note-title')), appNewTitle);
    await typeInEditor(appNewText);
    await pumpUntil(tester, () async {
      final notes = await (db.select(db.notes)..where((t) => t.title.equals(appNewTitle))).get();
      return notes.length == 1 && ((await db.contentById(notes.single.id))?.markdown.contains(appNewText) ?? false);
    }, what: 'new note saved');
    await tap(tester, find.byKey(const Key('note-done')));
    await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);

    // 改「行程安排」的正文（Web 一会儿也改它）
    await tap(tester, await row(trip));
    await tap(tester, find.byKey(const Key('note-edit')));
    await typeInEditor(appTripText);
    await pumpUntil(
      tester,
      () async => (await db.contentById(trip))!.markdown.contains(appTripText),
      what: 'trip saved',
    );
    await tap(tester, find.byKey(const Key('note-done')));
    await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);

    // 左滑：把「周报草稿」移到「生活」，删掉「旧的待办」
    await tester.drag(await row(weekly), const Offset(-300, 0));
    await tester.pumpAndSettle();
    await tap(tester, find.text('移动').last);
    await tap(tester, find.byKey(Key('folder-picker-$life')));
    await pumpUntil(tester, () async => (await note(weekly))!.folderId == life, what: 'moved');
    await tester.drag(await row(oldTodo), const Offset(-300, 0));
    await tester.pumpAndSettle();
    await tap(tester, find.text('删除').last);
    await pumpUntil(tester, () async => (await note(oldTodo))!.deletedAt != null, what: 'deleted');
    await shot(tester, 'acceptance-2-offline-edits');

    // 这些都还在待推送队列里：服务端没收到
    expect((await db.select(db.pendingMutations).get()), isNotEmpty);

    // 「Web」在电脑上同时改
    final webResult = await webStep(tester, 'offline-edits');
    expect(webResult['trip'], trip);

    // ---- 联网、同步
    log('SNNET online');
    await Future<void>.delayed(const Duration(seconds: 2));
    final sync = container.read(syncControllerProvider.notifier);
    Future<void> syncUntilIdle() async {
      unawaited(sync.syncNow());
      await pumpUntil(
        tester,
        () async =>
            !container.read(syncControllerProvider).syncing && (await db.select(db.pendingMutations).get()).isEmpty,
        what: 'synced',
      );
    }

    await syncUntilIdle();
    // 冲突副本、Web 新建的、改的名字都到了 App
    await pumpUntil(tester, () async {
      final notes = await db.select(db.notes).get();
      final folders = await db.select(db.folders).get();
      return notes.any((n) => n.title.startsWith('行程安排') && n.id != trip) &&
          notes.any((n) => n.title == webNote) &&
          folders.any((f) => f.id == life && f.name == webRenamed);
    }, what: 'web changes and conflict copy in the app');
    // 通知在首页
    await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);
    await pumpUntil(tester, () async => find.textContaining('另存为了冲突副本').evaluate().isNotEmpty, what: 'conflict notice');
    await shot(tester, 'acceptance-3-synced');

    // ---- 服务端：App 的改动都在，冲突按规矩处理
    final server = await serverSnapshot(web);
    String markdownOf(String id) => (jsonDecode(server.contents[id]!) as Map)['markdown'] as String;
    final serverFolders = server.folders.values.where((f) => f['deleted_at'] == null).map((f) => f['name']).toSet();
    expect(serverFolders, containsAll(['工作', webRenamed, appFolder]));
    expect(markdownOf(trip), contains(webText));
    expect(markdownOf(trip), isNot(contains(appTripText)));
    final copy = server.notes.values.singleWhere((n) => (n['title']! as String).startsWith('行程安排') && n['id'] != trip);
    expect(markdownOf(copy['id']! as String), contains(appTripText));
    expect(server.notes[weekly]!['folder_id'], life);
    expect(server.notes[oldTodo]!['deleted_at'], isNotNull);
    final created = server.notes.values.singleWhere((n) => n['title'] == appNewTitle);
    expect(markdownOf(created['id']! as String), contains(appNewText));
    expect(server.notes.values.where((n) => n['title'] == webNote && n['folder_id'] == work), hasLength(1));

    // ---- 本地库和服务端逐字段一致（再同步一次，拉回自己推上去的）
    var local = await localSnapshot(db);
    var latest = await serverSnapshot(web);
    bool same() =>
        equals(latest.folders).matches(local.folders, {}) &&
        equals(latest.notes).matches(local.notes, {}) &&
        equals(latest.contents).matches(local.contents, {});
    for (var i = 0; i < 3 && !same(); i++) {
      await syncUntilIdle();
      local = await localSnapshot(db);
      latest = await serverSnapshot(web);
    }
    expect(local.folders, latest.folders);
    expect(local.notes, latest.notes);
    expect(local.contents, latest.contents);
    log('SNTEST acceptance: ${latest.folders.length} folders, ${latest.notes.length} notes, local == server');

    await removeInstance(tester);
    web.close();
  });
}
