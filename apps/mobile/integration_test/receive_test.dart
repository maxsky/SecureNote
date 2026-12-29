// 接收别的 App 分享来的内容（M12 阶段 6，docs/15-mobile-client.md 第 5.10 节），在模拟器上对本机起的、带本地 R2 的实例跑。
// 分享由分享探针（tool/share_probe，要先构建、装好）发出：文件放在它自己的私有目录里，经它的 ContentProvider 给出、
// 带临时的读权限，和相册、文件管理器分享时一样。测试打印 `SNHOST <包名> <名字> share …`，tool/screens.py 在电脑上
// 把样例文件（samples.py 用 ffmpeg 现生成）放进探针、让它分享。
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791 --attachments
//   adb reverse tcp:8791 tcp:8791
//   apps/mobile/android/gradlew -p apps/mobile/tool/share_probe assembleDebug
//   adb install -r apps/mobile/tool/share_probe/app/build/outputs/apk/debug/app-debug.apk
//   uv run --no-project python3.13 tool/screens.py --port 8791 --ask-notifications [--out build/screens/receive] -- \
//     flutter test integration_test/receive_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
//
// 走一遍：
// 1. 分享一段文字和标题：打开「保存到 SecureNote」，标题、正文填好；保存后回到对方（SecureNote 退到后面），
//    本地库里有这篇，网址是链接，文字里的 Markdown 符号原样保留；
// 1b. 绕过分享入口：显式意图直接启动入口别名（不收）、content://0@<自己的 FileProvider>（拒收，只剩文字）；
// 2. 分享四张图和文件，外加一个 file:// 地址：地址被拒收，列表里是四个，图片有小图；去掉一个，选一个文件夹，保存：
//    笔记在那个文件夹里，引用三个附件（两张图、一个文件），都传上了实例；暂存目录里不留文件；
// 3. 分享一个大文件（SN_BIG_MIB，默认 200 MiB）：保存后回到对方，附件在后台接着传；上传的前台服务开着、通知栏里有进度，
//    进程没被系统冻住，传完服务就关了；
// 4. 分享之后点「取消」：回到对方，什么都没存；
// 5. 建好私密笔记本（解锁着）：可以选它，选了之后有截屏保护；存进去的笔记和附件在私密笔记本里；
// 6. 最后扫一遍 App 的全部文件，找不到分享来的文件的明文。
// 系统 WebView 低于 126 的模拟器（Android 10）上只走一遍：存成 Markdown 笔记（Dart 版拼正文）、附件传上去、笔记页的提示，
// 再试保活。
// 结束时移除实例，回到连接页。
import 'dart:convert';
import 'dart:io';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/core/platform/upload_keep_alive.dart';
import 'package:securenote/domain/attachments/attachments.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
import 'package:securenote/domain/library/library_actions.dart';
import 'package:securenote/domain/library/space.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/domain/vault/vault_session.dart';
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:drift/drift.dart' show StringExpressionOperators;
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_store/sn_store.dart';

import 'attachments_test.dart' show containsBytes;
import 'editor_test.dart' show password, pumpUntil, removeInstance, tap;

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const package = 'cc.maxsky.securenote';

/// 大文件有多大（MiB）：要传得够久，才看得出 App 在后台没被冻住（Android 17 上回到桌面一分钟多就会冻住）
const bigMiB = int.fromEnvironment('SN_BIG_MIB', defaultValue: 200);

/// 前台服务挡不挡得住冻结（要 5 分钟左右）。--dart-define=SN_KEEP_ALIVE_CHECK=false 跳过
const keepAliveCheck = bool.fromEnvironment('SN_KEEP_ALIVE_CHECK', defaultValue: true);

void log(String line) {
  // ignore: avoid_print
  print(line);
}

String hexOf(String text) => utf8.encode(text).map((byte) => byte.toRadixString(16).padLeft(2, '0')).join();

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('分享来的文字、图片和文件存成笔记；取消时什么都不存', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final temp = await getTemporaryDirectory();
    var queries = 0;

    Future<Map<String, Object?>> host(String query, [List<String> args = const []]) async {
      final name = 'h${++queries}';
      final file = File('${temp.path}/host/$name.json');
      log('SNHOST $package $name $query ${args.join(' ')}'.trimRight());
      final deadline = DateTime.now().add(const Duration(minutes: 3));
      while (!file.existsSync()) {
        if (DateTime.now().isAfter(deadline)) fail('host $query timed out (run the test through tool/screens.py)');
        await Future<void>.delayed(const Duration(milliseconds: 300));
      }
      final result = (jsonDecode(file.readAsStringSync()) as Map).cast<String, Object?>();
      file.deleteSync();
      if (result['error'] case final error?) fail('host $query: $error');
      return result;
    }

    Future<void> shot(String name) async {
      await tester.pumpAndSettle();
      log('SNSHOT $name');
      await Future<void>.delayed(const Duration(seconds: 2));
    }

    // App 在不在前台（保存、取消之后退到后面；不在前台时不能 pump，只能等）
    var lifecycle = AppLifecycleState.resumed;
    final lifecycleListener = AppLifecycleListener(onStateChange: (state) => lifecycle = state);
    Future<void> waitFor(bool Function() done, {required String what}) async {
      final deadline = DateTime.now().add(const Duration(seconds: 30));
      while (!done()) {
        if (DateTime.now().isAfter(deadline)) fail('timed out: $what');
        await Future<void>.delayed(const Duration(milliseconds: 200));
      }
    }

    Future<void> backToApp() async {
      log('SNFRONT $package');
      await waitFor(() => lifecycle == AppLifecycleState.resumed, what: 'back in the app');
      // 「保存到 SecureNote」是在后台退场的：回来之后动画才走完
      await pumpUntil(
        tester,
        () async => find.byKey(const Key('receive-save')).evaluate().isEmpty,
        timeout: const Duration(seconds: 10),
        what: 'receive page gone',
      );
      await tester.pumpAndSettle();
    }

    // 前台服务挡不挡得住冻结：在前台开着服务，回到桌面，过 2 分多钟（Android 17 上不开服务时回到桌面一分多钟就冻住，
    // docs/15-mobile-client.md 第 5.11 节）进程还没被冻住；关掉服务之后照常会被冻住（对照；Android 10 到 13 没有冻结，等满 3 分钟）。
    // Android 10、11 上服务是退到后台时才开的（12 起开始上传时就开）
    Future<void> holdThroughFreezer(ProviderContainer container) async {
      final keepAlive = container.read(uploadKeepAliveProvider);
      // 一轮上传马上就结束（开服务的同时就说不要了）：App 不能被系统结束，服务开起来就自己停（续传的集成测试里撞上过）
      for (var i = 0; i < 3; i++) {
        await keepAlive.hold(channel: '附件上传', title: '正在上传 1 个文件（0%）', percent: 0);
        await keepAlive.release();
      }
      await Future<void>.delayed(const Duration(seconds: 2));
      expect((await host('keep-alive'))['service'], isFalse, reason: '马上关掉的服务没留着');
      await keepAlive.hold(channel: '附件上传', title: '正在上传 1 个文件（50%）', percent: 50);
      log('SNKEY KEYCODE_HOME');
      await waitFor(() => lifecycle == AppLifecycleState.paused, what: 'home');
      final homeAt = DateTime.now();
      while (DateTime.now().difference(homeAt) < const Duration(seconds: 130)) {
        await Future<void>.delayed(const Duration(seconds: 10));
        final state = await host('keep-alive');
        log('held ${DateTime.now().difference(homeAt).inSeconds}s: $state');
        expect(state['foreground'], isTrue);
        expect(state['frozen'], isNot(true), reason: '开着前台服务，系统不冻住');
      }
      await keepAlive.release();
      final control = await host('wait-frozen', ['180']);
      log('released: $control');
      await waitFor(() => lifecycle == AppLifecycleState.resumed, what: 'back in the app');
      await tester.pumpAndSettle();
    }

    // ---- 「Web」：登录，最后核对实例上的数据
    final web = ApiClient(baseUrl: baseUrl);
    final params = await web.call((api) => api.auth.getAuthParams());
    final crypto = await sc.SnCrypto.init();
    final auth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
    web.token = (await web.call(
      (api) => api.auth.login(
        body: LoginRequest(loginAuth: auth, deviceName: 'receive_test (web)', client: ClientKind.app),
      ),
    )).token;

    // ---- App：连接、登录
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await pumpUntil(tester, () async => find.byKey(const Key('login-password')).evaluate().isNotEmpty, what: 'login');
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tester.tap(find.byKey(const Key('login-submit')));
    await pumpUntil(tester, () async => find.byType(LibraryPage).evaluate().isNotEmpty, what: 'library');
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    await pumpUntil(tester, () async => container.read(editorEngineProvider) is! EditorWarming, what: 'webview warm');
    final db = (await container.read(currentStoreProvider.future))!;
    if (container.read(editorEngineProvider) case EditorUnavailable(:final info)) {
      // 系统 WebView 低于 126（Android 10 的模拟器是 91）：正文由 Dart 版拼，存成 Markdown 笔记，附件照样加进去、传上去；
      // 这台手机上只能看源码（转义用的反斜杠会显示出来），页面上提示。保活照样试
      log('WebView unavailable: ${info?.versionName}');
      await pumpUntil(tester, () async => (await db.readState()).attachmentsEnabled == true, what: 'capabilities');
      final subject = '旧手机 ${DateTime.now().millisecondsSinceEpoch % 100000}';
      const text = '# 不是标题，看 https://example.com/a_b。\n\n第二段：**不是加粗**';
      await host('share', [
        'multiple',
        hexOf(text),
        hexOf(subject),
        'IMG_1.jpg=sunset.jpg',
        'notes.txt=t:${hexOf('说明')}',
      ]);
      await pumpUntil(tester, () async => find.byKey(const Key('receive-item-1')).evaluate().isNotEmpty, what: 'page');
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('receive-markdown-only')), findsOneWidget);
      await shot('receive-no-webview');
      await tester.tap(find.byKey(const Key('receive-save')));
      await waitFor(() => lifecycle != AppLifecycleState.resumed, what: 'saved');
      final saved = await (db.select(db.notes)..where((t) => t.title.equals(subject))).getSingle();
      final content = (await db.contentById(saved.id))!;
      log('markdown note: ${content.markdown}');
      expect(content.format, 'markdown');
      expect(
        content.markdown,
        startsWith(
          r'\# 不是标题，看 [https://example.com/a\_b](https://example.com/a_b)。'
          '\n\n'
          r'第二段：\*\*不是加粗\*\*',
        ),
      );
      final ids = (jsonDecode(content.attachmentIds!) as List).cast<String>();
      expect(ids, hasLength(2));
      await backToApp();
      await pumpUntil(
        tester,
        () async => (await db.select(db.uploads).get()).isEmpty,
        timeout: const Duration(seconds: 90),
        what: 'uploads done',
      );
      // 笔记页：纯文本（源码），上面的提示说了反斜杠
      await tap(tester, find.text(subject).first);
      await pumpUntil(tester, () async => find.byKey(const Key('note-body')).evaluate().isNotEmpty, what: 'note');
      expect(find.byKey(const Key('note-webview-unavailable')), findsOneWidget);
      await shot('receive-no-webview-note');
      await tap(tester, find.byType(CupertinoNavigationBarBackButton));
      if (keepAliveCheck) await holdThroughFreezer(container);
      lifecycleListener.dispose();
      await removeInstance(tester);
      web.close();
      return;
    }
    await pumpUntil(tester, () async => (await db.readState()).attachmentsEnabled == true, what: 'capabilities');
    final run = DateTime.now().millisecondsSinceEpoch % 100000;

    Future<NoteRow> noteTitled(String title) async {
      final deadline = DateTime.now().add(const Duration(seconds: 30));
      while (true) {
        final row = await (db.select(db.notes)..where((t) => t.title.equals(title))).getSingleOrNull();
        if (row != null) return row;
        if (DateTime.now().isAfter(deadline)) fail('note "$title" not saved');
        await Future<void>.delayed(const Duration(milliseconds: 300));
      }
    }

    String controllerText(String key) =>
        tester.widget<CupertinoTextFormFieldRow>(find.byKey(Key(key))).controller!.text;

    // ---- 1. 文字和标题
    final subject = '一篇文章 $run';
    final url = 'https://example.com/post?id=$run';
    final text = '看看这篇：$url。\n\n第二段：**不是加粗**';
    await host('share', ['text', hexOf(text), hexOf(subject)]);
    await pumpUntil(tester, () async => find.byKey(const Key('receive-save')).evaluate().isNotEmpty, what: 'page');
    await tester.pumpAndSettle();
    expect(controllerText('receive-title'), subject);
    expect(controllerText('receive-body'), text);
    await shot('receive-text');
    await tester.tap(find.byKey(const Key('receive-save')));
    await waitFor(() => lifecycle != AppLifecycleState.resumed, what: 'back to the sharing app');
    final textNote = await noteTitled(subject);
    final textContent = (await db.contentById(textNote.id))!;
    log('text note: ${textContent.format} ${textContent.markdown}');
    expect(textContent.markdown, contains('**不是加粗**'.replaceAll('*', r'\*')), reason: 'Markdown 的符号原样保留');
    if (textContent.format == 'rich') {
      expect(textContent.doc, contains('"href":"$url"'), reason: '网址是链接，中文句号不算在里面');
    } else {
      expect(textContent.markdown, contains(url));
    }
    expect(jsonDecode(textContent.attachmentIds ?? '[]'), isEmpty);
    await backToApp();

    // ---- 1b. 绕过分享入口的两条路（2026-12-08 安全自查）
    // 显式意图直接启动入口别名、带上转交用的动作：没有进程内的标记，不收
    await host('forged-share', ['forged-share-$run']);
    await Future<void>.delayed(const Duration(seconds: 4));
    expect(find.byKey(const Key('receive-save')), findsNothing, reason: '绕过 ShareReceiverActivity 的意图不收');
    await backToApp();
    // content://0@<自己的 FileProvider>：去掉「用户号@」之后就是 App 自己的 provider，拒收，只剩文字
    final forgedText = '借自己的 provider $run';
    await host('share', ['multiple', hexOf(forgedText), '-', 'raw=content://0@$package.files/open/files/x.txt']);
    await pumpUntil(tester, () async => find.byKey(const Key('receive-cancel')).evaluate().isNotEmpty, what: 'page');
    await tester.pumpAndSettle();
    expect(controllerText('receive-body'), forgedText);
    expect(find.byKey(const Key('receive-item-0')), findsNothing, reason: '自己的 provider 给的地址不收');
    await tester.tap(find.byKey(const Key('receive-cancel')));
    await waitFor(() => lifecycle != AppLifecycleState.resumed, what: 'cancelled, back to the sharing app');
    await backToApp();

    // ---- 2. 图片和文件（外加一个 file:// 地址：被拒收），去掉一个，放进一个文件夹
    final folderName = '旅行 $run';
    final folder = await container.read(libraryActionsProvider(Space.normal)).createFolder(folderName);
    final marker = '分享来的说明 $run：这一段只在文件里';
    final body = '海边拍的几张 $run';
    await host('share', [
      'multiple',
      hexOf(body),
      '-',
      'IMG_20261206_183012.jpg=sunset.jpg',
      'IMG_20261206_183240.jpg=harbor.jpg',
      'diagram.png=diagram.png',
      'notes.txt=t:${hexOf(marker)}',
      'raw=file:///data/data/$package/shared_prefs/FlutterSharedPreferences.xml',
    ]);
    await pumpUntil(tester, () async => find.byKey(const Key('receive-item-3')).evaluate().isNotEmpty, what: 'files');
    expect(find.byKey(const Key('receive-item-4')), findsNothing, reason: 'file:// 的地址不收');
    expect(controllerText('receive-title'), isEmpty);
    expect(controllerText('receive-body'), body);
    // 图片的小图（三张）
    await pumpUntil(
      tester,
      () async =>
          find
              .descendant(of: find.byKey(const Key('receive-item-0')), matching: find.byType(Image))
              .evaluate()
              .isNotEmpty &&
          find
              .descendant(of: find.byKey(const Key('receive-item-2')), matching: find.byType(Image))
              .evaluate()
              .isNotEmpty,
      what: 'thumbnails',
    );
    await shot('receive-files');
    await tap(tester, find.byKey(const Key('receive-remove-2')));
    expect(find.byKey(const Key('receive-item-2')), findsNothing);
    await tap(tester, find.byKey(const Key('receive-folder')));
    await tap(tester, find.byKey(Key('folder-picker-$folder')));
    expect(find.text(folderName), findsOneWidget);
    await shot('receive-files-ready');
    await tester.tap(find.byKey(const Key('receive-save')));
    // 第一次加附件：问一次能不能在通知栏显示上传进度（Android 13 起，2026-12-06 定的），点「允许」
    final deadline = DateTime.now().add(const Duration(seconds: 5));
    while (lifecycle == AppLifecycleState.resumed && DateTime.now().isBefore(deadline)) {
      await Future<void>.delayed(const Duration(milliseconds: 200));
    }
    if (lifecycle == AppLifecycleState.inactive) {
      await Future<void>.delayed(const Duration(milliseconds: 1500));
      log('SNHOSTSHOT receive-ask-notifications');
      await Future<void>.delayed(const Duration(seconds: 2));
    }
    final asked = await host('permission-allow');
    log('notification permission asked: $asked');
    await waitFor(
      () => lifecycle == AppLifecycleState.hidden || lifecycle == AppLifecycleState.paused,
      what: 'saved, back to the sharing app',
    );
    final fileNote = await (() async {
      final deadline = DateTime.now().add(const Duration(seconds: 30));
      while (true) {
        final rows = await (db.select(db.notes)..where((t) => t.folderId.equals(folder))).get();
        if (rows.isNotEmpty) return rows.single;
        if (DateTime.now().isAfter(deadline)) fail('note with files not saved');
        await Future<void>.delayed(const Duration(milliseconds: 300));
      }
    })();
    final fileContent = (await db.contentById(fileNote.id))!;
    final ids = (jsonDecode(fileContent.attachmentIds ?? '[]') as List<Object?>).cast<String>();
    log('files note: ${fileContent.format} ${ids.length} attachment(s) ${fileNote.excerpt}');
    expect(ids, hasLength(3));
    expect(fileNote.excerpt, contains('notes.txt'));
    expect(fileContent.markdown, contains('IMG_20261206_183012'));
    // 暂存目录里不留东西（复制来的明文加密进缓存后删了）
    final scratch = await container.read(attachmentScratchDirProvider.future);
    expect(scratch.existsSync() ? scratch.listSync() : const <FileSystemEntity>[], isEmpty);
    await backToApp();

    // 都传上了实例，种类对
    await pumpUntil(
      tester,
      () async {
        final page = await web.call((api) => api.sync.getSyncChanges(scope: SyncScope.normal, cursor: 0, limit: 500));
        final uploaded = {
          for (final attachment in page.attachments)
            if (ids.contains(attachment.id) && attachment.status.toJson() == 'committed') attachment.id: attachment,
        };
        if (uploaded.length < 3) return false;
        expect(uploaded.values.map((a) => a.kind.toJson()).toList()..sort(), ['file', 'image', 'image']);
        return true;
      },
      timeout: const Duration(seconds: 90),
      what: 'uploaded',
    );
    await pumpUntil(
      tester,
      () async {
        final page = await web.call((api) => api.sync.getSyncChanges(scope: SyncScope.normal, cursor: 0, limit: 500));
        final note = page.notes.where((n) => n.id == fileNote.id).firstOrNull;
        return note != null && note.folderId == folder;
      },
      timeout: const Duration(seconds: 60),
      what: 'note pushed',
    );

    // ---- 3. 大文件：保存后回到对方，附件在后台接着传。上传的前台服务开着、通知栏里有进度，进程没被冻住；传完服务就关了
    //    （2026-12-06 定的，UploadKeepAlive.kt）。显示通知要用户同意（Android 13 起），测试里直接给
    await host('notifications');
    final bigTitle = '大文件 $run';
    await host('share', ['single', '-', hexOf(bigTitle), 'archive.bin=rand:$bigMiB']);
    await pumpUntil(tester, () async => find.byKey(const Key('receive-item-0')).evaluate().isNotEmpty, what: 'big');
    await tester.pumpAndSettle();
    final savedAt = DateTime.now();
    await tester.tap(find.byKey(const Key('receive-save')));
    await waitFor(() => lifecycle != AppLifecycleState.resumed, what: 'big file saved');
    log('big file: saved in ${DateTime.now().difference(savedAt).inSeconds}s');
    final leftAt = DateTime.now();
    final bigNote = await noteTitled(bigTitle);
    final bigId = (jsonDecode((await db.contentById(bigNote.id))!.attachmentIds!) as List).single as String;
    var sawService = false;
    var sawNotification = false;
    while (await (db.select(db.uploads)..where((t) => t.id.equals(bigId))).getSingleOrNull() != null) {
      final state = await host('keep-alive');
      log('keep-alive ${DateTime.now().difference(leftAt).inSeconds}s: $state');
      expect(state['frozen'], isNot(true), reason: '上传时开着前台服务，系统不冻住');
      if (state['foreground'] == true) sawService = true;
      if ('${state['notification']}'.contains('正在上传')) sawNotification = true;
      if (DateTime.now().difference(leftAt) > const Duration(minutes: 8)) fail('big file not uploaded');
      await Future<void>.delayed(const Duration(seconds: 5));
    }
    log('big file: uploaded ${DateTime.now().difference(leftAt).inSeconds}s after leaving the app');
    expect(sawService, isTrue, reason: '上传时开了前台服务');
    expect(sawNotification, isTrue, reason: '通知栏里有进度');
    await Future<void>.delayed(const Duration(seconds: 2));
    final after = await host('keep-alive');
    expect(after['service'], isFalse, reason: '传完就关了');
    expect(after['notification'], isNull);
    await backToApp();

    // 本机的实例传得快，上面那个几秒就传完了，看不出挡没挡住冻结：直接试
    if (keepAliveCheck) await holdThroughFreezer(container);

    // ---- 4. 取消：什么都不存
    final cancelled = '不要了 $run';
    await host('share', ['text', hexOf('这一段不保存'), hexOf(cancelled)]);
    await pumpUntil(tester, () async => find.byKey(const Key('receive-cancel')).evaluate().isNotEmpty, what: 'page');
    await tester.pumpAndSettle();
    expect(controllerText('receive-title'), cancelled);
    await tester.tap(find.byKey(const Key('receive-cancel')));
    await waitFor(() => lifecycle != AppLifecycleState.resumed, what: 'cancelled, back to the sharing app');
    await Future<void>.delayed(const Duration(seconds: 1));
    expect(await (db.select(db.notes)..where((t) => t.title.equals(cancelled))).get(), isEmpty);
    await backToApp();

    // ---- 5. 私密笔记本解锁着：可以选它。选了之后和私密页面一样有截屏保护；存进去的是密文，附件也是私密的
    final session = container.read(vaultSessionProvider.notifier);
    await session.commitCreation(
      await session.prepareCreation('Vault-Secret-2026!'),
      reauth: () async => fail('reauth required'),
    );
    expect(container.read(vaultUnlockedProvider), isTrue);
    final vaultNotesBefore = (await db.select(db.vaultNotes).get()).length;
    final vaultAttachmentsBefore = (await db.select(db.vaultAttachments).get()).length;
    await host('share', ['single', hexOf('私密的一张 $run'), '-', 'IMG_20261206_190455.jpg=harbor.jpg']);
    await pumpUntil(tester, () async => find.byKey(const Key('receive-space')).evaluate().isNotEmpty, what: 'space');
    expect((await host('window'))['secure'], isFalse, reason: '还没选私密笔记本');
    await tap(tester, find.descendant(of: find.byKey(const Key('receive-space')), matching: find.text('私密笔记本')));
    await tester.pump(const Duration(milliseconds: 500));
    expect((await host('window'))['secure'], isTrue, reason: '选了私密笔记本：和私密页面一样有截屏保护');
    await shot('receive-vault');
    await tester.tap(find.byKey(const Key('receive-save')));
    await waitFor(() => lifecycle != AppLifecycleState.resumed, what: 'saved to the vault');
    await (() async {
      final deadline = DateTime.now().add(const Duration(seconds: 30));
      while ((await db.select(db.vaultNotes).get()).length == vaultNotesBefore) {
        if (DateTime.now().isAfter(deadline)) fail('vault note not saved');
        await Future<void>.delayed(const Duration(milliseconds: 300));
      }
    })();
    expect(await (db.select(db.notes)..where((t) => t.excerpt.like('%私密的一张 $run%'))).get(), isEmpty, reason: '没有存进普通区');
    await backToApp();
    await pumpUntil(
      tester,
      () async => (await db.select(db.vaultAttachments).get()).length > vaultAttachmentsBefore,
      timeout: const Duration(seconds: 60),
      what: 'vault attachment uploaded',
    );
    await Future<void>.delayed(const Duration(seconds: 1));
    expect((await host('window'))['secure'], isFalse, reason: '离开之后截屏保护交还给路由');
    await session.lock(VaultLockReason.manual);
    await tester.pumpAndSettle();

    // ---- 6. App 的全部文件里找不到分享来的文件的明文
    final dataRoot = (await getApplicationSupportDirectory()).parent;
    final needle = utf8.encode(marker);
    var scanned = 0;
    for (final entity in dataRoot.listSync(recursive: true, followLinks: false)) {
      if (entity is! File) continue;
      final List<int> bytes;
      try {
        if (entity.lengthSync() > 64 * 1024 * 1024) continue;
        bytes = entity.readAsBytesSync();
      } on FileSystemException {
        continue;
      }
      scanned++;
      expect(containsBytes(bytes, needle), isFalse, reason: '分享来的文件的明文出现在 ${entity.path}');
    }
    log('scanned $scanned files under ${dataRoot.path}: no plaintext of the shared file');

    lifecycleListener.dispose();
    await tester.pumpAndSettle();
    await removeInstance(tester);
    web.close();
  });
}
