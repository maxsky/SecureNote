// 阶段 6 的笔记页（docs/15-mobile-client.md 第 5 节）：阅读和编辑、保存的时机、别处的修改、被拒绝的改动、
// Markdown 的视图、转换类型、只读的几种情况、WebView 用不了时的纯文本、工具栏。
// 没有 WebView：编辑器是假的（support/fake_editor.dart），桥的请求按编辑器的样子回答。
import 'dart:convert';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:drift/drift.dart' hide Column, Table, isNull, isNotNull;
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/theme/theme_providers.dart';
import 'package:securenote/core/ui/time_format.dart';
import 'package:securenote/data/instances/instance_store.dart' show lapsedKeep;
import 'package:sn_store/sn_store.dart';

import 'support/app_harness.dart';
import 'support/fake_editor.dart';
import 'support/fake_shares.dart';
import 'support/fake_instance.dart';
import 'support/library_helpers.dart';

int pushes(Harness h) => h.server.calls.where((call) => call.contains('/sync/push')).length;

/// 推上去的全部变更，按顺序
List<Map<String, Object?>> pushedMutations(Harness h) => [
  for (final request in h.server.requests.where((r) => r.options.uri.path == '/api/v1/sync/push'))
    for (final mutation in ((request.body! as Map)['mutations'] as List).cast<Map>()) mutation.cast<String, Object?>(),
];

List<Object?> pushedTypes(Harness h) => [for (final mutation in pushedMutations(h)) mutation['type']];

/// 推上来的新建和服务端一样回这篇笔记（本地记下服务端的样子）；别的照旧都算成功
void echoCreatedNotes(Harness h) {
  h.server.routes['POST $origin/api/v1/sync/push'] = (_, body) => json(200, {
    'results': [
      for (final mutation in ((body! as Map)['mutations'] as List).cast<Map>())
        {
          'mutation_id': mutation['mutation_id'],
          'status': 'ok',
          'change_seq': 10,
          'content_version': null,
          'has_more': false,
          if (mutation['type'] == 'note.create')
            'note': {
              'id': mutation['id'],
              'folder_id': mutation['folder_id'],
              'title': mutation['title'],
              'excerpt': mutation['excerpt'] ?? '',
              'format': mutation['format'],
              'pinned': false,
              'schema_version': mutation['schema_version'],
              'content_version': 1,
              'content_size': 0,
              'created_at': 1,
              'updated_at': 1,
              'deleted_at': null,
              'change_seq': 10,
            },
        },
    ],
  });
}

/// 推上去的、关于这一篇的变更
List<Map<String, Object?>> pushedFor(Harness h, String id) => [
  for (final mutation in pushedMutations(h))
    if (mutation['id'] == id) mutation,
];

/// 服务端那边改了正文，同步下载下来（直接写本地库，和同步引擎写的一样）
Future<void> remoteContent(Harness h, String id, String markdown, int version) async {
  final db = storeOf(h);
  await (db.update(db.noteContents)..where((t) => t.noteId.equals(id))).write(
    NoteContentsCompanion(markdown: Value(markdown), baseVersion: Value(version)),
  );
  await (db.update(db.notes)..where((t) => t.id.equals(id))).write(NotesCompanion(contentVersion: Value(version)));
}

/// 本地新建一篇，推上去被服务端拒绝了（标题太长），首页有通知
Future<String> rejectedNewNote(Harness h) async {
  final db = storeOf(h);
  final id = await LocalLibrary(db).createNote(title: '太长的标题', body: const NoteBody.emptyMarkdown());
  await (db.update(
    db.pendingMutations,
  )..where((t) => t.entityId.equals(id))).write(const PendingMutationsCompanion(rejectedCode: Value('too_large')));
  await db.addNotice(NoticeKind.rejected, entityId: id, title: '太长的标题', code: 'too_large', now: 1);
  return id;
}

void main() {
  testWidgets('点开先是阅读视图；点「编辑」进编辑器，停 1 秒存进本地库、停 4 秒推上去；「完成」回到阅读', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    await openWelcome(tester);
    expect(editor.view, 'read');
    expect(editor.text, '第一篇');
    expect(find.byKey(const Key('fake-webview')), findsOneWidget);
    expect(find.byKey(const Key('note-edit')), findsOneWidget);
    expect(find.byKey(const Key('editor-toolbar')), findsNothing);
    expect(find.byKey(const Key('save-state')), findsNothing);

    await tapKey(tester, 'note-edit');
    expect(editor.view, 'edit');
    expect(editor.mode, 'source');
    expect(find.byKey(const Key('editor-toolbar')), findsOneWidget);
    expect(find.byKey(const Key('view-switch')), findsOneWidget);
    expect(find.text('已保存'), findsOneWidget);

    final before = pushes(h);
    editor.type('第一篇，改过了');
    // 桥的通知在下一个微任务里到，界面在下一帧才变
    await tester.pump();
    await tester.pump();
    expect(find.text('有未保存的改动'), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 1100));
    await tester.pump();
    final content = await storeOf(h).contentById(syncNoteId);
    expect(content!.markdown, '第一篇，改过了');
    expect(pushes(h), before, reason: '写进本地库本身不推');
    await tester.pump(const Duration(seconds: 4));
    await tester.pumpAndSettle();
    expect(pushes(h), before + 1);
    final pushed = h.server.last('POST', '/api/v1/sync/push').body! as Map;
    expect((pushed['mutations'] as List).map((m) => (m as Map)['type']), contains('note.put_content'));
    expect(find.text('已保存'), findsOneWidget);

    // 标题：停 0.8 秒存
    await tester.enterText(find.byKey(const Key('note-title')), '欢迎回来');
    await tester.pump(const Duration(seconds: 1));
    expect((await storeOf(h).noteById(syncNoteId))!.title, '欢迎回来');

    await tapKey(tester, 'note-done');
    expect(editor.view, 'read');
    expect(editor.text, '第一篇，改过了');
    expect(find.text('欢迎回来'), findsWidgets);
    expect(find.byKey(const Key('editor-toolbar')), findsNothing);
  });

  testWidgets('工具栏没有键盘时避开手势条，键盘弹出时贴着键盘，中间不留空白', (tester) async {
    // 2026-12-22 在模拟器上看到键盘和工具栏之间多了手势条那么高的一条：编辑页的 CupertinoPageScaffold 给键盘让出位置后
    // 把子树里的 viewInsets 清成了 0，工具栏按它判断，以为没有键盘。引擎给的 padding 是手势条减去键盘，这里照样设
    final editor = FakeEditorRuntime();
    await pumpLoggedIn(tester, editor: editor);
    addTearDown(tester.view.resetViewPadding);
    addTearDown(tester.view.resetPadding);
    addTearDown(tester.view.resetViewInsets);
    await openWelcome(tester);
    await tapKey(tester, 'note-edit');
    double toolbarBottom() =>
        (tester.widget<Container>(find.byKey(const Key('editor-toolbar'))).padding! as EdgeInsets).bottom;
    const gesture = 63.0;
    tester.view.viewPadding = const FakeViewPadding(bottom: gesture);
    tester.view.padding = const FakeViewPadding(bottom: gesture);
    await tester.pumpAndSettle();
    expect(toolbarBottom(), closeTo(gesture / tester.view.devicePixelRatio, 0.01));

    tester.view.viewInsets = const FakeViewPadding(bottom: 880);
    tester.view.padding = FakeViewPadding.zero;
    await tester.pumpAndSettle();
    expect(toolbarBottom(), 0, reason: '键盘弹出时工具栏贴着键盘');
  });

  testWidgets('保存状态的说法和 Web 一样：写保护、额度用完分开说，断网是「离线，稍后自动重试」', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    final db = storeOf(h);
    await openWelcome(tester);
    await tapKey(tester, 'note-edit');

    const push = 'POST $origin/api/v1/sync/push';
    final ok = h.server.routes[push]!;
    h.server.routes[push] = (_, _) => apiError(503, 'write_protected');
    editor.type('第一篇，写保护时改的');
    await tester.pump();
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    expect(find.text('写保护中，改动存在本机'), findsOneWidget);
    expect((await db.readState()).pushPauseReason, 'write_protected');

    await db.writeState(const SyncStateCompanion(pushPauseReason: Value('quota_exhausted')));
    await tester.pumpAndSettle();
    expect(find.text('今日额度已用完，改动存在本机'), findsOneWidget);

    // 暂停过了，连不上服务器
    await db.writeState(const SyncStateCompanion(pushPausedUntil: Value(null)));
    h.server.routes.remove(push);
    await tester.pumpAndSettle();
    editor.type('第一篇，断网时改的');
    await tester.pump();
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    expect(find.text('离线，稍后自动重试'), findsOneWidget);

    h.server.routes[push] = ok;
    await tapKey(tester, 'note-done');
  });

  testWidgets('新建的笔记直接进编辑（富文本）；打了字马上返回，离开时就存上、推上去', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    await tapKey(tester, 'library-new-note');
    expect(editor.view, 'edit');
    expect(editor.format, 'rich');
    final before = pushes(h);
    editor.type('刚写的');
    await tester.pump();
    await back(tester);
    await tester.pump(const Duration(milliseconds: 100));
    await tester.pumpAndSettle();
    final created = await noteTitled(h, '');
    final content = await storeOf(h).contentById(created.id);
    expect(textOfDoc(jsonDecode(content!.doc!)), '刚写的');
    expect(content.markdown, '刚写的');
    expect(pushes(h), greaterThan(before));
    expect(editor.types(), contains('clear'), reason: '离开时清掉 WebView 里的正文');
  });

  testWidgets('新建（D46）：什么都没写就离开，本地库、队列和推送里都没有这篇', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    final db = storeOf(h);
    final before = (await db.select(db.notes).get()).length;
    await tapKey(tester, 'library-new-note');
    expect(editor.view, 'edit');
    // 还没写：不显示保存状态、「更多」和分享
    expect(find.byKey(const Key('save-state')), findsNothing);
    expect(find.byKey(const Key('note-more')), findsNothing);
    expect(find.byKey(const Key('note-share')), findsNothing);
    expect((await db.select(db.notes).get()).length, before, reason: '只在内存里准备，不写本地库');
    expect(await db.select(db.pendingMutations).get(), isEmpty);
    await back(tester);
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect((await db.select(db.notes).get()).length, before);
    expect(await db.select(db.pendingMutations).get(), isEmpty);
    expect(pushedTypes(h), isNot(contains('note.create')));
    expect(find.text('无标题'), findsNothing, reason: '列表里没有它');
  });

  testWidgets('新建：第一次有输入才写进本地库；删空再离开彻底删掉，空的没有推上去', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    final db = storeOf(h);
    await tapKey(tester, 'library-new-note');
    final before = pushes(h);
    editor.type('一');
    await tester.pump();
    await tester.pump();
    final created = await noteTitled(h, '');
    expect(created.format, 'rich');
    expect((await db.pendingFor(created.id)).single.type, 'note.create');
    expect(find.byKey(const Key('save-state')), findsOneWidget);
    expect(find.byKey(const Key('note-more')), findsOneWidget);

    // 删空，存进本地库（还不到推的时候），离开
    editor.type('');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 1100));
    await back(tester);
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect(await db.noteById(created.id), isNull);
    expect(await db.pendingFor(created.id), isEmpty);
    expect(pushedFor(h, created.id), isEmpty, reason: '还没推上去就删了：服务端那边什么都没有');
    expect(pushes(h), before);
  });

  testWidgets('新建：只写标题也算有输入；推上去以后删空再离开，推一个 note.purge', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    final db = storeOf(h);
    echoCreatedNotes(h);
    await tapKey(tester, 'library-new-note');
    await tester.enterText(find.byKey(const Key('note-title')), '临时');
    await tester.pump();
    final created = await noteTitled(h, '临时');
    // 写进本地库 2 秒后推上去，列表里随即出现
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect([for (final m in pushedFor(h, created.id)) m['type']], ['note.create']);

    await tester.enterText(find.byKey(const Key('note-title')), '  ');
    await tester.pump(const Duration(seconds: 1));
    await back(tester);
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect(await db.noteById(created.id), isNull);
    expect([for (final m in pushedFor(h, created.id)) m['type']], ['note.create', 'note.purge']);
    expect(find.text('临时'), findsNothing);
  });

  testWidgets('新建：写了东西再离开就留下；已有的笔记删空不动', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    final db = storeOf(h);
    await tapKey(tester, 'library-new-note');
    editor.type('---');
    await tester.pump();
    await back(tester);
    await tester.pumpAndSettle();
    final kept = await noteTitled(h, '');
    expect((await db.contentById(kept.id))!.markdown, '---', reason: '一条分隔线也算写了东西');

    // 已有的「欢迎」：标题和正文都删空，离开后还在
    await openWelcome(tester);
    await tapKey(tester, 'note-edit');
    await tester.enterText(find.byKey(const Key('note-title')), '');
    editor.type('');
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    await back(tester);
    await tester.pumpAndSettle();
    expect(await db.noteById(syncNoteId), isNotNull);
    expect((await db.contentById(syncNoteId))!.markdown, '');
    expect(pushedFor(h, syncNoteId).map((m) => m['type']), isNot(contains('note.purge')));
  });

  testWidgets('断网时新建（普通区，D46）：照样能写；编辑页、列表上标「离线，未上传」，暂停写入时另一种说法；没上传时没有分享按钮；连上后推上去', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor, prepare: (h) => ShareServer(h.server));
    final db = storeOf(h);
    final routes = Map.of(h.server.routes);
    h.server.routes.clear();
    await tapKey(tester, 'library-new-note');
    await tester.enterText(find.byKey(const Key('note-title')), '路上记的');
    editor.type('断网时写的');
    await tester.pump();
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect(find.text('连接服务器失败，已存在本机，连上后自动上传。'), findsOneWidget);
    expect(editor.editable, isTrue, reason: '普通区断网时照样能写');
    expect(find.byKey(const Key('note-share')), findsNothing, reason: '分享要等上传之后（D46），和网页一样');
    await back(tester);
    final created = await noteTitled(h, '路上记的');
    expect(find.byKey(Key('note-unsent-${created.id}')), findsOneWidget);
    expect(find.text('离线，未上传'), findsOneWidget, reason: '已经在服务端的「欢迎」不标');

    // 连上了，但服务端写保护：暂停写入
    h.server.routes.addAll(routes);
    final push = h.server.routes['POST $origin/api/v1/sync/push']!;
    h.server.routes['POST $origin/api/v1/sync/push'] = (_, _) => apiError(503, 'write_protected');
    await tester.fling(find.byType(CustomScrollView).first, const Offset(0, 400), 1000);
    await tester.pumpAndSettle();
    expect(find.text('暂停写入，未上传'), findsOneWidget);
    await tapKey(tester, 'note-${created.id}');
    expect(find.text('暂停写入中，已存在本机，恢复后自动上传。'), findsOneWidget);
    expect(find.byKey(const Key('note-share')), findsNothing);
    await back(tester);

    // 恢复写入：推上去，标签没了
    h.server.routes['POST $origin/api/v1/sync/push'] = push;
    await db.writeState(const SyncStateCompanion(pushPausedUntil: Value(null)));
    await tester.fling(find.byType(CustomScrollView).first, const Offset(0, 400), 1000);
    await tester.pumpAndSettle();
    expect(pushedFor(h, created.id).map((m) => m['type']), contains('note.create'));
    expect(find.byKey(Key('note-unsent-${created.id}')), findsNothing);
  });

  testWidgets('会话自己失效（401）：断网时新建、没推上去的留在本机（最多 7 天），登录页说明有几项、到什么时候清；重新登录后自动推上去（D46）', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    final db = storeOf(h);
    const pushRoute = 'POST $origin/api/v1/sync/push';
    const headRoute = 'GET $origin/api/v1/sync/head';
    final push = h.server.routes.remove(pushRoute)!;
    await tapKey(tester, 'library-new-note');
    await tester.enterText(find.byKey(const Key('note-title')), '失效前写的');
    editor.type('还没推上去');
    await tester.pump();
    await back(tester);
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    final created = await noteTitled(h, '失效前写的');

    // 会话失效：首页提示重新登录，这篇和它的改动都还在本机
    final head = h.server.routes[headRoute]!;
    h.server.routes[headRoute] = (_, _) => apiError(401, 'unauthenticated');
    await tester.fling(find.byType(CustomScrollView).first, const Offset(0, 400), 1000);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('home-needs-login')), findsOneWidget);
    expect(find.text('失效前写的'), findsOneWidget);
    expect((await db.pendingFor(created.id)).map((p) => p.type), contains('note.create'));
    expect((await db.contentById(created.id))!.markdown, '还没推上去');

    // 登录页说明还有几项没上传、什么时候之前不登录会被清掉
    h.server.routes[headRoute] = head;
    h.server.routes[pushRoute] = push;
    await tapKey(tester, 'home-needs-login');
    final pending = await db.pendingCount();
    expect(pending, greaterThan(0));
    final until = TimeFormat().full(h.registry.saved.current!.lapsedAt!.add(lapsedKeep).millisecondsSinceEpoch);
    expect(find.text('有 $pending 项改动未上传，$until 前登录会自动上传，否则清除。'), findsOneWidget);

    // 重新登录：自动推上去
    await tester.enterText(find.byKey(const Key('login-password')), 'correct horse');
    await tapKey(tester, 'login-submit');
    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('home-needs-login')), findsNothing);
    final pushed = pushedFor(h, created.id);
    expect(pushed.map((m) => m['type']), contains('note.create'));
    expect(pushed.last['markdown'], '还没推上去');
    expect(await db.pendingFor(created.id), isEmpty);
  });

  testWidgets('被拒绝的新笔记：提示和「丢弃」；不修改就离开，算丢弃（整篇删掉）', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    final id = await rejectedNewNote(h);
    await tester.pumpAndSettle();
    // 首页的通知：新建的笔记，按钮叫「丢弃」
    expect(find.text('丢弃'), findsOneWidget);
    await tapKey(tester, 'notice-fix-1');
    expect(editor.view, 'edit', reason: '「去修改」直接进编辑');
    expect(find.byKey(const Key('note-rejected')), findsOneWidget);
    expect(find.textContaining('不改就离开会丢弃这篇笔记'), findsOneWidget);
    expect(find.descendant(of: find.byKey(const Key('note-discard')), matching: find.text('丢弃')), findsOneWidget);
    await back(tester);
    await tester.pumpAndSettle();
    expect(await storeOf(h).noteById(id), isNull);
    expect(find.text('已丢弃这篇新笔记'), findsOneWidget);
  });

  testWidgets('被拒绝的改动：改过再离开不算放弃，重新排进队列；已有的笔记按钮叫「放弃改动」', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    final db = storeOf(h);
    // 已有的「欢迎」：改了标题，被拒绝
    await LocalLibrary(db).updateNote(syncNoteId, title: '很长很长的标题');
    await (db.update(db.pendingMutations)..where((t) => t.entityId.equals(syncNoteId))).write(
      const PendingMutationsCompanion(rejectedCode: Value('too_large')),
    );
    await openWelcome(tester);
    expect(find.textContaining('不改就离开会放弃这次改动'), findsOneWidget);
    expect(find.descendant(of: find.byKey(const Key('note-discard')), matching: find.text('放弃改动')), findsOneWidget);
    await tapKey(tester, 'note-edit');
    await tester.enterText(find.byKey(const Key('note-title')), '短标题');
    await tester.pump(const Duration(seconds: 1));
    await back(tester);
    await tester.pumpAndSettle();
    final row = await db.noteById(syncNoteId);
    expect(row!.title, '短标题');
    final pending = await db.pendingFor(syncNoteId);
    expect(pending.where((p) => p.rejectedCode != null), isEmpty);
  });

  testWidgets('别处改了这篇：阅读时直接换；编辑时没改动就换并提示，正在打字就另存为冲突副本', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    await openWelcome(tester);
    await remoteContent(h, syncNoteId, '别处改的', 2);
    await tester.pumpAndSettle();
    expect(editor.text, '别处改的');
    expect(editor.view, 'read');

    await tapKey(tester, 'note-edit');
    await remoteContent(h, syncNoteId, '别处又改了', 3);
    await tester.pumpAndSettle();
    expect(editor.text, '别处又改了');
    expect(editor.view, 'edit');
    expect(find.text('这篇笔记在别处被修改，已载入最新内容。'), findsOneWidget);
    await tester.pump(const Duration(seconds: 3));

    // 正在打字（还没存）的时候别处又改了：编辑器里的另存为冲突副本
    editor.type('我正在写的');
    await remoteContent(h, syncNoteId, '别处第三次改', 4);
    await tester.pumpAndSettle();
    expect(editor.text, '别处第三次改');
    expect(find.text('这篇笔记在别处被修改了，你的版本已另存为冲突副本。'), findsOneWidget);
    final db = storeOf(h);
    final copy = await (db.select(db.notes)..where((t) => t.title.like('欢迎（冲突副本%'))).getSingle();
    expect((await db.contentById(copy.id))!.markdown, '我正在写的');
    await tester.pump(const Duration(seconds: 3));
  });

  testWidgets('Markdown：源码和预览切换（预览时没有格式按钮，目录和全屏阅读还在），每篇记住上次的视图', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    await openWelcome(tester);
    await tapKey(tester, 'note-edit');
    await tapKey(tester, 'view-preview');
    expect(editor.mode, 'preview');
    expect(editor.types(), contains('setView'));
    expect(find.byKey(const Key('tool-bold')), findsNothing);
    expect(find.byKey(const Key('note-outline')), findsOneWidget);
    expect(find.byKey(const Key('note-reading')), findsOneWidget);
    expect(h.container.read(markdownViewsProvider)[syncNoteId], 'preview');
    await back(tester);
    await tapKey(tester, 'note-$syncNoteId');
    await tapKey(tester, 'note-edit');
    expect(editor.mode, 'preview');
  });

  testWidgets('转换类型：Markdown 原地转成富文本；富文本转换为副本，打开副本', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    await openWelcome(tester);
    await tapKey(tester, 'note-more');
    await tapKey(tester, 'note-action-convert');
    expect(find.text('编辑器不认识的语法会变成普通文字，源码的排版不再保留。'), findsOneWidget);
    await tapKey(tester, 'convert-in-place');
    final db = storeOf(h);
    final content = await db.contentById(syncNoteId);
    expect(content!.format, 'rich');
    expect(textOfDoc(jsonDecode(content.doc!)), '第一篇');
    expect(editor.format, 'rich');
    expect(find.text('已转换'), findsOneWidget);
    await tester.pump(const Duration(seconds: 3));

    await tapKey(tester, 'note-more');
    await tapKey(tester, 'note-action-convert');
    await tapKey(tester, 'convert-copy');
    final copies = await (db.select(
      db.notes,
    )..where((t) => t.title.equals('欢迎') & t.id.equals(syncNoteId).not())).get();
    expect(copies, hasLength(1));
    expect((await db.contentById(copies.single.id))!.format, 'markdown');
    expect(editor.format, 'markdown', reason: '打开了副本');
    await tester.pump(const Duration(seconds: 3));
  });

  testWidgets('只读：在别处进了回收站、由更新的版本创建；没有「编辑」，顶上说明', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    final db = storeOf(h);
    final newer = await LocalLibrary(db).createNote(
      title: '新版本写的',
      body: NoteBody(format: 'rich', doc: jsonEncode(paragraphDoc('未来的内容')), markdown: '未来的内容', schemaVersion: 9),
    );
    await tester.pumpAndSettle();
    await tapKey(tester, 'note-$newer');
    expect(find.text('这篇笔记由更新的版本创建，请更新 App 后再编辑。'), findsOneWidget);
    expect(find.byKey(const Key('note-edit')), findsNothing);
    expect(editor.view, 'read');
    expect(editor.text, '未来的内容');
    await back(tester);

    await openWelcome(tester);
    await (db.update(db.notes)..where((t) => t.id.equals(syncNoteId))).write(const NotesCompanion(deletedAt: Value(5)));
    await tester.pumpAndSettle();
    expect(find.text('这篇笔记在回收站里，恢复后才能编辑。'), findsOneWidget);
    expect(find.byKey(const Key('note-edit')), findsNothing);
  });

  testWidgets('系统 WebView 用不了：只显示纯文本，提示去更新', (tester) async {
    await pumpLoggedIn(tester);
    await openWelcome(tester);
    expect(find.byKey(const Key('note-webview-unavailable')), findsOneWidget);
    expect(find.byKey(const Key('note-body')), findsOneWidget);
    expect(find.text('第一篇'), findsWidgets);
    expect(find.byKey(const Key('note-edit')), findsOneWidget);
    expect(tester.widget<CupertinoButton>(find.byKey(const Key('note-edit'))).onPressed, isNull);
  });

  testWidgets('工具栏：按钮发 exec；标题级别从底部选；富文本的文字颜色有预设和色块网格', (tester) async {
    final editor = FakeEditorRuntime();
    await pumpLoggedIn(tester, editor: editor);
    await tapKey(tester, 'library-new-note');
    List<Map<String, Object?>> execs() => [
      for (final (type, payload) in editor.requests)
        if (type == 'exec') payload,
    ];

    await tapTool(tester, 'tool-bold');
    expect(execs().last['command'], 'bold');
    await tapTool(tester, 'tool-heading');
    await tapKey(tester, 'heading-2');
    expect(execs().last, {
      'command': 'heading',
      'args': {'level': 2},
    });

    // 选区在加粗里：按钮显示为选中
    editor.emit('selection', {
      'marks': {'bold': true},
      'blocks': <String, Object?>{},
      'headingLevel': 2,
      'textColor': null,
      'highlightColor': null,
      'can': {'undo': false},
    });
    await tester.pump();
    await tester.pump();
    expect(find.text('标题 2', skipOffstage: false), findsOneWidget);
    expect(tester.widget<CupertinoButton>(find.byKey(const Key('tool-undo'), skipOffstage: false)).onPressed, isNull);

    await tapTool(tester, 'tool-text-color');
    await tapKey(tester, 'text-color-red');
    expect(execs().last, {
      'command': 'textColor',
      'args': {'color': 'red'},
    });
    await tapTool(tester, 'tool-text-color');
    await tapKey(tester, 'text-color-custom-#ff0000');
    expect(execs().last, {
      'command': 'textColor',
      'args': {'color': '#ff0000'},
    });
    await tapTool(tester, 'tool-text-color');
    await tapKey(tester, 'text-color-none');
    expect(execs().last, {
      'command': 'textColor',
      'args': {'color': null},
    });
  });

  testWidgets('代码块的「复制」：编辑器交来代码，App 标成敏感写进剪贴板，不另外提示', (tester) async {
    final copied = <Object?>[];
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('securenote/clipboard'), (
      call,
    ) async {
      copied.add(call.arguments);
      return true;
    });
    addTearDown(
      () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        const MethodChannel('securenote/clipboard'),
        null,
      ),
    );
    final editor = FakeEditorRuntime();
    await pumpLoggedIn(tester, editor: editor);
    await openWelcome(tester);
    editor.emit('copyText', {'text': 'DATABASE_URL=postgres://localhost/app'});
    await tester.pumpAndSettle();
    expect(copied, ['DATABASE_URL=postgres://localhost/app']);
  });
}
