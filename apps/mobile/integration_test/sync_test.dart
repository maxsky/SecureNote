// 同步（docs/15-mobile-client.md 第 4、7 节），对本机起的真实实例跑（tool/test-instance.ts）：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791
//   adb reverse tcp:8791 tcp:8791
//   flutter test integration_test/sync_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// 「Web」一侧直接调接口：先建一些数据，App 登录后自动同步下来、首页列出来；App 里新建的推上去；后台同步的入口照样能跑。
// 最后检查本地库：实例目录里只有随机名字的 .sn 文件，内容是加密的。结束时移除实例，回到连接页。
import 'dart:io';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/domain/sync/background_sync.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_store/sn_store.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');

/// 和 tool/test-instance.ts 的 TEST_PASSWORD 一致
const password = 'correct horse battery staple 中文口令';

Future<void> pumpUntil(
  WidgetTester tester,
  bool Function() done, {
  Duration timeout = const Duration(seconds: 90),
}) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 200));
    if (done()) return;
  }
  fail('timed out');
}

/// 「Web」：用另一个会话直接推变更
Future<ApiClient> webClient() async {
  final client = ApiClient(baseUrl: baseUrl);
  final params = await client.call((api) => api.auth.getAuthParams());
  final crypto = await sc.SnCrypto.init();
  final auth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
  final grant = await client.call(
    (api) => api.auth.login(
      body: LoginRequest(loginAuth: auth, deviceName: 'sync_test (web)', client: ClientKind.app),
    ),
  );
  client.token = grant.token;
  return client;
}

Future<Map<String, Note>> serverNotes(ApiClient web) async {
  final notes = <String, Note>{};
  var cursor = 0;
  while (true) {
    final page = await web.call((api) => api.sync.getSyncChanges(scope: SyncScope.normal, cursor: cursor));
    for (final note in page.notes) {
      notes[note.id] = note;
    }
    cursor = page.nextCursor;
    if (!page.hasMore) return notes;
  }
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('登录后同步下来；手机上新建的推上去；本地库是加密的 .sn 文件', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final web = await webClient();
    final folderId = uuidv7();
    var n = 0;
    Future<void> push(String type, String id, Map<String, Object?> fields) async {
      final result = await web.pushMutations(SyncScope.normal, [
        {'mutation_id': 'sync-test-${DateTime.now().microsecondsSinceEpoch}-${n++}', 'type': type, 'id': id, ...fields},
      ]);
      expect(result.results.single.status, MutationStatus.ok);
    }

    await push('folder.put', folderId, {'name': 'Web 建的文件夹', 'sort_key': 'a1'});
    for (final title in ['周会记录', '购物清单']) {
      await push('note.create', uuidv7(), {
        'title': title,
        'folder_id': folderId,
        'format': 'markdown',
        'markdown': '$title的正文',
        'excerpt': '$title的正文',
        'schema_version': 0,
      });
    }

    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await pumpUntil(tester, () => find.byKey(const Key('login-password')).evaluate().isNotEmpty);
    await tester.enterText(find.byKey(const Key('login-password')), password);
    final started = DateTime.now();
    await tester.tap(find.byKey(const Key('login-submit')));

    // 登录之后自动同步：首页列出 Web 刚建的文件夹和两篇笔记（最近编辑的在最前面）
    bool shown(String text) => find.text(text).evaluate().isNotEmpty;
    await pumpUntil(tester, () => shown('Web 建的文件夹') && shown('周会记录') && shown('购物清单'));
    // ignore: avoid_print
    print('SNTEST login + first sync took ${DateTime.now().difference(started).inMilliseconds} ms');

    // 手机上新建一篇：稍等一下就推上去
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    final library = (await container.read(localLibraryProvider.future))!;
    final created = await library.createNote(
      title: '手机上新建的',
      body: const NoteBody(format: 'markdown', markdown: '手机上写的正文', excerpt: '手机上写的正文', schemaVersion: 0),
    );
    final pushStarted = DateTime.now();
    Note? pushed;
    while (pushed == null && DateTime.now().difference(pushStarted) < const Duration(seconds: 30)) {
      await tester.pump(const Duration(milliseconds: 500));
      pushed = (await serverNotes(web))[created];
    }
    expect(pushed?.title, '手机上新建的');
    // ignore: avoid_print
    print('SNTEST local note reached the server in ${DateTime.now().difference(pushStarted).inMilliseconds} ms');

    // Web 又建了一篇：下拉刷新（这里直接调同一个入口）就同步下来
    await push('note.create', uuidv7(), {
      'title': 'Web 后来建的',
      'format': 'markdown',
      'markdown': '后来',
      'schema_version': 0,
    });
    await container.read(syncControllerProvider.notifier).syncNow();
    await pumpUntil(tester, () => shown('Web 后来建的'));

    // 后台同步的入口（workmanager 调的那个）在 App 里也能跑：前台没在同步时它拿得到租约
    await runBackgroundSync();

    // 本地库：实例目录里只有一个随机名字的 .sn 文件（加上 -wal、-shm），文件头不是 SQLite 的，正文搜不到
    final secrets = await const FlutterSecureStorage().readAll();
    final fileKey = secrets.keys.singleWhere((key) => key.endsWith('.db_file'));
    final id = fileKey.split('.')[1];
    final name = secrets[fileKey]!;
    expect(name, matches(RegExp(r'^[0-9a-f]{16}\.sn$')));
    expect(secrets['instance.$id.db_key'], matches(RegExp(r'^[0-9a-f]{64}$')));
    final dir = Directory('${(await getApplicationSupportDirectory()).path}/instances/$id');
    final files = dir.listSync().map((e) => e.uri.pathSegments.last).toList();
    // ignore: avoid_print
    print('SNTEST instance dir: $files');
    expect(files.where((f) => f.endsWith('.db')), isEmpty);
    expect(files.where((f) => !f.startsWith(name)), isEmpty);
    final bytes = File('${dir.path}/$name').readAsBytesSync();
    expect(String.fromCharCodes(bytes.sublist(0, 15)), isNot('SQLite format 3'));
    final database = (await container.read(currentStoreProvider.future))!;
    final mc = await database.customSelect('SELECT sqlite3mc_version() AS v').getSingle();
    // ignore: avoid_print
    print('SNTEST ${mc.read<String>('v')}');

    // 移除实例，回到连接页（下一次测试从头开始）
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('library-more')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('library-instances')));
    await tester.pumpAndSettle();
    await tester.drag(find.byKey(Key('instance-$id')), const Offset(-300, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining(RegExp('移除|Remove')).last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('instances-remove-confirm')));
    await pumpUntil(tester, () => find.byKey(const Key('connect-address')).evaluate().isNotEmpty);
    expect(dir.existsSync(), isFalse);
    expect((await const FlutterSecureStorage().readAll()).keys.where((key) => key.contains(id)), isEmpty);
    web.close();
  });
}
