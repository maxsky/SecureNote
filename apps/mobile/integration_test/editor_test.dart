// 编辑器与阅读视图（docs/15-mobile-client.md 第 5 节），在模拟器上用真的 WebView、对本机起的真实实例跑：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --port 8791 -- \
//     flutter test integration_test/editor_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// tool/screens.py 看到 `SNNET offline` / `SNNET online` 就去掉、恢复 adb reverse（断网编辑）。
//
// 走一遍：「Web」一侧建一篇富文本、一篇 Markdown；App 登录后打开富文本，阅读视图里有加粗和标题；点「编辑」，
// 点正文弹出键盘、输入，原生工具栏的按钮不收起键盘；停一下就存进本地库并推上去（在「Web」那边读到）；「完成」回到阅读。
// Markdown 笔记：预览里的公式排出来；断网时编辑，保存状态说离线，联网后推上去。回环服务在设备上也照规矩回应。
// 结束时移除实例，回到连接页。
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:securenote/core/editor/editor_runtime.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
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
  Future<bool> Function() done, {
  Duration timeout = const Duration(seconds: 60),
  String what = '',
}) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 200));
    if (await done()) return;
  }
  fail('timed out: $what');
}

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

/// 移除实例，回到连接页（下一次从头开始）
Future<void> removeInstance(WidgetTester tester) async {
  await tap(tester, find.byKey(const Key('library-more')));
  await tap(tester, find.byKey(const Key('library-instances')));
  final row = find.byWidgetPredicate(
    (widget) => widget.key is ValueKey<String> && (widget.key! as ValueKey<String>).value.startsWith('instance-'),
  );
  await tester.drag(row.first, const Offset(-300, 0));
  await tester.pumpAndSettle();
  await tap(tester, find.text('移除').last);
  await tap(tester, find.byKey(const Key('instances-remove-confirm')));
  await pumpUntil(tester, () async => find.byKey(const Key('connect-address')).evaluate().isNotEmpty, what: 'connect');
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('阅读、编辑、保存和推送、Markdown 预览、断网编辑、回环服务', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    // 「Web」：一篇富文本（加粗、标题、链接），一篇带公式的 Markdown
    final web = ApiClient(baseUrl: baseUrl);
    final params = await web.call((api) => api.auth.getAuthParams());
    final crypto = await sc.SnCrypto.init();
    final auth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
    web.token = (await web.call(
      (api) => api.auth.login(
        body: LoginRequest(loginAuth: auth, deviceName: 'editor_test (web)', client: ClientKind.app),
      ),
    )).token;
    var n = 0;
    Future<void> push(String type, String id, Map<String, Object?> fields) async {
      final result = await web.pushMutations(SyncScope.normal, [
        {
          'mutation_id': 'editor-test-${DateTime.now().microsecondsSinceEpoch}-${n++}',
          'type': type,
          'id': id,
          ...fields,
        },
      ]);
      expect(result.results.single.status, MutationStatus.ok);
    }

    Future<String> serverMarkdown(String id) async {
      final contents = await web.call(
        (api) => api.sync.getSyncContents(
          body: SyncContentsRequest(scope: SyncScope.normal, ids: [id]),
        ),
      );
      return contents.contents.single.markdown;
    }

    final rich = uuidv7();
    final markdown = uuidv7();
    // 同一个实例上可以重复跑：标题带上这一轮的编号
    final run = DateTime.now().millisecondsSinceEpoch % 100000;
    final richTitle = '富文本样例 $run';
    final markdownTitle = 'Markdown 样例 $run';
    final doc = {
      'type': 'doc',
      'content': [
        {
          'type': 'heading',
          'attrs': {'level': 2},
          'content': [
            {'type': 'text', 'text': '会议纪要'},
          ],
        },
        {
          'type': 'paragraph',
          'content': [
            {
              'type': 'text',
              'text': '重点',
              'marks': [
                {'type': 'bold'},
              ],
            },
            {'type': 'text', 'text': '：下周发布。'},
          ],
        },
      ],
    };
    await push('note.create', rich, {
      'title': richTitle,
      'format': 'rich',
      'doc': jsonEncode(doc),
      'markdown': '## 会议纪要\n\n**重点**：下周发布。',
      'excerpt': '会议纪要 重点：下周发布。',
      'schema_version': 1,
    });
    await push('note.create', markdown, {
      'title': markdownTitle,
      'format': 'markdown',
      'markdown': r'质能方程 $E=mc^2$',
      'excerpt': '质能方程',
      'schema_version': 0,
    });

    // App：连接、登录
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await pumpUntil(tester, () async => find.byKey(const Key('login-password')).evaluate().isNotEmpty, what: 'login');
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tester.tap(find.byKey(const Key('login-submit')));
    await pumpUntil(tester, () async => find.text(richTitle).evaluate().isNotEmpty, what: 'list');

    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    // 进了主界面就在后台建好 WebView（系统 WebView 低于 126 时不建）
    await pumpUntil(tester, () async => container.read(editorEngineProvider) is! EditorWarming, what: 'webview warm');
    if (container.read(editorEngineProvider) case EditorUnavailable(:final info)) {
      // Android 14 的模拟器：WebView 停在 113。笔记页只显示纯文本，提示去更新，「编辑」点不了
      // ignore: avoid_print
      print('WebView unavailable: ${info?.versionName}');
      await tap(tester, find.text(richTitle));
      expect(find.byKey(const Key('note-webview-unavailable')), findsOneWidget);
      expect(find.byKey(const Key('note-body')), findsOneWidget);
      expect(find.textContaining('**重点**'), findsOneWidget);
      expect(tester.widget<CupertinoButton>(find.byKey(const Key('note-edit'))).onPressed, isNull);
      await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);
      await removeInstance(tester);
      web.close();
      return;
    }
    final runtime = (container.read(editorEngineProvider) as EditorReady).runtime as WebEditorRuntime;
    Future<Object?> js(String script) => runtime.controller.runJavaScriptReturningResult(script);
    Future<bool> exists(String selector) async =>
        await js('document.querySelector(${jsonEncode(selector)}) !== null') == true;
    final db = (await container.read(currentStoreProvider.future))!;
    // ignore: avoid_print
    print('WebView: ${runtime.readyInfo['userAgent']} editContext=${runtime.readyInfo['editContext']}');

    // ---- 回环服务在设备上的几条规矩
    final http = HttpClient();
    Future<int> status(String url, {String method = 'GET'}) async {
      final response = await (await http.openUrl(method, Uri.parse(url))).close();
      await response.drain<void>();
      return response.statusCode;
    }

    final page = await (await http.getUrl(runtime.server.appUri(lang: 'zh-CN', theme: 'light'))).close();
    expect(page.statusCode, 200);
    expect(page.headers.value('content-security-policy'), runtime.manifest.csp);
    await page.drain<void>();
    expect(await status('${runtime.server.origin}/wrong/app/index.html'), 404);
    expect(await status('${runtime.server.base}/app/index.html', method: 'POST'), 405);
    expect(await status('${runtime.server.base}/app/%2e%2e/%2e%2e/etc'), 404);
    http.close(force: true);

    // ---- 富文本：阅读视图
    await tap(tester, find.text(richTitle));
    await pumpUntil(tester, () => exists('.sn-host.is-viewer strong'), what: 'viewer bold');
    expect(await exists('.sn-host.is-viewer h2'), isTrue);
    expect(find.byKey(const Key('note-edit')), findsOneWidget);

    // 编辑：点正文弹出键盘，输入
    await tap(tester, find.byKey(const Key('note-edit')));
    await pumpUntil(tester, () => exists('.sn-host.is-rich .ProseMirror[contenteditable="true"]'), what: 'editor');
    final webView = find.byKey(const Key('note-webview'));
    await tester.tapAt(tester.getTopLeft(webView) + const Offset(200, 120));
    await pumpUntil(
      tester,
      () async => tester.view.viewInsets.bottom > 0,
      what: 'keyboard',
      timeout: const Duration(seconds: 15),
    );
    await js("document.execCommand('insertText', false, '手机上加的')");
    await pumpUntil(tester, () async => find.text('有未保存的改动').evaluate().isNotEmpty, what: 'dirty');
    // 原生工具栏的按钮不收起键盘
    await tester.tap(find.byKey(const Key('tool-italic')));
    await tester.pump(const Duration(milliseconds: 600));
    expect(tester.view.viewInsets.bottom, greaterThan(0), reason: '点了工具栏，键盘还在');
    // 停一下就存进本地库，再停一下推上去
    await pumpUntil(
      tester,
      () async => (await db.contentById(rich))!.markdown.contains('手机上加的'),
      what: 'saved locally',
      timeout: const Duration(seconds: 10),
    );
    await pumpUntil(
      tester,
      () async => (await serverMarkdown(rich)).contains('手机上加的'),
      what: 'pushed',
      timeout: const Duration(seconds: 30),
    );
    await pumpUntil(tester, () async => find.text('已保存').evaluate().isNotEmpty, what: 'saved state');
    // 「完成」回到阅读视图，看到刚写的
    await tap(tester, find.byKey(const Key('note-done')));
    await pumpUntil(tester, () => exists('.sn-host.is-viewer'), what: 'back to viewer');
    expect(await js("document.querySelector('.sn-host').innerText.includes('手机上加的')"), true);
    await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);

    // ---- Markdown：预览里的公式；断网时编辑，联网后推上去
    await tap(tester, find.text(markdownTitle));
    await pumpUntil(tester, () => exists('.sn-host.is-viewer .katex'), what: 'viewer math');
    // ignore: avoid_print
    print('SNNET offline');
    await Future<void>.delayed(const Duration(seconds: 2));
    await tap(tester, find.byKey(const Key('note-edit')));
    await pumpUntil(tester, () => exists('.sn-host.is-markdown .cm-content'), what: 'source editor');
    await tap(tester, find.byKey(const Key('view-preview')));
    await pumpUntil(tester, () => exists('.sn-md-preview .katex'), what: 'preview math');
    await tap(tester, find.byKey(const Key('view-source')));
    // 点正文弹出键盘，用真的输入法打字（CodeMirror 在 126 起走 EditContext，脚本插入的文字它收不到）。
    // 打数字：模拟器的拼音输入法会把字母留在候选里
    await tester.tapAt(tester.getTopLeft(find.byKey(const Key('note-webview'))) + const Offset(300, 30));
    await pumpUntil(
      tester,
      () async => tester.view.viewInsets.bottom > 0,
      what: 'keyboard (markdown)',
      timeout: const Duration(seconds: 15),
    );
    // ignore: avoid_print
    print('SNKEYS 20261201');
    await pumpUntil(
      tester,
      () async => (await db.contentById(markdown))!.markdown.contains('20261201'),
      what: 'saved offline',
      timeout: const Duration(seconds: 10),
    );
    await pumpUntil(
      tester,
      () async => find.text('离线，稍后自动重试').evaluate().isNotEmpty,
      what: 'offline state',
      timeout: const Duration(seconds: 30),
    );
    await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);
    // ignore: avoid_print
    print('SNNET online');
    await Future<void>.delayed(const Duration(seconds: 2));
    unawaited(container.read(syncControllerProvider.notifier).syncNow());
    await pumpUntil(
      tester,
      () async => (await serverMarkdown(markdown)).contains('20261201'),
      what: 'pushed after reconnect',
      timeout: const Duration(seconds: 30),
    );

    await removeInstance(tester);
    web.close();
  });
}
