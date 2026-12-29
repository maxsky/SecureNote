// 阶段 7 的附件（docs/11-attachments.md，D37「先插入、后台上传」）：选好的文件马上插入笔记、在后台传上去，
// 传完之后正文带着引用推上去；本机就能发现的问题（太大、空文件）直接提示；图片按钮能从相册、相机选；
// 点了文件卡片下载后交给系统打开；上传被服务端拒绝的通知；设置里的缓存和预先下载。
// 编辑器、选择器、实例都是假的（support/），附件的文件放在临时目录里。
import 'dart:convert';
import 'dart:io';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/attachments/attachments.dart';
import 'package:sn_store/sn_store.dart';

import 'support/app_harness.dart';
import 'support/fake_editor.dart';
import 'support/fake_instance.dart';
import 'support/library_helpers.dart';

/// 推上去的正文里声明的附件
Set<String> pushedAttachmentIds(Harness h) => {
  for (final request in h.server.requests.where((r) => r.options.uri.path == '/api/v1/sync/push'))
    for (final mutation in ((request.body! as Map)['mutations'] as List).cast<Map>())
      ...((mutation['attachment_ids'] as List?) ?? const []).cast<String>(),
};

/// [haystack] 里有没有连续的一段等于 [needle]（缓存里找明文）
bool hasRun(List<int> haystack, List<int> needle) {
  outer:
  for (var i = 0; i + needle.length <= haystack.length; i++) {
    for (var j = 0; j < needle.length; j++) {
      if (haystack[i + j] != needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

void main() {
  testWidgets('回形针：选好的文件马上插入笔记，后台传上去（带缩略图、哈希），正文带着引用推上去；缓存里是密文，'
      '选择器的副本和暂存都不留', (tester) async {
    final editor = FakeEditorRuntime();
    late AttachmentServer instance;
    final h = await pumpLoggedIn(tester, editor: editor, prepare: (h) => instance = AttachmentServer(h.server));
    await openWelcome(tester);
    await tapKey(tester, 'note-edit');
    h.attachments.thumbSize = 30;
    final picked = h.attachments.file('photo.png', List.filled(500, 3));
    h.attachments.next = [picked];
    await tapTool(tester, 'tool-upload');
    await settleIo(tester, until: () => h.server.calls.any((call) => call.endsWith('/complete')));
    await settleIo(tester);

    expect(editor.types(), containsAllInOrder(['beginUpload', 'finishUpload']));
    final inserted = editor.inserted.single;
    expect(inserted['kind'], 'image');
    expect(inserted['name'], 'photo.png');
    final id = inserted['id']! as String;
    expect(instance.files[id], List.filled(500, 3));
    expect(instance.thumbs[id], hasLength(30));
    // SHA-256 的 Base64URL、不带填充：43 个字符
    expect(instance.inits.single['sha256'], hasLength(43));
    expect(instance.inits.single['thumb_size'], 30);
    expect(File(picked.path).existsSync(), isFalse, reason: '选择器的副本加密进缓存之后删了');
    expect(Directory('${h.attachments.dir.path}/scratch').listSync(), isEmpty, reason: '暂存的明文删了');
    // 缓存里的文件和缩略图是密文，读出来是原来的内容
    final files = (await tester.runAsync(() => h.container.read(attachmentFilesProvider.future)))!;
    final body = (await tester.runAsync(() => files.fileOf(id).readAsBytes()))!;
    final thumb = (await tester.runAsync(() => files.fileOf(id, thumb: true).readAsBytes()))!;
    expect(hasRun(body, List.filled(32, 3)), isFalse);
    expect(hasRun(thumb, List.filled(30, 7)), isFalse);
    expect(await tester.runAsync(() async => (await files.cached(id))!.readAll()), List.filled(500, 3));

    // 编辑器停 1 秒存、停 4 秒推：正文带着这个附件
    await tester.pump(const Duration(seconds: 5));
    await settleIo(tester);
    expect(pushedAttachmentIds(h), contains(id));
    expect(find.byKey(const Key('note-uploading')), findsNothing, reason: '传完了');
    final db = storeOf(h);
    expect(await db.select(db.uploads).get(), isEmpty);
    expect((await (db.select(db.attachments)..where((t) => t.id.equals(id))).getSingle()).status, 'committed');
  });

  testWidgets('连不上实例的上传接口：附件照样插入，顶上显示正在上传，文件留在队列里', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(
      tester,
      editor: editor,
      prepare: (h) {
        AttachmentServer(h.server);
        h.server.routes.remove('POST $origin/api/v1/attachments');
      },
    );
    await openWelcome(tester);
    await tapKey(tester, 'note-edit');
    h.attachments.next = [h.attachments.file('report.pdf', List.filled(64, 1))];
    await tapTool(tester, 'tool-upload');
    await settleIo(tester, until: () => editor.inserted.isNotEmpty);
    await settleIo(tester);
    expect(editor.inserted.single['kind'], 'file');
    expect(find.text('正在上传 1 个文件（0%）'), findsOneWidget);
    final db = storeOf(h);
    final queued = await db.select(db.uploads).get();
    expect(queued.single.name, 'report.pdf');
    expect(queued.single.noteId, syncNoteId);
  });

  testWidgets('超过单个附件的上限、空文件：本机就拦下，提示原因，编辑器去掉占位', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor, prepare: (h) => AttachmentServer(h.server, maxBytes: 100));
    await openWelcome(tester);
    await tapKey(tester, 'note-edit');
    h.attachments.next = [h.attachments.file('big.png', List.filled(500, 1))];
    await tapTool(tester, 'tool-upload');
    await settleIo(tester, until: () => editor.failedUploads.isNotEmpty);
    await tester.pump();
    expect(find.text('「big.png」超过单个附件的大小上限（100 B），没有上传。'), findsOneWidget);
    expect(editor.inserted, isEmpty);
    expect(editor.failedUploads, hasLength(1));
    await tester.pump(const Duration(seconds: 3));

    h.attachments.next = [h.attachments.file('empty.txt', const [])];
    await tapTool(tester, 'tool-upload');
    await settleIo(tester, until: () => editor.failedUploads.length == 2);
    await tester.pump();
    expect(find.text('「empty.txt」是空文件，没有上传。'), findsOneWidget);
    final db = storeOf(h);
    expect(await db.select(db.uploads).get(), isEmpty);
  });

  testWidgets('图片按钮：能上传时先选相册、拍照还是填地址；拍的照片插入笔记', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor, prepare: (h) => AttachmentServer(h.server));
    await openWelcome(tester);
    await tapKey(tester, 'note-edit');
    await tapTool(tester, 'tool-image');
    expect(find.byKey(const Key('image-photos')), findsOneWidget);
    expect(find.byKey(const Key('image-url')), findsOneWidget);
    h.attachments.next = [h.attachments.file('IMG_0001.jpg', List.filled(80, 2))];
    await tapKey(tester, 'image-camera');
    await settleIo(tester, until: () => editor.inserted.isNotEmpty);
    expect(editor.inserted.single['kind'], 'image');
    expect(editor.text, contains('![IMG_0001.jpg](sn-attachment:'));
  });

  testWidgets('实例没启用附件：没有回形针，图片按钮直接填外部图片的地址', (tester) async {
    final editor = FakeEditorRuntime();
    await pumpLoggedIn(tester, editor: editor);
    await openWelcome(tester);
    await tapKey(tester, 'note-edit');
    expect(find.byKey(const Key('tool-upload'), skipOffstage: false), findsNothing);
    await tapTool(tester, 'tool-image');
    expect(find.byKey(const Key('image-photos')), findsNothing);
    expect(find.text('插入外部图片'), findsOneWidget);
  });

  testWidgets('点了笔记里的文件：下载后用原来的文件名交给系统打开；本机已有的不再下载；缓存里是密文，交出去的明文副本'
      '在手机锁上 15 秒后删掉', (tester) async {
    final editor = FakeEditorRuntime();
    late AttachmentServer instance;
    final h = await pumpLoggedIn(tester, editor: editor, prepare: (h) => instance = AttachmentServer(h.server));
    const fileId = '0192f3a4-0000-7000-8000-0000000000aa';
    instance.serve(fileId, utf8.encode('季度报告'));
    final db = storeOf(h);
    await db
        .into(db.attachments)
        .insert(
          AttachmentsCompanion.insert(
            id: fileId,
            kind: 'file',
            status: 'committed',
            size: utf8.encode('季度报告').length,
            name: '报告.pdf',
            mime: 'application/pdf',
            hasThumb: false,
            createdAt: 1,
            changeSeq: 1,
          ),
        );
    await openWelcome(tester);
    editor.emit('openAttachment', {'id': fileId});
    await settleIo(tester, until: () => h.attachments.opened.isNotEmpty);
    final (path, mime) = h.attachments.opened.single;
    expect(path, contains('/open/files/'));
    expect(path, endsWith('/报告.pdf'));
    expect(mime, 'application/pdf');
    expect(await tester.runAsync(() => File(path).readAsString()), '季度报告');
    expect(h.attachments.handOffWatches, 1, reason: 'App 被冻住时由原生的任务兜底');
    final files = (await tester.runAsync(() => h.container.read(attachmentFilesProvider.future)))!;
    final cached = await tester.runAsync(() => files.fileOf(fileId).readAsBytes());
    expect(hasRun(cached!, utf8.encode('季度报告')), isFalse, reason: '缓存里是密文');

    final downloads = h.server.calls.where((call) => call.contains('/files/')).length;
    editor.emit('openAttachment', {'id': fileId});
    await settleIo(tester, until: () => h.attachments.opened.length == 2);
    expect(h.server.calls.where((call) => call.contains('/files/')).length, downloads);

    // 手机锁上：刚交出去的等满 15 秒再删
    h.window.turnScreenOff();
    await settleIo(tester);
    expect(File(path).existsSync(), isTrue);
    await tester.pump(const Duration(seconds: 16));
    await settleIo(tester, until: () => !File(path).existsSync());
    h.window.unlockPhone();
    await settleIo(tester);

    // 不认识的附件：提示不可用
    editor.emit('openAttachment', {'id': '0192f3a4-0000-7000-8000-0000000000bb'});
    await settleIo(tester, until: () => find.text('这个附件不可用。').evaluate().isNotEmpty);
  });

  testWidgets('上传被服务端拒绝：首页的通知说是哪个文件、为什么', (tester) async {
    final h = await pumpLoggedIn(tester);
    await storeOf(h).addNotice(
      NoticeKind.uploadFailed,
      entity: 'attachment',
      entityId: '0192f3a4-0000-7000-8000-0000000000cc',
      title: '旅行.mp4',
      code: 'storage_full',
      now: 1,
    );
    await tester.pumpAndSettle();
    expect(find.text('「旅行.mp4」上传失败：附件总容量已达上限。笔记里显示为「附件不可用」，可以删掉。'), findsOneWidget);
  });

  testWidgets('设置：缓存上限、清空缓存、Wi-Fi 下预先下载图片', (tester) async {
    await pumpLoggedIn(tester);
    await openSettings(tester, 'sync');
    // 附件一节在应用锁、同步下面，按需建：滚到它，停在屏幕中间（别在底部的标签栏下面）
    final row = find.byKey(const Key('settings-cache-limit'));
    await tester.scrollUntilVisible(row, 300, scrollable: find.byType(Scrollable).first);
    await Scrollable.ensureVisible(tester.element(row), alignment: 0.5);
    await tester.pumpAndSettle();
    expect(find.text('1 GB'), findsOneWidget);
    await tapKey(tester, 'settings-cache-limit');
    await tapKey(tester, 'cache-limit-${512 * 1024 * 1024}');
    await settleIo(tester);
    expect(find.text('512 MB'), findsOneWidget);
    expect(find.text('已用 0 B'), findsOneWidget);

    await tapKey(tester, 'settings-clear-cache');
    await tapKey(tester, 'settings-clear-cache-confirm');
    await settleIo(tester, until: () => find.text('已清空缓存').evaluate().isNotEmpty);
    await tester.pump(const Duration(seconds: 3));

    final toggle = find.byKey(const Key('settings-prefetch-images'));
    expect(tester.widget<CupertinoSwitch>(toggle).value, isTrue);
    await tester.tap(toggle);
    await tester.pumpAndSettle();
    expect(tester.widget<CupertinoSwitch>(toggle).value, isFalse);
  });
}
