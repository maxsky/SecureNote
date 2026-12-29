// 阶段 5 的原生界面（docs/15-mobile-client.md 第 4 节）：首页和文件夹、笔记的操作、回收站、搜索、排序、同步的通知、设置。
// 接口是假的（support/fake_instance.dart，服务端有一个文件夹「工作」和里面的一篇「欢迎」），本地库在内存里。
import 'dart:convert';
import 'dart:typed_data';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/router/router.dart';
import 'package:securenote/core/ui/grouped_list.dart';
import 'package:securenote/core/theme/theme_providers.dart';
import 'package:securenote/data/instances/instance_store.dart';
import 'package:securenote/domain/library/library_actions.dart';
import 'package:securenote/domain/library/space.dart';
import 'package:sn_store/sn_store.dart';

import 'support/app_harness.dart';
import 'support/fake_editor.dart';
import 'support/library_helpers.dart';
import 'support/fake_instance.dart';

void main() {
  testWidgets('首页列出「最新」的入口和最外层的文件夹；进文件夹看到里面的笔记；点开笔记看到正文，标签栏让开', (tester) async {
    await pumpLoggedIn(tester);
    expect(find.text('Personal'), findsWidgets);
    expect(find.text('文件夹'), findsOneWidget);
    expect(find.text('工作'), findsOneWidget);
    expect(find.text('最新'), findsOneWidget);
    // 放进文件夹的笔记不在首页
    expect(find.text('欢迎'), findsNothing);
    expect(find.byKey(const Key('tabbar')), findsOneWidget);

    await tapKey(tester, 'folder-$syncFolderId');
    expect(find.text('欢迎'), findsOneWidget);
    expect(find.text('第一篇'), findsOneWidget);
    expect(find.text('工作'), findsWidgets);
    expect(find.text('笔记'), findsWidgets);
    expect(find.byKey(const Key('library-new-folder-row')), findsNothing);
    await tapKey(tester, 'note-$syncNoteId');
    expect(find.byKey(const Key('note-title')), findsOneWidget);
    expect(find.byKey(const Key('note-body')), findsOneWidget);
    expect(find.text('第一篇'), findsWidgets);
    expect(find.byKey(const Key('tabbar')), findsNothing);
    await back(tester);
    await back(tester);
    expect(find.byKey(const Key('library-recent')), findsOneWidget);
  });

  testWidgets('首页下面是没放进文件夹的笔记，置顶的在前；「最新」是所有文件夹里的，只按编辑时间，没有文件夹', (tester) async {
    final h = await pumpLoggedIn(tester, preferences: const LibraryPreferences(noteSort: 'title_asc'));
    final writer = await h.container.read(libraryActionsProvider(Space.normal)).writer();
    final old = await writer.createNote(title: 'b 早的');
    await writer.createNote(title: 'c 晚的');
    await h.container.read(libraryActionsProvider(Space.normal)).setPinned(old, true);
    final db = storeOf(h);
    for (final (title, at) in [('b 早的', 1), ('欢迎', 2), ('c 晚的', 3)]) {
      await (db.update(db.notes)..where((t) => t.title.equals(title))).write(NotesCompanion(updatedAt: Value(at)));
    }
    await tester.pumpAndSettle();
    expect(inOrder(tester, ['b 早的', 'c 晚的']), ['b 早的', 'c 晚的']);
    expect(find.text('欢迎'), findsNothing);

    await tapKey(tester, 'library-recent');
    expect(inOrder(tester, ['b 早的', 'c 晚的', '欢迎']), ['c 晚的', '欢迎', 'b 早的']);
    expect(find.byKey(Key('folder-$syncFolderId')), findsNothing);
    expect(find.byKey(const Key('library-new-folder-row')), findsNothing);
    await tapKey(tester, 'note-$syncNoteId');
    expect(find.byKey(const Key('note-title')), findsOneWidget);
    await back(tester);
    expect(find.text('c 晚的'), findsOneWidget);
    await back(tester);
    expect(find.byKey(const Key('library-recent')), findsOneWidget);
  });

  testWidgets('笔记的标题、摘要都很短时，点一行右边的空白也能打开', (tester) async {
    await pumpLoggedIn(tester);
    await tapKey(tester, 'library-recent');
    final group = tester.getRect(find.byKey(Key('note-$syncNoteId')));
    // 标题占满一行，量摘要：它有多短，右边就空多少
    final title = tester.getRect(find.text('第一篇'));
    expect(title.right, lessThan(group.right - 100));
    await tester.tapAt(Offset(group.right - 20, title.center.dy));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('note-title')), findsOneWidget);
  });

  testWidgets('文件夹：新建（名称不能为空）、重命名、移到…、删除后进回收站、恢复', (tester) async {
    final h = await pumpLoggedIn(tester);
    await tapKey(tester, 'library-new-folder-row');
    await tapKey(tester, 'name-dialog-confirm');
    expect(find.text('请输入文件夹名称'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('name-dialog-field')), '生活');
    await tapKey(tester, 'name-dialog-confirm');
    expect(find.text('生活'), findsOneWidget);
    final life = await folderIdNamed(h, '生活');

    await tapKey(tester, 'folder-more-$life');
    await tapKey(tester, 'folder-action-rename');
    await tester.enterText(find.byKey(const Key('name-dialog-field')), '家');
    await tapKey(tester, 'name-dialog-confirm');
    expect(find.text('家'), findsOneWidget);
    expect((await storeOf(h).folderById(life))!.name, '家');

    // 移到「工作」下面：首页不再有它，进「工作」能看到
    await tapKey(tester, 'folder-more-$life');
    await tapKey(tester, 'folder-action-move');
    expect(find.byKey(const Key('folder-picker')), findsOneWidget);
    await tapKey(tester, 'folder-picker-$syncFolderId');
    expect(find.text('已移动'), findsOneWidget);
    expect(find.text('家'), findsNothing);
    await tapKey(tester, 'folder-$syncFolderId');
    expect(find.text('家'), findsOneWidget);

    // 删除：确认之后进回收站
    await tapKey(tester, 'folder-more-$life');
    await tapKey(tester, 'folder-action-delete');
    expect(find.textContaining('「家」和里面的内容会移入回收站'), findsOneWidget);
    await tapKey(tester, 'folder-delete-confirm');
    expect(find.text('家'), findsNothing);
    await back(tester);
    await tapKey(tester, 'library-more');
    await tapKey(tester, 'library-trash');
    expect(find.byKey(Key('trash-folder-$life')), findsOneWidget);
    await tester.tap(
      find.descendant(of: find.byKey(Key('trash-folder-$life')), matching: find.byKey(const Key('trash-restore'))),
    );
    await tester.pumpAndSettle();
    expect(find.text('已恢复'), findsOneWidget);
    expect(find.byKey(const Key('trash-empty')), findsOneWidget);
    // 改动排进了队列，稍后推上去
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect(h.server.calls.where((call) => call.contains('/sync/push')), isNotEmpty);
  });

  testWidgets('笔记：新建（默认富文本，打开笔记页）、左滑置顶到最前、移动、删除后在回收站彻底删除', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    await LocalLibrary(storeOf(h)).updateNote(syncNoteId, folderId: const Value(null));
    await tester.pumpAndSettle();
    await tapKey(tester, 'library-new-note');
    expect(editor.format, 'rich');
    // 有了输入才写进本地库（D46）
    editor.type('写了一行');
    await tester.pump();
    await back(tester);
    final created = await noteTitled(h, '');
    expect(created.format, 'rich');
    expect(created.schemaVersion, 3);
    expect(textOfDoc(jsonDecode((await storeOf(h).contentById(created.id))!.doc!)), '写了一行');
    // 新建的最近编辑，排在「欢迎」前面；「欢迎」置顶之后到最前
    expect(inOrder(tester, ['无标题', '欢迎']), ['无标题', '欢迎']);
    await tester.drag(find.byKey(Key('note-$syncNoteId')), const Offset(-400, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('置顶'));
    await tester.pumpAndSettle();
    expect(inOrder(tester, ['无标题', '欢迎']), ['欢迎', '无标题']);
    expect((await storeOf(h).noteById(syncNoteId))!.pinned, isTrue);

    // 长按弹出菜单：移到「工作」
    await tester.longPress(find.byKey(Key('note-${created.id}')));
    await tester.pumpAndSettle();
    await tapKey(tester, 'note-action-move');
    await tapKey(tester, 'folder-picker-$syncFolderId');
    expect((await storeOf(h).noteById(created.id))!.folderId, syncFolderId);
    // 放进文件夹之后不在首页了，到「工作」里找
    expect(find.byKey(Key('note-${created.id}')), findsNothing);
    await tapKey(tester, 'folder-$syncFolderId');

    // 左滑删除，进回收站；在回收站彻底删除
    await tester.drag(find.byKey(Key('note-${created.id}')), const Offset(-400, 0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('删除'));
    await tester.pumpAndSettle();
    expect(find.text('已移入回收站'), findsOneWidget);
    expect(find.text('无标题'), findsNothing);
    await back(tester);
    await tapKey(tester, 'library-more');
    await tapKey(tester, 'library-trash');
    await tester.tap(
      find.descendant(of: find.byKey(Key('trash-note-${created.id}')), matching: find.byKey(const Key('trash-purge'))),
    );
    await tester.pumpAndSettle();
    await tapKey(tester, 'trash-purge-confirm');
    expect(find.text('已彻底删除'), findsOneWidget);
    expect(await storeOf(h).noteById(created.id), isNull);
  });

  testWidgets('清空回收站', (tester) async {
    final h = await pumpLoggedIn(tester);
    final actions = h.container.read(libraryActionsProvider(Space.normal));
    await actions.deleteNote(syncNoteId);
    await actions.deleteFolder(syncFolderId);
    await tester.pumpAndSettle();
    await tapKey(tester, 'library-more');
    await tapKey(tester, 'library-trash');
    expect(find.byKey(Key('trash-folder-$syncFolderId')), findsOneWidget);
    // 已删除的文件夹里单独删过的笔记不单独列
    expect(find.byKey(Key('trash-note-$syncNoteId')), findsNothing);
    await tapKey(tester, 'trash-empty-all');
    await tapKey(tester, 'trash-empty-confirm');
    expect(find.text('回收站已清空'), findsOneWidget);
    expect(find.byKey(const Key('trash-empty')), findsOneWidget);
    expect(await storeOf(h).noteById(syncNoteId), isNull);
  });

  testWidgets('搜索：三个字以上走全文索引，一两个字逐篇找，找不到时说一句', (tester) async {
    await pumpLoggedIn(tester);
    await tapKey(tester, 'library-search');
    expect(find.byKey(const Key('search-hint')), findsOneWidget);
    Future<void> search(String keyword) async {
      await tester.enterText(find.byKey(const Key('search-field')), keyword);
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await tester.pumpAndSettle();
    }

    // 只输入不搜，按了回车才搜（和 Web 一样）
    await tester.enterText(find.byKey(const Key('search-field')), '第一篇');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('search-hint')), findsOneWidget);
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    expect(find.byKey(Key('note-$syncNoteId')), findsOneWidget);
    // 改了关键词还没按回车：结果还是上一次的
    await tester.enterText(find.byKey(const Key('search-field')), '没有');
    await tester.pumpAndSettle();
    expect(find.byKey(Key('note-$syncNoteId')), findsOneWidget);
    await search('欢');
    expect(find.byKey(Key('note-$syncNoteId')), findsOneWidget);
    await search('没有的词');
    expect(find.byKey(const Key('search-empty')), findsOneWidget);
    // 清空搜索框回到提示
    await tester.enterText(find.byKey(const Key('search-field')), '');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('search-hint')), findsOneWidget);
    // 返回还是原来的首页
    await back(tester);
    expect(find.byKey(const Key('library-recent')), findsOneWidget);
  });

  testWidgets('搜索的入口：首页、「最新」、文件夹右上角最左边都有，读作「搜索」；进来光标就在搜索框里；返回到原来那一页；回收站没有', (tester) async {
    await pumpLoggedIn(tester);
    final entry = find.byKey(const Key('library-search'));
    Future<void> openAndBack(Finder page) async {
      expect(page, findsOneWidget);
      expect(tester.getCenter(entry).dx, lessThan(tester.getCenter(find.byKey(const Key('library-new-note'))).dx));
      expect(tester.widget<Icon>(find.descendant(of: entry, matching: find.byType(Icon))).semanticLabel, '搜索');
      await tester.tap(entry);
      await tester.pumpAndSettle();
      expect(tester.testTextInput.isVisible, isTrue);
      expect(tester.widget<EditableText>(find.byType(EditableText)).focusNode.hasFocus, isTrue);
      await back(tester);
      expect(find.byKey(const Key('search-field')), findsNothing);
      expect(tester.testTextInput.isVisible, isFalse);
      expect(page, findsOneWidget);
    }

    await openAndBack(find.byKey(const Key('library-recent')));
    await tapKey(tester, 'library-recent');
    await openAndBack(find.byKey(Key('note-$syncNoteId')));
    await back(tester);
    await tapKey(tester, 'folder-$syncFolderId');
    await openAndBack(find.byKey(Key('note-$syncNoteId')));
    await back(tester);
    await tapKey(tester, 'library-more');
    await tapKey(tester, 'library-trash');
    expect(entry, findsNothing);
  });

  testWidgets('在文件夹里搜的是全部文件夹；打开一篇再返回，关键词和结果都在；切走标签再回来也在；点「笔记」回首页', (tester) async {
    final h = await pumpLoggedIn(tester);
    await h.container.read(libraryActionsProvider(Space.normal)).createFolder('空的');
    await tester.pumpAndSettle();
    await tapKey(tester, 'folder-${await folderIdNamed(h, '空的')}');
    expect(find.byKey(Key('note-$syncNoteId')), findsNothing);
    await tapKey(tester, 'library-search');
    await tester.enterText(find.byKey(const Key('search-field')), '第一篇');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    Future<void> expectResults() async {
      expect(find.byKey(Key('note-$syncNoteId')), findsOneWidget);
      expect(tester.widget<CupertinoSearchTextField>(find.byType(CupertinoSearchTextField)).controller!.text, '第一篇');
      expect(tester.testTextInput.isVisible, isFalse);
    }

    await expectResults();
    await tapKey(tester, 'note-$syncNoteId');
    expect(find.byKey(const Key('note-more')), findsOneWidget);
    await back(tester);
    await expectResults();
    await tapKey(tester, 'tab-settings');
    await tapKey(tester, 'tab-notes');
    await expectResults();
    await tapKey(tester, 'tab-notes');
    expect(find.byKey(const Key('library-recent')), findsOneWidget);
    expect(find.byKey(const Key('search-field')), findsNothing);
  });

  testWidgets('直接到 /search：返回到首页', (tester) async {
    final h = await pumpLoggedIn(tester);
    h.container.read(routerProvider).go('/search');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('search-field')), findsOneWidget);
    await back(tester);
    expect(find.byKey(const Key('library-recent')), findsOneWidget);
  });

  testWidgets('窄屏加最大的字号：导航栏放得下左边的按钮、标题和三个图标，不溢出、不重叠；长标题省略', (tester) async {
    final h = await pumpLoggedIn(tester);
    const longName = '名字很长很长很长很长很长很长很长的文件夹';
    await h.container.read(libraryActionsProvider(Space.normal)).createFolder(longName);
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await tester.pumpAndSettle();

    void expectFits(Finder leading, String title) {
      expect(tester.takeException(), isNull);
      final bar = [
        tester.getRect(leading),
        for (final key in ['library-search', 'library-new-note', 'library-more']) tester.getRect(find.byKey(Key(key))),
      ];
      expect(bar.first.left, greaterThanOrEqualTo(0));
      expect(bar.last.right, lessThanOrEqualTo(320));
      for (final (i, rect) in bar.indexed) {
        if (i == 0) continue;
        expect(rect.width, greaterThanOrEqualTo(44));
        expect(rect.left, greaterThanOrEqualTo(bar[i - 1].right));
      }
      final titles = find.text(title);
      final small = [for (var i = 0; i < titles.evaluate().length; i++) tester.getRect(titles.at(i))]
          .where((rect) => rect.center.dy > bar.first.top && rect.center.dy < bar.first.bottom);
      // 小标题和图标同一行：夹在左边的按钮和搜索之间
      expect(small, isNotEmpty);
      for (final rect in small) {
        expect(rect.left, greaterThanOrEqualTo(bar.first.right));
        expect(rect.right, lessThanOrEqualTo(bar[1].left));
      }
    }

    expectFits(find.byKey(const Key('library-vault')), 'Personal');
    await scrollAndTap(tester, 'folder-${await folderIdNamed(h, longName)}');
    expectFits(find.byType(CupertinoNavigationBarBackButton), longName);
  });

  testWidgets('排序跟服务器上的偏好：笔记按标题（置顶的仍在前面），文件夹按名称', (tester) async {
    final h = await pumpLoggedIn(
      tester,
      preferences: const LibraryPreferences(folderSort: 'name_asc', noteSort: 'title_asc'),
    );
    final actions = h.container.read(libraryActionsProvider(Space.normal));
    for (final name in ['b 组', 'A 组']) {
      await actions.createFolder(name);
    }
    for (final title in ['c', 'B', 'a']) {
      await (await actions.writer()).createNote(title: title);
    }
    final pinned = (await noteTitled(h, 'c')).id;
    await actions.setPinned(pinned, true);
    await tester.pumpAndSettle();
    expect(inOrder(tester, ['A 组', 'b 组', '工作']), ['A 组', 'b 组', '工作']);
    expect(inOrder(tester, ['a', 'B', 'c']), ['c', 'a', 'B']);
  });

  testWidgets('设置里改时间显示：改服务器上的偏好，界面上的时间马上按 UTC 写、带「UTC」；连不上时提示，不改', (tester) async {
    final h = await pumpLoggedIn(tester);
    // 上次同步的时间（设置 · 同步和缓存）：本地时间不带后缀
    String lastSynced() => tester.widget<Text>(find.byKey(const Key('settings-last-synced'))).data!;
    final stamp = RegExp(r'^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$');
    final utcStamp = RegExp(r'^\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$');
    await openSettings(tester, 'sync');
    expect(lastSynced(), matches(stamp));

    // 设置 · 偏好里改
    await openSettings(tester, 'preferences');
    expect(find.text('本地时间'), findsOneWidget);
    await scrollAndTap(tester, 'settings-time-display');
    await tapKey(tester, 'time-display-utc');
    expect((h.server.last('PATCH', '/api/v1/preferences').body! as Map), {'time_display': 'utc'});
    expect(h.registry.saved.current?.preferences.timeDisplay, 'utc');
    expect(find.text('UTC'), findsOneWidget);
    await openSettings(tester, 'sync');
    expect(lastSynced(), matches(utcStamp));

    // 连不上：提示，不变
    h.server.routes.remove('PATCH $origin/api/v1/preferences');
    await openSettings(tester, 'preferences');
    await scrollAndTap(tester, 'settings-time-display');
    await tapKey(tester, 'time-display-local');
    expect(find.text('连接服务器失败，保存失败。'), findsOneWidget);
    expect(h.registry.saved.current?.preferences.timeDisplay, 'utc');
  });

  testWidgets('设置里改编辑区底部留白（D46）：开关和数值改服务器上的偏好，编辑页跟着；连不上时提示，不改', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    // 编辑页按偏好留白：默认开着、50%
    await openWelcome(tester);
    expect(editor.endSpace, 50);
    // 开着笔记时偏好变了（别的设备改的、同步时读到），马上跟上
    // 请求在假时钟下走：先让界面跑起来，再等它完成
    final updating = h.container.read(libraryActionsProvider(Space.normal)).updateEndSpace(percent: 70);
    await tester.pumpAndSettle();
    await updating;
    await tester.pumpAndSettle();
    expect(editor.endSpace, 70);
    await back(tester);
    await back(tester);

    await openSettings(tester, 'preferences');
    final settingsList = find.byType(Scrollable).first;
    await tester.scrollUntilVisible(find.byKey(const Key('settings-end-space-percent')), 300, scrollable: settingsList);
    expect(find.text('70%'), findsOneWidget);
    await tapKey(tester, 'settings-end-space-percent');
    await tapKey(tester, 'end-space-30');
    expect((h.server.last('PATCH', '/api/v1/preferences').body! as Map), {'editor_end_space': 30});
    expect(h.registry.saved.current?.preferences.endSpace, 30);
    expect(find.text('30%'), findsOneWidget);

    // 关掉：数值那一行收起来，数值留着
    await scrollAndTap(tester, 'settings-end-space');
    expect((h.server.last('PATCH', '/api/v1/preferences').body! as Map), {'editor_end_space_enabled': false});
    expect(find.byKey(const Key('settings-end-space-percent')), findsNothing);
    expect(h.registry.saved.current?.preferences.endSpace, 30);

    // 关掉时编辑页交给编辑器的是 0（滚到最后一行就停）
    await tapKey(tester, 'tab-notes');
    await openWelcome(tester);
    expect(editor.endSpace, 0);
    await back(tester);
    await back(tester);

    // 连不上：提示，不变（「设置」还停在偏好那一页）
    await tapKey(tester, 'tab-settings');
    expect(find.byKey(const Key('settings-preferences-page')), findsOneWidget);
    h.server.routes.remove('PATCH $origin/api/v1/preferences');
    await scrollAndTap(tester, 'settings-end-space');
    expect(find.text('连接服务器失败，保存失败。'), findsOneWidget);
    expect(h.registry.saved.current?.preferences.endSpaceEnabled, isFalse);
  });

  testWidgets('设置里改排序方式：改服务器上的偏好，列表马上按新的排；连不上时提示，不改', (tester) async {
    final h = await pumpLoggedIn(tester, preferences: const LibraryPreferences(folderSort: 'name_asc'));
    final actions = h.container.read(libraryActionsProvider(Space.normal));
    await actions.createFolder('生活');
    await tester.pumpAndSettle();
    expect(inOrder(tester, ['工作', '生活']), ['工作', '生活']);

    await openSettings(tester, 'preferences');
    expect(find.text('名称 A → Z'), findsOneWidget);
    await tapKey(tester, 'settings-folder-sort');
    await tapKey(tester, 'sort-name_desc');
    expect((h.server.last('PATCH', '/api/v1/preferences').body! as Map), {'folder_sort': 'name_desc'});
    expect(h.registry.saved.current?.preferences.folderSort, 'name_desc');
    expect(find.text('名称 Z → A'), findsOneWidget);
    await tapKey(tester, 'tab-notes');
    expect(inOrder(tester, ['工作', '生活']), ['生活', '工作']);

    // 连不上：提示，排序方式不变
    h.server.routes.remove('PATCH $origin/api/v1/preferences');
    await tapKey(tester, 'tab-settings');
    await tapKey(tester, 'settings-note-sort');
    await tapKey(tester, 'sort-title_asc');
    expect(find.text('连接服务器失败，保存失败。'), findsOneWidget);
    expect(h.registry.saved.current?.preferences.noteSort, 'updated_desc');
  });

  testWidgets('同步的通知：冲突副本可以查看、知道了；被拒绝的改动可以放弃（从没推上去的新笔记删掉）', (tester) async {
    final h = await pumpLoggedIn(tester);
    final db = storeOf(h);
    await db.addNotice(NoticeKind.conflictCopy, entityId: syncNoteId, title: '欢迎', now: 1);
    await tester.pumpAndSettle();
    expect(find.textContaining('「欢迎」在别处也改了正文'), findsOneWidget);
    final conflict = (await db.select(db.syncNotices).get()).single;
    await tapKey(tester, 'notice-dismiss-${conflict.id}');
    expect(find.textContaining('在别处也改了正文'), findsNothing);

    // 一篇刚建、被服务端拒绝（标题太长）的笔记：首页提示，列表里标出「没存上」
    final id = await (await h.container.read(libraryActionsProvider(Space.normal)).writer()).createNote();
    await (db.update(
      db.pendingMutations,
    )..where((t) => t.entityId.equals(id))).write(const PendingMutationsCompanion(rejectedCode: Value('too_large')));
    await db.addNotice(NoticeKind.rejected, entityId: id, title: '很长的标题', code: 'too_large', now: 2);
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect(find.textContaining('「很长的标题」保存失败：太长了'), findsOneWidget);
    expect(find.text('没存上'), findsOneWidget);
    // 被拒绝的不推
    expect(await db.noteById(id), isNotNull);
    final rejected = (await (db.select(db.syncNotices)..where((t) => t.seen.equals(false))).get()).single;
    await tapKey(tester, 'notice-discard-${rejected.id}');
    await tapKey(tester, 'notice-discard-confirm');
    expect(await db.noteById(id), isNull);
    expect(find.textContaining('「很长的标题」保存失败'), findsNothing);
  });

  testWidgets('设置：跟随手机配色、等待上传的改动、官网的下载页、登出（删掉本地库，标成要重新登录）', (tester) async {
    final h = await pumpLoggedIn(tester);
    await h.secrets.write('instance.$instanceId.db_key', 'k' * 64);
    await tapKey(tester, 'tab-settings');
    expect(find.text('Personal'), findsWidgets);
    await openSettings(tester, 'preferences');
    await scrollAndTap(tester, 'settings-follow-accent');
    expect(h.container.read(followSystemAccentProvider), isTrue);
    // 点这一行的文字也能切换（SwitchTile）
    final followRow = find.ancestor(
      of: find.byKey(const Key('settings-follow-accent')),
      matching: find.byType(SwitchTile),
    );
    await tester.tap(find.descendant(of: followRow, matching: find.byType(Text)).first);
    await tester.pump();
    expect(h.container.read(followSystemAccentProvider), isFalse);
    // 设置 · 同步和缓存
    await openSettings(tester, 'sync');
    expect(tester.widget<Text>(find.byKey(const Key('settings-pending'))).data, '0');
    // 设置 · 关于：链到官网的下载页（点了用浏览器打开，在设备上看过）；检查更新见 update_test.dart
    await openSettings(tester, 'about');
    expect(find.text('官网的下载页'), findsOneWidget);

    // 登出在设置的最上一层
    await tapKey(tester, 'tab-settings');
    // 验证码器里没上传的改动也提示会丢
    await h.stores[instanceId]!.writeOtpItem('0192f3a4-0000-7000-8000-0000000c000a', 1, Uint8List(1));
    await scrollAndTap(tester, 'settings-logout');
    expect(find.text('登出「Personal」？'), findsOneWidget);
    expect(find.textContaining('有 1 项改动未上传，登出后会丢失'), findsOneWidget);
    await tapKey(tester, 'settings-logout-confirm');
    expect(h.server.last('POST', '/api/v1/auth/logout').options.headers['Authorization'], 'Bearer session');
    expect(h.registry.saved.current?.needsLogin, isTrue);
    expect(h.secrets.values.containsKey('instance.$instanceId.session_token'), isFalse);
    expect(h.secrets.values.containsKey('instance.$instanceId.db_key'), isFalse);
    expect(find.byKey(const Key('settings-logout')), findsNothing);
    expect(h.erased, [instanceId]);
    await tapKey(tester, 'tab-notes');
    // 本地库删掉了，重新开了一个空的
    expect(h.opened, [instanceId, instanceId]);
    expect(find.byKey(const Key('home-needs-login')), findsOneWidget);
    expect(find.text('欢迎'), findsNothing);
  });
}
