// 部件测试共用：登录着的一个实例（假的接口里有一个文件夹「工作」和里面的一篇「欢迎」），以及查本地库、看顺序的小工具。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/data/instances/instance_store.dart';
import 'package:securenote/data/settings/app_settings.dart';
import 'package:sn_crypto/sn_crypto.dart' show SnCrypto;
import 'package:sn_store/sn_store.dart';

import 'app_harness.dart';
import 'fake_editor.dart';
import 'fake_instance.dart';

/// 登录着的一个实例，打开后先同步一次
Future<Harness> pumpLoggedIn(
  WidgetTester tester, {
  LibraryPreferences preferences = const LibraryPreferences(),
  FakeEditorRuntime? editor,
  FutureOr<void> Function(Harness h)? prepare,
  AppSettings settings = const AppSettings(),
  SnCrypto? crypto,
}) async {
  // 手机的屏幕大小（默认的 800×600 放不下几行）
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 2.625;
  addTearDown(tester.view.reset);
  final h = Harness(
    initial: const InstancesSnapshot().upsert(record(instanceId, 'Personal', preferences: preferences)),
    settings: settings,
    crypto: crypto,
  );
  await h.secrets.write('instance.$instanceId.session_token', 'session');
  // 服务器上的偏好和清单里记着的一样，界面是中文（同步之后会重读偏好）；改偏好时并进去
  final server = <String, Object?>{
    ...preferencesJson(language: 'zh-CN'),
    'folder_sort': preferences.folderSort,
    'note_sort': preferences.noteSort,
    'default_note_format': preferences.defaultNoteFormat,
    'time_display': preferences.timeDisplay,
  };
  h.server.routes['GET $origin/api/v1/preferences'] = (_, _) => json(200, server);
  h.server.routes['PATCH $origin/api/v1/preferences'] = (_, body) {
    server.addAll((body! as Map).cast<String, Object?>());
    return json(200, server);
  };
  await prepare?.call(h);
  await pumpApp(tester, harness: h, editor: editor);
  return h;
}

StoreDatabase storeOf(Harness h) => h.stores[instanceId]!;

Future<String> folderIdNamed(Harness h, String name) async {
  final db = storeOf(h);
  return (await (db.select(db.folders)..where((t) => t.name.equals(name))).getSingle()).id;
}

Future<NoteRow> noteTitled(Harness h, String title) async {
  final db = storeOf(h);
  return (db.select(db.notes)..where((t) => t.title.equals(title))).getSingle();
}

/// 自上而下看到的顺序
List<String> inOrder(WidgetTester tester, List<String> texts) =>
    [...texts]..sort((a, b) => tester.getTopLeft(find.text(a)).dy.compareTo(tester.getTopLeft(find.text(b)).dy));

Future<void> back(WidgetTester tester) async {
  await tester.tap(find.byType(CupertinoNavigationBarBackButton).last);
  await tester.pumpAndSettle();
}

/// 打开同步下来的那篇笔记（「欢迎」，在文件夹里）
Future<void> openWelcome(WidgetTester tester) async {
  await tapKey(tester, 'folder-$syncFolderId');
  await tapKey(tester, 'note-$syncNoteId');
}

/// 点工具栏上的按钮。工具栏横向滚动、按需建：离得远的按钮还没建出来，先往右（不行再往左）滚到它出现
Future<void> tapTool(WidgetTester tester, String key) async {
  final finder = find.byKey(Key(key), skipOffstage: false);
  if (finder.evaluate().isEmpty) {
    final toolbar = find.descendant(of: find.byKey(const Key('editor-toolbar')), matching: find.byType(Scrollable));
    try {
      await tester.scrollUntilVisible(find.byKey(Key(key)), 120, scrollable: toolbar, maxScrolls: 30);
    } on StateError {
      await tester.scrollUntilVisible(find.byKey(Key(key)), -120, scrollable: toolbar, maxScrolls: 60);
    }
  }
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

/// 真实的文件读写（挪文件、算哈希）在假时钟下不会完成：放开真实的时间走一会儿，再让界面跟上，来回几次。
/// 给了 [until] 时一直来回到它成立（最多 [rounds] 次），不多走假时钟（提示条两秒后就没了）
Future<void> settleIo(WidgetTester tester, {bool Function()? until, int rounds = 200}) async {
  for (var i = 0; i < (until == null ? 15 : rounds); i++) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 10)));
    await tester.pump(const Duration(milliseconds: 10));
    if (until?.call() ?? false) return;
  }
  if (until != null) throw StateError('settleIo: condition not met');
  await tester.pumpAndSettle();
}
