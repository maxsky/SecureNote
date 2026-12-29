// 目录和全屏阅读（D49）在真的 WebView 和系统栏上：编辑器报上来的标题、点了跳过去、正在看的一节，全屏时系统栏藏起来、
// 退出后恢复，从编辑进出；每一步截图。对本机起的全新实例跑，经 tool/screens.py：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791 --auth-limit 60
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --port 8791 --out build/screens/outline -- \
//     flutter test integration_test/outline_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// 系统第一次进全屏会弹一次提示，盖住界面、收走返回键：跑之前先标成看过
//   adb shell settings put secure immersive_mode_confirmations confirmed
import 'dart:convert';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
import 'package:securenote/domain/library/library_actions.dart';
import 'package:securenote/domain/library/space.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_store/sn_store.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');

/// 和 tool/test-instance.ts 的 TEST_PASSWORD 一致
const password = 'correct horse battery staple 中文口令';

void log(String line) {
  // ignore: avoid_print
  print(line);
}

bool shown(String key) => find.byKey(Key(key)).evaluate().isNotEmpty;

Future<void> pumpUntil(WidgetTester tester, bool Function() done, {int seconds = 60}) async {
  final deadline = DateTime.now().add(Duration(seconds: seconds));
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 200));
    if (done()) return;
  }
  fail('timed out');
}

Future<void> tap(WidgetTester tester, String key) async {
  await pumpUntil(tester, () => shown(key));
  await tester.tap(find.byKey(Key(key)));
  await tester.pumpAndSettle();
}

Future<void> shot(WidgetTester tester, String name) async {
  await tester.pumpAndSettle();
  await tester.pump(const Duration(milliseconds: 600));
  log('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

/// 打开目录，核对标出来的是这一项，再收起
Future<void> expectActive(WidgetTester tester, String id) async {
  // 平滑滚动停下来
  await tester.pump(const Duration(seconds: 2));
  await tap(tester, 'note-outline');
  expect(tester.getSemantics(find.byKey(Key('outline-$id'))), isSemantics(isSelected: true));
  await tap(tester, 'outline-close');
}

const sections = ['出发前', '证件', '行李', '路上', '第一天', '第二天', '回来以后'];
const levels = [1, 2, 2, 1, 2, 2, 1];

String paragraph(int i) => '第 ${i + 1} 段：出门前把这张单子过一遍，缺的当天补上；路上的发票按日期夹好，回来一起贴。';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('目录和全屏阅读', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final semantics = tester.ensureSemantics();
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.tap(find.byKey(const Key('connect-next')));
    await pumpUntil(tester, () => shown('login-password'));
    await tester.enterText(find.byKey(const Key('login-password')), password);
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.tap(find.byKey(const Key('login-submit')));
    await pumpUntil(tester, () => find.byType(LibraryPage).evaluate().isNotEmpty);
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    final library = await container.read(libraryActionsProvider(Space.normal)).writer();
    final doc = {
      'type': 'doc',
      'content': [
        for (var s = 0; s < sections.length; s++) ...[
          {
            'type': 'heading',
            'attrs': {'level': levels[s]},
            'content': [
              {'type': 'text', 'text': sections[s]},
            ],
          },
          for (var i = 0; i < 8; i++)
            {
              'type': 'paragraph',
              'content': [
                {'type': 'text', 'text': paragraph(i)},
              ],
            },
        ],
      ],
    };
    final source = [
      for (var s = 0; s < sections.length; s++) ...[
        '${'#' * levels[s]} ${sections[s]}',
        for (var i = 0; i < 8; i++) paragraph(i),
      ],
    ].join('\n\n');
    final rich = await library.createNote(
      title: '国庆出行安排',
      body: NoteBody(format: 'rich', doc: jsonEncode(doc), markdown: source, excerpt: paragraph(0), schemaVersion: 3),
    );
    final markdown = await library.createNote(
      title: '国庆出行安排（Markdown）',
      body: NoteBody(format: 'markdown', markdown: source, excerpt: paragraph(0), schemaVersion: 0),
    );
    await container.read(syncControllerProvider.notifier).syncNow();
    await pumpUntil(tester, () => shown('note-$rich') && shown('note-$markdown'));
    double statusBar() => MediaQuery.viewPaddingOf(tester.element(find.byKey(const Key('note-webview')))).top;
    Future<void> webReady() => pumpUntil(tester, () {
      final engine = container.read(editorEngineProvider);
      return shown('note-webview') && engine is EditorReady;
    });

    // 阅读视图：导航栏上的两个按钮，点目录跳过去
    await tap(tester, 'note-$rich');
    await webReady();
    await tester.pump(const Duration(seconds: 2));
    await shot(tester, 'outline-01-read');
    await tap(tester, 'note-outline');
    await shot(tester, 'outline-02-sheet');
    await tap(tester, 'outline-h4');
    await expectActive(tester, 'h4');

    // 全屏阅读：接着刚才的位置，系统栏藏起来
    final bar = MediaQuery.paddingOf(tester.element(find.byKey(const Key('note-outline')))).bottom;
    await tap(tester, 'note-reading');
    await shot(tester, 'outline-03-reading');
    log('SNMEASURE bottom before=$bar reading top=${statusBar()}');
    await expectActive(tester, 'h4');
    await tap(tester, 'note-outline');
    await shot(tester, 'outline-04-reading-sheet');
    await tap(tester, 'outline-h6');
    await expectActive(tester, 'h6');
    await shot(tester, 'outline-05-reading-end');
    log('SNNIGHT yes');
    await Future<void>.delayed(const Duration(seconds: 2));
    await shot(tester, 'outline-06-reading-dark');
    await tap(tester, 'note-outline');
    await shot(tester, 'outline-07-sheet-dark');
    await tap(tester, 'outline-close');
    log('SNNIGHT no');
    await Future<void>.delayed(const Duration(seconds: 2));
    // 系统的返回键先退出全屏
    log('SNBACK');
    await pumpUntil(tester, () => shown('note-edit'));
    await shot(tester, 'outline-08-back');

    // 编辑：按钮在工具栏右端；从编辑进全屏，退出后还在原来的位置
    await tap(tester, 'note-edit');
    await tap(tester, 'note-outline');
    await tap(tester, 'outline-h2');
    await expectActive(tester, 'h2');
    await shot(tester, 'outline-09-edit');
    await tap(tester, 'note-reading');
    await expectActive(tester, 'h2');
    await tap(tester, 'reading-close');
    await pumpUntil(tester, () => shown('editor-toolbar'));
    await expectActive(tester, 'h2');
    // 阅读层盖在编辑器上，进全屏之前的改动还能撤销
    final runtime = (container.read(editorEngineProvider) as EditorReady).runtime;
    await runtime.request('exec', {'command': 'horizontalRule'});
    await tap(tester, 'note-reading');
    await tap(tester, 'reading-close');
    await pumpUntil(tester, () => shown('editor-toolbar'));
    expect(((await runtime.request('getDocument')) as Map)['markdown'], contains('---'));
    await tap(tester, 'tool-undo');
    await tester.pump(const Duration(milliseconds: 500));
    expect(((await runtime.request('getDocument')) as Map)['markdown'], isNot(contains('---')));
    await tester.tap(find.byType(CupertinoNavigationBarBackButton).last);
    await tester.pumpAndSettle();

    // Markdown：源码、预览里都有
    await tap(tester, 'note-$markdown');
    await webReady();
    await tap(tester, 'note-edit');
    await tap(tester, 'note-outline');
    await tap(tester, 'outline-h3');
    await expectActive(tester, 'h3');
    await shot(tester, 'outline-10-markdown');
    await tap(tester, 'view-preview');
    await shot(tester, 'outline-11-preview');
    await tap(tester, 'note-outline');
    await tap(tester, 'outline-h5');
    await expectActive(tester, 'h5');

    semantics.dispose();
  });
}
