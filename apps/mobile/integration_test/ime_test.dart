// 中文输入法的 12 项清单（docs/17-testing.md 第 9 节），在模拟器上用真的输入法、真的 App 跑：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --port 8791 --out build/screens/ime -- \
//     flutter test integration_test/ime_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// 模拟器上的 Gboard 要加了「简体中文 拼音」并且当前就是拼音（securenote-m9 是这样设的）。tool/screens.py 看到 `SNHOST`
// 在电脑上按屏幕键盘上的键（tool/ime.py：键位从键盘窗口的无障碍树里按名字找）、长按、切换 Gboard 的「Inline composing」。
//
// 每一项都是在编辑器里用屏幕键盘打字，再从编辑器取出 Markdown 来核对（富文本取的是派生的 Markdown，另外核对文档结构）。
// 富文本、Markdown 两种编辑器各走一遍；Gboard 的「Inline composing」关、开各一遍（打开时拼音字母先作为组合中的文字写进
// 编辑器，编辑器的毛病多出在这里），做完恢复成原来的设置。
//
// 走一遍（每种编辑器、每种设置）：
// - 空笔记：拼音选字上屏；组合中退格再继续；组合中把拼音删光，不留字母；组合中按回车，字母原样上屏、不多出换行；
//   行首 # 加空格再输入中文，富文本变成标题；- 加空格、输入、回车续行；列表里连按两次回车退出，再中英混输；
//   长按选中一个词，点原生工具栏的「加粗」，加粗的正是选中的部分；
// - 长文：点屏幕下部（键盘弹出后会挡住的位置），键盘弹出后光标在可见范围里；在那里输入，字打在光标处；
//   Ctrl+End 到文末输入，字打在文末，光标仍在可见范围里；
// - 离开编辑页后，本地库里存的就是编辑器里最后的内容。
//
// 只跑一种编辑器：--dart-define=SN_IME_EDITORS=rich（或 markdown）；只跑一种设置：SN_IME_INLINE=off（或 on）。
// 换输入法：--dart-define=SN_IME_INLINE=keep 不碰 Gboard 的设置，SN_IME_TITLE=<键盘窗口标题里要有的字>（空字符串不查），
// SN_IME_LOOSE=true 时候选词只看上屏的是不是汉字（双拼、14 键的输入法选出来的字可能不同）。键盘的键在无障碍树里没有名字的
// 输入法给 tool/screens.py 加 --ime-keys <键位文件>，比如 M9 在真机上测过的第三方输入法（双拼 14 键）：
//   uv run --no-project python3.13 tool/screens.py --port 8791 --ime-keys tool/ime_keys/shuangpin14-1080x2400.json -- \
//     flutter test integration_test/ime_test.dart -d <真机> --dart-define=SN_BASE_URL=http://localhost:8791 \
//     --dart-define=SN_IME_INLINE=keep --dart-define=SN_IME_TITLE= --dart-define=SN_IME_LOOSE=true
import 'dart:convert';
import 'dart:io';
import 'dart:math';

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

import 'editor_test.dart' show password, removeInstance;

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const package = 'cc.maxsky.securenote';

/// both：关、开各一遍；off、on：只跑这一种；keep：不碰输入法的设置（不是 Gboard 时）
const inlineMode = String.fromEnvironment('SN_IME_INLINE', defaultValue: 'both');
const keyboardTitle = String.fromEnvironment('SN_IME_TITLE', defaultValue: '拼音');
const loose = bool.fromEnvironment('SN_IME_LOOSE');

/// 跑哪几种编辑器（逗号分隔），平时只改了其中一种时用
const editors = String.fromEnvironment('SN_IME_EDITORS', defaultValue: 'rich,markdown');

void log(String line) {
  // ignore: avoid_print
  print(line);
}

/// 等到条件成立，只用计时器等、不 pump（切到输入法的设置页时 App 不在前台）。帧策略是 fullyLive
Future<void> waitFor(
  Future<bool> Function() done, {
  required String what,
  Duration timeout = const Duration(seconds: 60),
}) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await Future<void>.delayed(const Duration(milliseconds: 250));
    if (await done()) return;
  }
  fail('timed out: $what');
}

/// 等到条件成立或者超时，返回最后一次的结果（不算失败，由调用的地方记下）
Future<bool> poll(Future<bool> Function() done, Duration timeout) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await Future<void>.delayed(const Duration(milliseconds: 250));
    if (await done()) return true;
  }
  return false;
}

/// 候选词的写法：严格时就是这个词（[strict] 是另给的写法，比如「完」也可能选成「万」）；宽松时只看是同样多个汉字
String word(String text, [String? strict]) =>
    loose ? '\\p{Script=Han}{${text.length}}' : (strict ?? RegExp.escape(text));

/// 一项检查的结果
class Check {
  Check(this.name, this.ok, this.detail);

  final String name;
  final bool ok;
  final String detail;
}

/// 把页面撑长的段落
final longParagraphs = [for (var i = 1; i <= 40; i++) '第 $i 段：这一段只是为了把页面撑长，键盘弹出来时光标要露在外面。'];

void main() {
  // 电脑上用 adb 做的长按、点按是设备上的真实触摸：集成测试的绑定默认只把测试代码合成的触摸交给 App，这里要打开
  IntegrationTestWidgetsFlutterBinding.ensureInitialized()
    ..framePolicy = LiveTestWidgetsFlutterBindingFramePolicy.fullyLive
    ..shouldPropagateDevicePointerEvents = true;

  testWidgets('中文输入法：拼音组合、Markdown 快捷输入、列表、长按加粗、键盘挡光标（富文本、Markdown）', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final temp = await getTemporaryDirectory();
    var queries = 0;

    /// 在电脑上用 adb 做一件事（tool/screens.py 的 host_query），等结果写回来
    Future<Map<String, Object?>> host(String query, [List<String> args = const []]) async {
      final name = 'q${++queries}';
      final file = File('${temp.path}/host/$name.json');
      log('SNHOST $package $name $query ${args.join(' ')}'.trimRight());
      await waitFor(() async => file.existsSync(), what: 'host $query (run the test through tool/screens.py)');
      final result = (jsonDecode(file.readAsStringSync()) as Map).cast<String, Object?>();
      file.deleteSync();
      if (result['error'] case final error?) fail('host $query: $error');
      return result;
    }

    Future<void> shot(String name) async {
      log('SNSHOT $name');
      await Future<void>.delayed(const Duration(seconds: 2));
    }

    Future<void> tapOn(Finder finder) async {
      await tester.tap(finder);
      await tester.pumpAndSettle();
    }

    // ---- 「Web」：每一遍用新的四篇笔记（空的富文本、空的 Markdown、长的富文本、长的 Markdown）
    final web = ApiClient(baseUrl: baseUrl);
    final params = await web.call((api) => api.auth.getAuthParams());
    final crypto = await sc.SnCrypto.init();
    final auth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
    web.token = (await web.call(
      (api) => api.auth.login(
        body: LoginRequest(loginAuth: auth, deviceName: 'ime_test (web)', client: ClientKind.app),
      ),
    )).token;
    var n = 0;
    final run = DateTime.now().millisecondsSinceEpoch % 100000;
    Future<Map<String, String>> prepare(String label) async {
      Map<String, Object?> rich(List<String> paragraphs) => {
        'format': 'rich',
        'doc': jsonEncode({
          'type': 'doc',
          'content': paragraphs.isEmpty
              ? [
                  {'type': 'paragraph'},
                ]
              : [
                  for (final text in paragraphs)
                    {
                      'type': 'paragraph',
                      'content': [
                        {'type': 'text', 'text': text},
                      ],
                    },
                ],
        }),
        'markdown': paragraphs.join('\n\n'),
        'excerpt': paragraphs.isEmpty ? '' : paragraphs.first,
        'schema_version': 1,
      };
      Map<String, Object?> markdown(List<String> paragraphs) => {
        'format': 'markdown',
        'markdown': paragraphs.join('\n\n'),
        'excerpt': paragraphs.isEmpty ? '' : paragraphs.first,
        'schema_version': 0,
      };
      final notes = <String, (String, Map<String, Object?>)>{
        'long-markdown': ('输入法 长 Markdown $label $run', markdown(longParagraphs)),
        'long-rich': ('输入法 长富文本 $label $run', rich(longParagraphs)),
        'empty-markdown': ('输入法 空 Markdown $label $run', markdown(const [])),
        'empty-rich': ('输入法 空富文本 $label $run', rich(const [])),
      };
      final ids = <String, String>{};
      for (final MapEntry(:key, value: (title, fields)) in notes.entries) {
        final id = uuidv7();
        final result = await web.pushMutations(SyncScope.normal, [
          {'mutation_id': 'ime-test-$run-${n++}', 'type': 'note.create', 'id': id, 'title': title, ...fields},
        ]);
        expect(result.results.single.status, MutationStatus.ok);
        ids[key] = id;
        ids['$key-title'] = title;
      }
      return ids;
    }

    // ---- App：连接、登录
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await waitFor(() async => find.byKey(const Key('login-password')).evaluate().isNotEmpty, what: 'login');
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tester.tap(find.byKey(const Key('login-submit')));
    await waitFor(() async => find.byType(LibraryPage).evaluate().isNotEmpty, what: 'library');
    await tester.pumpAndSettle();

    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    await waitFor(() async => container.read(editorEngineProvider) is! EditorWarming, what: 'webview warm');
    if (container.read(editorEngineProvider) case EditorUnavailable(:final info)) {
      fail('the system WebView is too old for the editor: ${info?.versionName}');
    }
    final runtime = (container.read(editorEngineProvider) as EditorReady).runtime as WebEditorRuntime;
    final db = (await container.read(currentStoreProvider.future))!;

    /// 页面里执行一段脚本，结果是 JSON 字符串时解出来（Android 上字符串的结果带着引号）
    Future<Object?> js(String script) async {
      var result = await runtime.controller.runJavaScriptReturningResult(script);
      if (result is String && result.startsWith('"')) result = jsonDecode(result);
      if (result is String && (result.startsWith('{') || result == 'null')) result = jsonDecode(result);
      return result;
    }

    Future<bool> exists(String selector) async =>
        await js('document.querySelector(${jsonEncode(selector)}) !== null') == true;

    Future<Map<String, Object?>> snapshot() async =>
        ((await runtime.request('getDocument')) as Map).cast<String, Object?>();

    final webView = find.byKey(const Key('note-webview'));
    bool keyboardUp() => tester.view.viewInsets.bottom > 0;

    /// 打开笔记、点「编辑」，等编辑器可以输入
    Future<void> openEditor(String title, String kind) async {
      await waitFor(() async => find.text(title).evaluate().isNotEmpty, what: 'note $title in the list');
      await tapOn(find.text(title));
      await waitFor(() => exists('.sn-host.is-viewer'), what: 'viewer');
      await tapOn(find.byKey(const Key('note-edit')));
      await waitFor(
        () => exists(
          kind == 'rich' ? '.sn-host.is-rich .ProseMirror[contenteditable="true"]' : '.sn-host.is-markdown .cm-content',
        ),
        what: 'editor',
      );
    }

    /// 「完成」，等本地库里存的和编辑器里最后的内容一样，回到列表
    Future<void> leaveEditor(String id, String last) async {
      await tapOn(find.byKey(const Key('note-done')));
      await waitFor(() => exists('.sn-host.is-viewer'), what: 'back to viewer');
      await waitFor(
        () async => (await db.contentById(id))?.markdown == last,
        what: 'saved locally',
        timeout: const Duration(seconds: 15),
      );
      await tapOn(find.byType(CupertinoNavigationBarBackButton).last);
    }

    /// 光标在不在可见范围里：网页里光标的位置在窗口之内，WebView 的下沿在键盘之上
    Future<(bool, String)> caretVisible() async {
      final caret = await js('''(() => {
        const root = document.querySelector('.sn-host .ProseMirror, .sn-host .cm-editor');
        if (!root || !root.contains(document.activeElement)) return JSON.stringify({ focused: false });
        let rect = null;
        const sel = getSelection();
        if (sel && sel.rangeCount && root.contains(sel.focusNode)) {
          const range = sel.getRangeAt(0).cloneRange();
          range.collapse(false);
          rect = range.getBoundingClientRect();
          if (!rect.height) {
            const node = sel.focusNode;
            const el = node instanceof Element ? node : node.parentElement;
            rect = el ? el.getBoundingClientRect() : null;
          }
        }
        if (!rect || !rect.height) {
          const cursor = root.querySelector('.cm-cursor');
          rect = cursor ? cursor.getBoundingClientRect() : null;
        }
        if (!rect) return JSON.stringify({ focused: true });
        return JSON.stringify({ focused: true, top: rect.top, bottom: rect.bottom, innerHeight: innerHeight });
      })()''');
      final c = (caret as Map).cast<String, Object?>();
      final size = tester.view.physicalSize / tester.view.devicePixelRatio;
      final keyboardTop = size.height - tester.view.viewInsets.bottom / tester.view.devicePixelRatio;
      final webViewBottom = tester.getBottomLeft(webView).dy;
      final top = (c['top'] as num?)?.toDouble();
      final bottom = (c['bottom'] as num?)?.toDouble();
      final height = (c['innerHeight'] as num?)?.toDouble();
      final ok =
          keyboardUp() &&
          top != null &&
          bottom != null &&
          height != null &&
          top >= 0 &&
          bottom <= height &&
          webViewBottom <= keyboardTop + 1;
      return (ok, '$caret webViewBottom=${webViewBottom.round()} keyboardTop=${keyboardTop.round()}');
    }

    final checks = <Check>[];
    void record(String name, bool ok, String detail) {
      checks.add(Check(name, ok, detail));
      log('${ok ? 'PASS' : 'FAIL'} $name: $detail');
    }

    /// 按键，然后等编辑器里的 Markdown 符合 [pattern] 并且停了 0.8 秒不再变（Inline composing 打开时组合中的拼音也在里面）
    Future<String> step(
      String name,
      List<String> keys,
      String pattern, {
      bool Function(Map<String, Object?>)? also,
      String? around,
    }) async {
      await host('ime-keys', keys);
      final expected = RegExp(pattern, unicode: true);
      var last = '';
      var since = DateTime.now();
      Map<String, Object?> doc = const {};
      final deadline = DateTime.now().add(const Duration(seconds: 8));
      while (DateTime.now().isBefore(deadline)) {
        await Future<void>.delayed(const Duration(milliseconds: 250));
        doc = await snapshot();
        final markdown = doc['markdown'] as String;
        if (markdown != last) {
          last = markdown;
          since = DateTime.now();
        } else if (expected.hasMatch(markdown) &&
            DateTime.now().difference(since) >= const Duration(milliseconds: 800)) {
          break;
        }
      }
      final ok = expected.hasMatch(last) && (also?.call(doc) ?? true);
      // 长文只打出匹配处（或者 [around] 处）前后的一段
      var shown = last;
      if (last.length > 160) {
        final match = RegExp(around ?? pattern, unicode: true).firstMatch(last);
        final at = match == null ? last.length - 60 : match.start;
        final end = match == null ? last.length : match.end;
        shown = '…${last.substring(max(0, at - 40), min(last.length, end + 40))}…';
      }
      record(name, ok, jsonEncode(shown));
      return last;
    }

    /// 富文本的文档里有没有这种节点
    bool hasNode(Map<String, Object?> snap, String type) => jsonEncode(snap['doc']).contains('"type":"$type"');

    /// 一种编辑器的 12 项
    Future<void> checklist(String kind, String label, Map<String, String> notes) async {
      final tag = '$kind-$label';
      final rich = kind == 'rich';
      // ---- 一、空笔记：逐项输入
      await openEditor(notes['empty-$kind-title']!, kind);
      await tester.tapAt(tester.getTopLeft(webView) + const Offset(200, 40));
      await waitFor(() async => keyboardUp(), what: 'keyboard ($tag)', timeout: const Duration(seconds: 15));
      await Future<void>.delayed(const Duration(milliseconds: 800));
      final keyboard = await host('ime-keyboard');
      log('keyboard ($tag): $keyboard');
      if (keyboardTitle.isNotEmpty && keyboard['fixed'] != true) {
        expect('${keyboard['title']}', contains(keyboardTitle), reason: 'switch the keyboard to Pinyin first');
      }
      final p1 = word('中文');
      final p2 = '$p1${word('输入')}';
      final p3 = '$p2${word('完', '[完万]')}';
      await step('拼音选字上屏', ['p:zhongwen', 'SPACE'], '^$p1\$');
      await step('组合中退格再继续', ['p:shuru', 'DEL', 'DEL', 'p:ru', 'SPACE'], '^$p2\$');
      await step('组合中把拼音删光，不留字母', ['p:ceshi', 'd:ceshi', 'p:wan', 'SPACE'], '^$p3\$');
      await step('组合中按回车：字母原样上屏，不多出换行', ['p:hello', 'ENTER'], "^$p3[A-Za-z']+\$");
      await step(
        '行首 # 加空格再输入中文',
        ['ENTER', 'SYM', '#', 'ABC', 'SPACE', 'p:biaoti', 'SPACE'],
        '\n# ${word('标题')}\$',
        also: rich ? (doc) => hasNode(doc, 'heading') : null,
      );
      await step(
        '列表：- 加空格、输入、回车续行',
        ['ENTER', 'SYM', '-', 'ABC', 'SPACE', 'p:diyixiang', 'SPACE', 'ENTER', 'p:dierxiang', 'SPACE'],
        '\n[-*] ${word('第一项')}\n[-*] ${word('第二项')}\$',
        also: rich ? (doc) => hasNode(doc, 'bulletList') : null,
      );
      await step('列表里连按两次回车退出，再中英混输', [
        'ENTER',
        'ENTER',
        'p:zhongwen',
        'SPACE',
        'p:english',
        'ENTER',
        'p:hunpai',
        'SPACE',
      ], "[-*] ${word('第二项')}\n\n?${word('中文')}[A-Za-z']+${word('混排')}\$");

      // 长按列表第二项中间的字（Chromium 按词选，可能只选中一个字），点原生工具栏的「加粗」
      final rect = await js(r'''(() => {
        const root = document.querySelector('.sn-host .ProseMirror, .sn-host .cm-content');
        const item =
          root.querySelectorAll('li')[1] ??
          [...root.querySelectorAll('.cm-line')].filter((line) => /^[-*] /.test(line.textContent))[1];
        if (!item) return 'null';
        const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const han = /[一-鿿]+/.exec(node.data);
          if (!han) continue;
          const at = han.index + Math.floor(han[0].length / 2);
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + 1);
          const r = range.getBoundingClientRect();
          return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2, dpr: devicePixelRatio, item: han[0] });
        }
        return 'null';
      })()''');
      if (rect case final Map<Object?, Object?> r) {
        final dpr = tester.view.devicePixelRatio;
        final origin = tester.getTopLeft(webView);
        final x = (origin.dx * dpr + (r['x']! as num) * (r['dpr']! as num)).round();
        final y = (origin.dy * dpr + (r['y']! as num) * (r['dpr']! as num)).round();
        await host('long-press', ['$x', '$y']);
        await shot('ime-$tag-selected');
        await tester.tap(find.byKey(const Key('tool-bold')));
        await tester.pump(const Duration(milliseconds: 600));
        final bold = RegExp(r'\*\*(\p{Script=Han}+)\*\*', unicode: true);
        await poll(() async => bold.hasMatch((await snapshot())['markdown'] as String), const Duration(seconds: 5));
        final markdown = (await snapshot())['markdown'] as String;
        final part = bold.firstMatch(markdown)?.group(1);
        record(
          '长按选中后点「加粗」：加粗的正是选中的部分',
          part != null && '${r['item']}'.contains(part),
          '${jsonEncode(markdown)} (long press at $x,$y on ${r['item']})',
        );
      } else {
        record('长按选中后点「加粗」：加粗的正是选中的部分', false, 'no second list item in the editor');
      }
      await shot('ime-$tag-typed');
      await leaveEditor(notes['empty-$kind']!, (await snapshot())['markdown'] as String);

      // ---- 二、长文：点屏幕下部（键盘弹出后会挡住的位置）
      await openEditor(notes['long-$kind-title']!, kind);
      final dpr = tester.view.devicePixelRatio;
      final box = tester.getRect(webView);
      await host('tap', ['${(box.center.dx * dpr).round()}', '${((box.top + box.height * 0.8) * dpr).round()}']);
      await waitFor(() async => keyboardUp(), what: 'keyboard (long $tag)', timeout: const Duration(seconds: 15));
      await Future<void>.delayed(const Duration(milliseconds: 2500));
      await host('ime-keyboard');
      final (shown, where) = await caretVisible();
      record('键盘弹出后光标在可见范围里', shown, where);
      await shot('ime-$tag-caret');
      await step(
        '长文中间输入：字打在光标处',
        ['p:charu', 'SPACE'],
        '^[\\s\\S]{20,}${word('插入')}[\\s\\S]{20,}\$',
        around: word('插入'),
      );
      // Ctrl+End 把光标移到文末（两种编辑器都认），再输入
      await host('combo', ['113', '123']);
      final last = await step('长文末尾输入：字打在文末', ['p:jieshu', 'SPACE'], '${word('结束', '(结束|接触)')}\$');
      await Future<void>.delayed(const Duration(seconds: 1));
      final (atEnd, endWhere) = await caretVisible();
      record('文末输入时光标在可见范围里', atEnd, endWhere);
      await shot('ime-$tag-end');
      await leaveEditor(notes['long-$kind']!, last);
    }

    final passes = switch (inlineMode) {
      'both' => ['off', 'on'],
      'keep' => ['keep'],
      final mode => [mode],
    };
    bool? inlineBefore;
    try {
      for (final pass in passes) {
        if (pass != 'keep') {
          final toggled = await host('ime-inline', [pass]);
          inlineBefore ??= toggled['before'] as bool?;
          await waitFor(
            () async => WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed,
            what: 'back from the keyboard settings',
          );
          await tester.pumpAndSettle();
        }
        final notes = await prepare(pass);
        await container.read(syncControllerProvider.notifier).syncNow();
        for (final kind in editors.split(',')) {
          final before = checks.length;
          log('---- $kind, Inline composing $pass');
          await checklist(kind, pass, notes);
          final failed = checks.skip(before).where((check) => !check.ok).length;
          log('---- $kind, Inline composing $pass: ${checks.length - before - failed} passed, $failed failed');
        }
      }
    } finally {
      if (inlineBefore case final before?) await host('ime-inline', [before ? 'on' : 'off']);
    }

    log('SUMMARY');
    for (final check in checks) {
      log('  ${check.ok ? 'PASS' : 'FAIL'} ${check.name}');
    }
    expect(checks.where((check) => !check.ok).map((check) => '${check.name}: ${check.detail}'), isEmpty);

    await tester.pumpAndSettle();
    await removeInstance(tester);
    web.close();
  });
}
