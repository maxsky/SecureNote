// 附件上传到一半 App 被结束，重开后接着传（docs/11-attachments.md 第 2.1、2.2 节，D37）。分两次跑，中间不卸载 App：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791 --attachments
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --port 8791 -- flutter test integration_test/upload_resume_test.dart \
//     -d emulator-5554 --no-uninstall --dart-define=SN_BASE_URL=http://localhost:8791 --dart-define=SN_PHASE=1
//   （同样的命令，SN_PHASE=2）
// 第一次：登录，在一篇笔记里插入一个 96 MiB 的文件；服务端收到第一片后打印 `SNKILL`，tool/screens.py 用 adb 强行结束 App
// （测试自己也在 App 里，这一次以失败结束，是预期的）。
// 第二次：App 重开，已经登录；本地库的上传队列里还有这个文件，服务端记着传完了几片；不用做什么，App 自己接着传，
// 从服务端记的进度开始（进度一开始就不是 0），传完的内容和原来的一样。最后移除实例。
import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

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

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const phase = int.fromEnvironment('SN_PHASE');
const package = 'cc.maxsky.securenote';
const bigSize = 96 * 1024 * 1024;
const partSize = 8 * 1024 * 1024;

void log(String line) {
  // ignore: avoid_print
  print(line);
}

/// 96 MiB 的内容：xorshift 生成，两次跑出来的一样
Uint8List bigContent() {
  final bytes = Uint8List(bigSize);
  final words = bytes.buffer.asUint32List();
  var x = 2463534242;
  for (var i = 0; i < words.length; i++) {
    x ^= (x << 13) & 0xFFFFFFFF;
    x ^= x >> 17;
    x ^= (x << 5) & 0xFFFFFFFF;
    words[i] = x;
  }
  return bytes;
}

Future<ApiClient> webClient() async {
  final web = ApiClient(baseUrl: baseUrl);
  final params = await web.call((api) => api.auth.getAuthParams());
  final crypto = await sc.SnCrypto.init();
  final auth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
  web.token = (await web.call(
    (api) => api.auth.login(
      body: LoginRequest(loginAuth: auth, deviceName: 'upload_resume_test (web)', client: ClientKind.app),
    ),
  )).token;
  return web;
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('上传到一半 App 被结束，重开后接着传（第 $phase 次）', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    expect(phase, anyOf(1, 2), reason: 'pass --dart-define=SN_PHASE=1 or 2');
    final web = await webClient();

    if (phase == 1) {
      final note = uuidv7();
      final title = '续传样例 ${DateTime.now().millisecondsSinceEpoch % 100000}';
      await web.pushMutations(SyncScope.normal, [
        {
          'mutation_id': 'resume-$note',
          'type': 'note.create',
          'id': note,
          'title': title,
          'format': 'markdown',
          'markdown': '大文件：',
          'excerpt': '大文件：',
          'schema_version': 0,
        },
      ]);
      await app.main();
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
      await tester.tap(find.byKey(const Key('connect-next')));
      await pumpUntil(tester, () async => find.byKey(const Key('login-password')).evaluate().isNotEmpty, what: 'login');
      await tester.enterText(find.byKey(const Key('login-password')), password);
      await tester.tap(find.byKey(const Key('login-submit')));
      await pumpUntil(tester, () async => find.text(title).evaluate().isNotEmpty, what: 'list');
      final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
      await pumpUntil(tester, () async => container.read(editorEngineProvider) is EditorReady, what: 'webview');
      final runtime = (container.read(editorEngineProvider) as EditorReady).runtime as WebEditorRuntime;
      final db = (await container.read(currentStoreProvider.future))!;
      await pumpUntil(tester, () async => (await db.readState()).attachmentsEnabled == true, what: 'capabilities');
      await tap(tester, find.text(title));
      await tap(tester, find.byKey(const Key('note-edit')));
      await pumpUntil(
        tester,
        () async =>
            await runtime.controller.runJavaScriptReturningResult("document.querySelector('.cm-content') !== null") ==
            true,
        what: 'editor',
      );
      final temp = await getTemporaryDirectory();
      final file = File('${temp.path}/big.bin')..writeAsBytesSync(bigContent());
      expect(await runtime.request('beginUpload', {'token': 'big', 'name': '大文件.bin'}), true);
      final inserted = await container
          .read(uploadControllerProvider.notifier)
          .add(PickedFile(file.path, '大文件.bin'), noteId: note);
      await runtime.request('finishUpload', {'token': 'big', 'attachment': inserted.toJson()});
      log('inserted ${inserted.id}');
      await pumpUntil(
        tester,
        () async {
          try {
            final session = await web.call((api) => api.attachments.getAttachmentUpload(id: inserted.id));
            return session.upload.completedParts.isNotEmpty;
          } on ApiException {
            return false;
          }
        },
        what: 'first part on the server',
        timeout: const Duration(seconds: 120),
      );
      log('SNKILL $package');
      await Future<void>.delayed(const Duration(seconds: 30));
      fail('the app was not killed');
    }

    // 第二次：App 重开，已经登录，队列里还有那个文件
    await app.main();
    await pumpUntil(tester, () async => find.byType(LibraryPage).evaluate().isNotEmpty, what: 'home');
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    final db = (await container.read(currentStoreProvider.future))!;
    final queued = await db.select(db.uploads).get();
    expect(queued, hasLength(1), reason: '上传队列在本地库里，App 被结束也还在');
    final id = queued.single.id;
    final before = await web.call((api) => api.attachments.getAttachmentUpload(id: id));
    final done = before.upload.completedParts.length;
    log('server had $done of ${before.upload.totalParts} parts before the restart');
    expect(done, inInclusiveRange(1, before.upload.totalParts - 1), reason: '被结束时传了一部分');
    // App 自己接着传：开始时报告的进度就是服务端记着的那几片
    var first = -1;
    final subscription = container.listen(uploadControllerProvider, (_, progress) {
      if (first < 0 && progress[id] != null) first = progress[id]!.sent;
    }, fireImmediately: true);
    unawaited(container.read(syncControllerProvider.notifier).syncNow());
    await pumpUntil(
      tester,
      () async => (await db.select(db.uploads).get()).isEmpty,
      what: 'resumed and finished',
      timeout: const Duration(seconds: 180),
    );
    subscription.close();
    log('first progress after restart: $first bytes');
    expect(first, greaterThanOrEqualTo(done * partSize), reason: '从服务端记的进度接着传，不从头来');
    final temp = await getTemporaryDirectory();
    final check = File('${temp.path}/check.bin');
    await web.downloadFile(id, check);
    expect(sha256.convert(await check.readAsBytes()), sha256.convert(bigContent()));
    await check.delete();
    await removeInstance(tester);
    web.close();
  });
}
