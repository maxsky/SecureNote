// 目录和全屏阅读（D49，App 2026-12-23 跟上）：缩进的规则、目录弹层、跳转，全屏阅读的进出、返回、系统栏。
// 真的 WebView 里的跳转、正在看哪一节在 packages/editor/e2e/webview.spec.ts。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/editor/outline.dart';
import 'package:sn_store/sn_store.dart';

import 'support/app_harness.dart';
import 'support/fake_editor.dart';
import 'support/fake_instance.dart';
import 'support/library_helpers.dart';

const headings = [
  {'id': 'h0', 'level': 2, 'text': '准备'},
  {'id': 'h1', 'level': 4, 'text': '行李'},
  {'id': 'h2', 'level': 2, 'text': ''},
];

/// 记下系统栏切到过的模式
List<String> trackSystemBars(WidgetTester tester) {
  final modes = <String>[];
  tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
    if (call.method == 'SystemChrome.setEnabledSystemUIMode') modes.add(call.arguments as String);
    return null;
  });
  addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
  return modes;
}

bool shown(String key) => find.byKey(Key(key)).evaluate().isNotEmpty;

void main() {
  test('缩进从这篇里最高的一级算起，中间跳级照实；不认识的项跳过', () {
    final items = outlineItemsOf([
      ...headings,
      {'id': 'x'},
      'y',
    ]);
    expect([for (final row in outlineRows(items)) (row.id, row.depth)], [('h0', 0), ('h1', 2), ('h2', 0)]);
    expect(outlineRows(outlineItemsOf(null)), isEmpty);
  });

  testWidgets('目录：没有标题时说明；点一项收起并跳过去；正在看的一项标出来；返回只收起目录', (tester) async {
    final editor = FakeEditorRuntime();
    await pumpLoggedIn(tester, editor: editor);
    await openWelcome(tester);
    await tapKey(tester, 'note-outline');
    expect(find.text('没有标题'), findsOneWidget);
    await tapKey(tester, 'outline-close');

    editor
      ..emit('outline', {'items': headings})
      ..emit('activeHeading', {'id': 'h1'});
    await tester.pumpAndSettle();
    await tapKey(tester, 'note-outline');
    expect(find.text('（空标题）'), findsOneWidget);
    expect(tester.getSemantics(find.text('行李')), isSemantics(isSelected: true));
    expect(tester.getSemantics(find.text('准备')), isSemantics(isSelected: false));
    await tapKey(tester, 'outline-h2');
    expect(shown('outline-sheet'), isFalse);
    expect(editor.jumps, ['h2']);

    await tapKey(tester, 'note-outline');
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(shown('outline-sheet'), isFalse);
    expect(shown('note-title'), isTrue, reason: '还在这篇笔记里');
    expect(editor.jumps, hasLength(1));
  });

  testWidgets('全屏阅读：藏起系统栏，只剩退出、标题、目录；返回先退出，再返回才离开笔记', (tester) async {
    final bars = trackSystemBars(tester);
    final editor = FakeEditorRuntime();
    await pumpLoggedIn(tester, editor: editor);
    await openWelcome(tester);
    final loads = editor.types().where((type) => type == 'setDocument').length;
    await tapKey(tester, 'note-reading');
    expect(bars.last, 'SystemUiMode.immersiveSticky');
    expect(editor.fullscreen, isTrue);
    expect(shown('reading-title'), isTrue);
    expect(shown('note-outline'), isTrue);
    for (final key in ['note-title', 'note-edit', 'note-more', 'note-share']) {
      expect(shown(key), isFalse, reason: key);
    }
    // 本来就是排好的阅读视图：不重新载入，滚动的位置不动
    expect(editor.types().where((type) => type == 'setDocument'), hasLength(loads));

    // 切走再回来，系统栏还藏着
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(bars.last, 'SystemUiMode.immersiveSticky');

    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(bars.last, 'SystemUiMode.edgeToEdge');
    expect(editor.fullscreen, isFalse);
    expect(shown('note-edit'), isTrue);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(shown('note-edit'), isFalse);
  });

  testWidgets('从编辑进全屏阅读：阅读层盖在编辑器上，编辑器不重新载入（撤销记录还在）；点过「全部加载」的带过去；退出后接着编辑', (tester) async {
    trackSystemBars(tester);
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    await openWelcome(tester);
    await tapKey(tester, 'note-edit');
    editor.emit('externalMedia', {'total': 1, 'pending': 1});
    await tester.pumpAndSettle();
    await tapKey(tester, 'external-media-load');
    editor.type('全屏之前写的');
    await tester.pump();
    final loads = editor.types().where((type) => type == 'setDocument').length;
    await tapKey(tester, 'note-reading');
    expect((editor.view, editor.covered), ('edit', true));
    expect(editor.types().where((type) => type != 'getDocument').last, 'loadExternalMedia');
    expect(shown('editor-toolbar'), isFalse);
    // 阅读时照常存
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect((await storeOf(h).contentById(syncNoteId))!.markdown, '全屏之前写的');

    await tapKey(tester, 'reading-close');
    expect((editor.view, editor.covered), ('edit', false));
    expect(shown('editor-toolbar'), isTrue);
    expect(editor.types().where((type) => type == 'setDocument'), hasLength(loads));
    editor.type('回来接着写');
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect((await storeOf(h).contentById(syncNoteId))!.markdown, '回来接着写');
  });

  testWidgets('全屏阅读时离开这一页，系统栏恢复', (tester) async {
    final bars = trackSystemBars(tester);
    final editor = FakeEditorRuntime();
    await pumpLoggedIn(tester, editor: editor);
    await openWelcome(tester);
    await tapKey(tester, 'note-reading');
    await tester.pumpWidget(const SizedBox());
    await tester.pumpAndSettle();
    expect(bars.last, 'SystemUiMode.edgeToEdge');
  });
}
