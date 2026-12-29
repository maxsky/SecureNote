// D46 在 App 这一边的界面截图（2026-12-15 跟上 Web 的几项、登录失效后留 7 天、私密笔记本断网时不能整理）：
// 设置里的「编辑」、编辑区的底部留白（富文本 50、90、10、关，Markdown 关、50、90；键盘弹出后富文本关和 50、Markdown 50，
// 每张打印一行 SNMEASURE：可见高度、下内边距、最后一行的位置）、还没输入的新笔记、普通区断网新建（浅色、深色）和连上后、
// 私密笔记本断网（只读（浅色、深色）、新建的说明、不能新建、不能整理）、登录失效（保留到某时、登录页的说明、满 7 天清掉以后）。
// 切深浅色时打印 SNTHEME 并核对编辑页的主题跟上了（SNNIGHT 由 tool/screens.py 切系统的深色模式）。
// 对本机起的全新实例跑，经 tool/screens.py（要 --port，SNNET 断网、联网）：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791 --auth-limit 60
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --port 8791 --out build/screens/d46 -- \
//     flutter test integration_test/d46_screens_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// 登录失效是直接调 Instances.markNeedsLogin 做出来的（服务端的会话其实还有效，只为看样子）；满 7 天的那张在测试里把
// 失效的时间放到 8 天前，再调 purgeLapsed（和启动、回到前台时一样）。结束时移除实例。
import 'dart:convert';

import 'package:clock/clock.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:securenote/core/editor/editor_runtime.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
import 'package:securenote/domain/instances/instances_controller.dart';
import 'package:securenote/domain/library/library_actions.dart';
import 'package:securenote/domain/library/space.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/domain/vault/vault_setup.dart' show recoveryKeyGroupCount;
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_store/sn_store.dart';

import 'support/vault_entry.dart';
import 'support/settings_nav.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');

/// 和 tool/test-instance.ts 的 TEST_PASSWORD 一致
const password = 'correct horse battery staple 中文口令';
const vaultPassword = 'Vault-Secret-2026!';

void log(String line) {
  // ignore: avoid_print
  print(line);
}

Future<void> pumpUntil(WidgetTester tester, bool Function() done, {int seconds = 90}) async {
  final deadline = DateTime.now().add(Duration(seconds: seconds));
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 200));
    if (done()) return;
  }
  fail('timed out');
}

Future<void> pumpFor(WidgetTester tester, Duration duration) async {
  final end = DateTime.now().add(duration);
  while (DateTime.now().isBefore(end)) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

bool shown(String key) => find.byKey(Key(key)).evaluate().isNotEmpty;
bool showsText(String text) => find.textContaining(text).evaluate().isNotEmpty;

Future<void> shot(WidgetTester tester, String name) async {
  await tester.pumpAndSettle();
  log('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

/// 提示条只停 2 秒：出来以后马上截，不等动画全停
Future<void> toastShot(WidgetTester tester, String text, String name) async {
  await pumpUntil(tester, () => showsText(text), seconds: 20);
  await pumpFor(tester, const Duration(milliseconds: 350));
  log('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
  await tester.pumpAndSettle();
}

Future<void> net(WidgetTester tester, bool online) async {
  log('SNNET ${online ? 'online' : 'offline'}');
  await Future<void>.delayed(const Duration(seconds: 2));
}

Future<void> tap(WidgetTester tester, String key) async {
  await tester.tap(find.byKey(Key(key)));
  await tester.pumpAndSettle();
}

Future<void> back(WidgetTester tester) async {
  await tester.tap(find.byType(CupertinoNavigationBarBackButton).last);
  await tester.pumpAndSettle();
}

NoteBody markdown(String text) =>
    NoteBody(format: 'markdown', markdown: text, excerpt: text.split('\n').first, schemaVersion: 0);

NoteBody rich(List<String> lines) => NoteBody(
  format: 'rich',
  doc: jsonEncode({
    'type': 'doc',
    'content': [
      for (final line in lines)
        {
          'type': 'paragraph',
          'content': [
            {'type': 'text', 'text': line},
          ],
        },
    ],
  }),
  markdown: lines.join('\n\n'),
  excerpt: lines.first,
  schemaVersion: 3,
);

const packing = [
  '下周三出发，周日回来。出门前把这张单子过一遍。',
  '证件：身份证、护照（有效期到 2031 年）、驾照。',
  '充电器、充电宝、转换插头（那边是 Type G）。',
  '两件长袖、一件外套，那边早晚凉。',
  '雨伞放进背包侧袋。',
  '常用药：感冒药、创可贴、晕车贴。',
  '洗漱包：牙刷、牙膏、小瓶装的洗发水。',
  '耳机、Kindle，路上看完那本没读完的。',
  '出门前：关燃气、关窗、倒垃圾。',
  '冰箱里的牛奶周二之前喝完。',
  '给花浇一次透水，请楼下邻居周五再浇一次。',
  '打印酒店的预订确认单，手机里也存一份。',
  '换一点现金，零钱放在外套口袋里。',
  '机场大巴 6:40 那班，提前十分钟到站。',
  '值机后把登机牌截图发到家里群里。',
  '回来那天的晚饭：楼下那家面馆。',
  '回来后：洗衣服、整理照片、报销单交给财务。',
  '下个月的出差：先问清楚要不要带样机。',
  '护照的复印件放一份在行李箱的夹层里。',
  '路上的发票按日期夹好，回来一起贴。',
  '拍一张停车位的照片，回来不用找。',
];

const meetingNotes = '''# 周会记录 12-15

## 本周进展

- 登录页的文案改完了，等设计确认
- 导出功能的接口定了，下周开始写
- 修了两个同步的问题：断网时的重试间隔、冲突副本的标题

## 下周计划

1. 导入：先做最常见的两种格式
2. 换手机：新手机显示二维码，旧手机扫
3. 恢复：输入恢复密钥找回

## 风险

- 安卓 10 上的指纹解锁还要再测一遍
- 文档里的截图要换成新版的

## 待定

- 回收站默认留几天
- 设置里要不要分组显示

## 备注

下次周会改到周四下午三点，会议室还是 3 号。
''';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('D46 在 App 这一边的各页', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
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
    final sync = container.read(syncControllerProvider.notifier);
    final normalActions = container.read(libraryActionsProvider(Space.normal));

    // 普通区的两篇长笔记：富文本、Markdown
    final normal = await normalActions.writer();
    final travel = await normal.createNote(title: '出差前的清单', body: rich(packing));
    final meeting = await normal.createNote(title: '周会记录', body: markdown(meetingNotes));
    await normal.createNote(title: '书单', body: markdown('《置身事内》\n《长安的荔枝》\n《人类简史》'));
    await sync.syncNow();
    await pumpUntil(tester, () => shown('note-$travel') && shown('note-$meeting'));

    // ---------------------------------------------------------------- 设置 · 偏好里的「编辑」
    await openSettings(tester, 'preferences');
    final settingsList = find.byType(CustomScrollView).last;
    await tester.dragUntilVisible(find.byKey(const Key('settings-end-space')), settingsList, const Offset(0, -200));
    await tester.pumpAndSettle();
    // 把「编辑」这一组摆到屏幕中间偏上
    await Scrollable.ensureVisible(tester.element(find.byKey(const Key('settings-end-space'))), alignment: 0.35);
    await tester.pumpAndSettle();
    await shot(tester, 'd46-01-settings-editor');
    await tap(tester, 'settings-end-space-percent');
    await shot(tester, 'd46-02-end-space-sheet');
    await tester.tap(find.text('取消').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('settings-end-space')));
    await pumpUntil(tester, () => !shown('settings-end-space-percent'));
    await shot(tester, 'd46-03-settings-editor-off');
    await tester.tap(find.byKey(const Key('settings-end-space')));
    await pumpUntil(tester, () => shown('settings-end-space-percent'));
    await tap(tester, 'tab-notes');

    // ---------------------------------------------------------------- 编辑区的底部留白
    WebEditorRuntime runtime() => (container.read(editorEngineProvider) as EditorReady).runtime as WebEditorRuntime;
    // 收起键盘，滚到最后
    Future<void> toEnd() async {
      await pumpFor(tester, const Duration(milliseconds: 600));
      await runtime().controller.runJavaScript(
        "document.activeElement && document.activeElement.blur();"
        "for (const el of document.querySelectorAll('.sn-host.is-rich, .cm-scroller, .sn-md-preview')) "
        "el.scrollTop = el.scrollHeight;",
      );
      await pumpFor(tester, const Duration(milliseconds: 800));
    }

    Future<void> endSpace({bool? enabled, int? percent}) async {
      await normalActions.updateEndSpace(enabled: enabled, percent: percent);
      await toEnd();
    }

    // 量一下留白（打印 SNMEASURE，不截图）：可见高度、正文的下内边距、滚到最后时最后一行的下沿离可见区域顶边多远。
    // 富文本以 #editor 为容器，Markdown 的源码以 .sn-md 为容器（page.css、编辑器包的 editor.css）
    Future<void> measure(String name) async {
      final result = await runtime().controller.runJavaScriptReturningResult('''(() => {
        const rich = document.querySelector('.sn-host.is-rich');
        const scroller = rich || document.querySelector('.cm-scroller');
        const container = rich ? document.querySelector('#editor') : document.querySelector('.sn-md');
        const content = rich ? rich.querySelector('.ProseMirror') : document.querySelector('.cm-content');
        const blocks = rich ? content.children : document.querySelectorAll('.cm-line');
        const last = blocks[blocks.length - 1];
        const top = scroller.getBoundingClientRect().top;
        return {
          ratio: getComputedStyle(document.documentElement).getPropertyValue('--sn-end-space').trim() || '0',
          container: Math.round(container.getBoundingClientRect().height),
          visible: Math.round(scroller.clientHeight),
          pad: Math.round(parseFloat(getComputedStyle(content).paddingBottom)),
          lastBottom: Math.round(last.getBoundingClientRect().bottom - top),
          atEnd: Math.abs(scroller.scrollTop + scroller.clientHeight - scroller.scrollHeight) < 2,
        };
      })()''');
      log('SNMEASURE $name $result keyboard=${tester.view.viewInsets.bottom / tester.view.devicePixelRatio}');
    }

    // 点最后一行的末尾弹出键盘（和人一样点正文），再滚到最后（不收起键盘）
    Future<void> keyboardAtEnd() async {
      Future<void> scrollToEnd() => runtime().controller.runJavaScript(
        "for (const el of document.querySelectorAll('.sn-host.is-rich, .cm-scroller')) el.scrollTop = el.scrollHeight;",
      );
      await scrollToEnd();
      await pumpFor(tester, const Duration(milliseconds: 800));
      final caret = await runtime().controller.runJavaScriptReturningResult('''(() => {
        const rich = document.querySelector('.sn-host.is-rich .ProseMirror');
        const blocks = rich ? rich.children : document.querySelectorAll('.cm-line');
        const range = document.createRange();
        range.selectNodeContents(blocks[blocks.length - 1]);
        const rects = range.getClientRects();
        const last = rects[rects.length - 1];
        return { x: Math.min(last.right + 2, window.innerWidth - 8), y: last.top + last.height / 2 };
      })()''');
      final at = jsonDecode('$caret') as Map<String, Object?>;
      await tester.tapAt(
        tester.getTopLeft(find.byKey(const Key('note-webview'))) +
            Offset((at['x'] as num).toDouble(), (at['y'] as num).toDouble()),
      );
      await pumpUntil(tester, () => tester.view.viewInsets.bottom > 0, seconds: 15);
      await pumpFor(tester, const Duration(milliseconds: 1500));
      await scrollToEnd();
      await pumpFor(tester, const Duration(milliseconds: 800));
    }

    // 切换系统的明暗，编辑页要跟上（打印 SNTHEME：页面的主题、底色，编辑器的字色）。
    // 模拟器上 WebView 偶尔过几秒才重画（截到过 DOM 已是深色、画面还是白的），探针之后再截
    Future<void> night(bool on) async {
      log('SNNIGHT ${on ? 'yes' : 'no'}');
      await Future<void>.delayed(const Duration(seconds: 3));
      await pumpFor(tester, const Duration(seconds: 1));
      final probe = await runtime().controller.runJavaScriptReturningResult('''(() => {
        const host = document.querySelector('.sn-host');
        const text = document.querySelector('.ProseMirror, .cm-content');
        return {
          theme: document.documentElement.dataset.theme || '',
          body: getComputedStyle(document.body).backgroundColor,
          host: host ? host.className + ' ' + getComputedStyle(host).backgroundColor : '',
          text: text ? getComputedStyle(text).color : '',
        };
      })()''');
      log('SNTHEME ${on ? 'dark' : 'light'} $probe');
      expect('$probe', contains('"theme":"${on ? 'dark' : 'light'}"'));
    }

    Future<void> openForEdit(String id) async {
      await tap(tester, 'note-$id');
      await pumpUntil(tester, () => shown('note-edit'));
      await pumpFor(tester, const Duration(seconds: 2));
      await tap(tester, 'note-edit');
      await pumpFor(tester, const Duration(seconds: 2));
    }

    await openForEdit(travel);
    await toEnd();
    await measure('rich-50');
    await shot(tester, 'd46-04-rich-50');
    await endSpace(percent: 90);
    await measure('rich-90');
    await shot(tester, 'd46-05-rich-90');
    await endSpace(percent: 10);
    await measure('rich-10');
    await shot(tester, 'd46-05b-rich-10');
    await endSpace(enabled: false);
    await measure('rich-off');
    await shot(tester, 'd46-06-rich-off');
    // 键盘弹出后：留白按键盘上面剩下的高度算
    await keyboardAtEnd();
    await measure('rich-off-keyboard');
    await shot(tester, 'd46-06b-rich-off-keyboard');
    await normalActions.updateEndSpace(enabled: true, percent: 50);
    await pumpFor(tester, const Duration(milliseconds: 800));
    await keyboardAtEnd();
    await measure('rich-50-keyboard');
    await shot(tester, 'd46-06c-rich-50-keyboard');
    await normalActions.updateEndSpace(enabled: false);
    await tap(tester, 'note-done');
    await back(tester);

    await openForEdit(meeting);
    await toEnd();
    await measure('markdown-off');
    await shot(tester, 'd46-07-markdown-off');
    await endSpace(enabled: true, percent: 50);
    await measure('markdown-50');
    await shot(tester, 'd46-08-markdown-50');
    await endSpace(percent: 90);
    await measure('markdown-90');
    await shot(tester, 'd46-09-markdown-90');
    await normalActions.updateEndSpace(percent: 50);
    await pumpFor(tester, const Duration(milliseconds: 800));
    await keyboardAtEnd();
    await measure('markdown-50-keyboard');
    await shot(tester, 'd46-09b-markdown-50-keyboard');
    await tap(tester, 'note-done');
    await back(tester);

    // ---------------------------------------------------------------- 还没输入的新笔记：没有保存状态、没有「更多」
    await tap(tester, 'library-new-note');
    await pumpUntil(tester, () => shown('note-title'));
    await pumpFor(tester, const Duration(seconds: 2));
    await shot(tester, 'd46-10-new-blank');
    await back(tester);

    // ---------------------------------------------------------------- 普通区断网新建：先存在手机上
    await net(tester, false);
    await tap(tester, 'library-new-note');
    await pumpUntil(tester, () => shown('note-title'));
    await pumpFor(tester, const Duration(seconds: 1));
    await tester.enterText(find.byKey(const Key('note-title')), '地铁上想到的');
    await sync.syncNow();
    await pumpUntil(tester, () => shown('note-unsent'), seconds: 60);
    await shot(tester, 'd46-11-offline-new-note');
    await night(true);
    await shot(tester, 'd46-11d-offline-new-note-dark');
    await night(false);
    await back(tester);
    bool unsentRow() => find
        .byWidgetPredicate(
          (w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('note-unsent-'),
        )
        .evaluate()
        .isNotEmpty;
    await pumpUntil(tester, unsentRow);
    await shot(tester, 'd46-12-offline-list');
    await net(tester, true);
    // 刚恢复转发时第一次同步可能还连不上（同步中标签先消失，失败后又回来）：等到同步成功、标签没了再截
    final online = DateTime.now().add(const Duration(seconds: 60));
    bool settledOnline() {
      final view = container.read(syncControllerProvider);
      return !view.syncing && view.status != SyncStatus.offline && !unsentRow();
    }

    while (!settledOnline()) {
      if (DateTime.now().isAfter(online)) fail('still offline after reconnecting');
      await sync.syncNow();
      await pumpFor(tester, const Duration(seconds: 1));
    }
    await shot(tester, 'd46-12b-online-list');

    // ---------------------------------------------------------------- 私密笔记本：先创建
    await openVault(tester);
    await pumpUntil(tester, () => shown('vault-create-step-1'));
    await tester.enterText(find.byKey(const Key('vault-new-password')), vaultPassword);
    await tester.enterText(find.byKey(const Key('vault-new-password-confirm')), vaultPassword);
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.tap(find.byKey(const Key('vault-create-next')));
    await pumpUntil(tester, () => shown('vault-create-step-2'));
    // 显示的各组（按列排、带序号，不带短横线）
    final groups = [
      for (var i = 0; i < recoveryKeyGroupCount; i++)
        tester.widget<Text>(find.byKey(Key('recovery-key-group-$i'))).data!,
    ];
    await tap(tester, 'recovery-saved');
    await tap(tester, 'vault-create-to-confirm');
    final fields = find.byWidgetPredicate(
      (widget) =>
          widget.key is ValueKey<String> && (widget.key! as ValueKey<String>).value.startsWith('recovery-group-'),
    );
    for (final element in fields.evaluate().toList()) {
      final key = element.widget.key! as ValueKey<String>;
      final index = int.parse(key.value.substring('recovery-group-'.length));
      await tester.enterText(find.byKey(key), groups[index]);
    }
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.tap(find.byKey(const Key('vault-create-finish')));
    await pumpUntil(tester, () => shown('reauth-dialog') || shown('vault-banner'));
    if (shown('reauth-dialog')) {
      await tester.enterText(find.byKey(const Key('reauth-password')), password);
      await tap(tester, 'reauth-submit');
      await pumpUntil(tester, () => shown('vault-banner'));
    }
    final vault = await container.read(libraryActionsProvider(Space.vault)).writer();
    final diary = await vault.createFolder(name: '日记');
    final checkup = await vault.createNote(
      folderId: diary,
      title: '体检报告 2026',
      body: markdown('血压、血糖都正常。下次复查是明年三月。\n\n- 身高 175\n- 体重 68'),
    );
    final passport = await vault.createNote(title: '护照', body: markdown('有效期到 2031 年。复印件在抽屉里。'));
    await vault.createNote(title: '家里的 Wi-Fi', body: markdown('客厅的路由器背面有初始密码。'));
    await sync.syncNow();
    await pumpUntil(tester, () => shown('note-$passport'));

    // 打开着的私密笔记：断网后只读，顶上说明；联网后恢复
    await tap(tester, 'folder-$diary');
    await openForEdit(checkup);
    await net(tester, false);
    await sync.syncNow();
    await pumpUntil(tester, () => shown('note-vault-offline'), seconds: 60);
    // 顶上多了说明、工具栏收起，WebView 改了尺寸要一会儿才重画（刚变的那一下正文是白的）：等它画好再截
    await pumpFor(tester, const Duration(seconds: 2));
    await shot(tester, 'd46-13-vault-note-offline');
    await night(true);
    await shot(tester, 'd46-13d-vault-note-offline-dark');
    await night(false);
    await net(tester, true);
    await sync.syncNow();
    await pumpUntil(tester, () => !shown('note-vault-offline'), seconds: 60);
    // 说明收起、工具栏出来，WebView 又改了尺寸：模拟器上过一两秒才重画（等 1 秒截到过空白），多等一会儿
    await pumpFor(tester, const Duration(seconds: 3));
    await shot(tester, 'd46-14-vault-note-back-online');
    await tap(tester, 'note-done');
    await back(tester);
    await back(tester);

    // 新建的私密笔记：打开时连得上，写的时候断了。说明离开之前连不上就没了；离开时提示没留下
    await tap(tester, 'library-new-note');
    await pumpUntil(tester, () => shown('note-title'));
    await pumpFor(tester, const Duration(seconds: 1));
    await net(tester, false);
    await tester.enterText(find.byKey(const Key('note-title')), '还没想好的标题');
    await sync.syncNow();
    await pumpUntil(tester, () => shown('note-vault-offline'), seconds: 60);
    await shot(tester, 'd46-15-vault-new-offline');
    await tester.tap(find.byType(CupertinoNavigationBarBackButton).last);
    await toastShot(tester, '新笔记保存失败，内容没有保留。', 'd46-16-vault-new-lost');

    // 断网时不能新建、不能整理
    await tester.tap(find.byKey(const Key('library-new-note')));
    await toastShot(tester, '连接服务器失败，不能新建私密笔记。', 'd46-17-vault-new-blocked');
    await tester.drag(find.byKey(Key('note-$passport')), const Offset(-400, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('置顶'));
    await toastShot(tester, '连接服务器失败，私密笔记本暂时只读。', 'd46-18-vault-pin-blocked');
    await net(tester, true);
    await sync.syncNow();

    // ---------------------------------------------------------------- 登录失效：本机的笔记留 7 天
    await tap(tester, 'tab-notes');
    final instances = container.read(instancesProvider.notifier);
    final instanceId = container.read(instancesProvider).current!.id;
    await instances.markNeedsLogin(instanceId);
    // 失效以后在手机上改的：不同步，留到重新登录
    await normal.updateNote(travel, title: '出差前的清单（改）');
    await normal.createNote(title: '失效以后写的', body: markdown('重新登录以后会传上去。'));
    await pumpUntil(tester, () => shown('home-needs-login'));
    await shot(tester, 'd46-19-home-lapsed');
    await tap(tester, 'home-needs-login');
    await pumpUntil(tester, () => shown('login-kept'));
    await shot(tester, 'd46-20-login-kept');
    await tester.enterText(find.byKey(const Key('login-password')), password);
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.tap(find.byKey(const Key('login-submit')));
    await pumpUntil(tester, () => find.byType(LibraryPage).evaluate().isNotEmpty && !shown('home-needs-login'));
    await sync.syncNow();

    // 满 7 天还没登录：启动、回到前台时清掉本机的库，首页改说已经清掉
    await withClock(
      Clock.fixed(DateTime.now().subtract(const Duration(days: 8))),
      () => instances.markNeedsLogin(instanceId),
    );
    await instances.purgeLapsed();
    await pumpUntil(tester, () => showsText('本机笔记已清除'));
    await pumpFor(tester, const Duration(seconds: 1));
    await shot(tester, 'd46-21-home-cleared');
    await tap(tester, 'home-needs-login');
    await pumpUntil(tester, () => shown('login-password'));
    await tester.enterText(find.byKey(const Key('login-password')), password);
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.tap(find.byKey(const Key('login-submit')));
    await pumpUntil(tester, () => find.byType(LibraryPage).evaluate().isNotEmpty && !shown('home-needs-login'));
    await container.read(syncControllerProvider.notifier).syncNow();
    await pumpUntil(tester, () => find.textContaining('失效以后写的').evaluate().isNotEmpty);
    await shot(tester, 'd46-22-home-after-login');

    // 移除实例，回到连接页（下一次从头开始）
    await openSettingsTop(tester);
    await tap(tester, 'settings-instances');
    final row = find.byWidgetPredicate(
      (widget) => widget.key is ValueKey<String> && (widget.key! as ValueKey<String>).value.startsWith('instance-'),
    );
    await tester.drag(row.first, const Offset(-300, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('移除').last);
    await tester.pumpAndSettle();
    await tap(tester, 'instances-remove-confirm');
    await pumpUntil(tester, () => shown('connect-address'));
  });
}
