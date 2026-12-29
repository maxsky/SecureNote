// M12 阶段 6：接收别的 App 分享来的内容（「保存到 SecureNote」，docs/15-mobile-client.md 第 5.10 节），和上传时让 App 活着
// （第 5.11 节，2026-12-06 定的）。分享由测试送进假的平台（support/fake_share.dart），正文由假的编辑页拼。
// 走一遍：文字和标题填好、保存后回到对方并提示；文件的小图、提前标出的不合格、去掉一个、选文件夹，存好的笔记引用合格的附件、
// 都传上去，不合格的保存后说明；取消；没有实例时提示先连接；新的分享换掉开着的这一份；私密笔记本解锁着时能选它
// （选了就有截屏保护），存进去的是私密的；上传时开着保活、传完关掉，第一次加附件时问能不能显示通知；系统 WebView 用不了时
// 存成 Markdown 笔记（正文由 Dart 版拼，lib/domain/receive/markdown_compose.dart）。
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/platform/share_platform.dart';
import 'package:sn_crypto/sn_crypto.dart' show SnCrypto;
import 'package:sn_store/sn_store.dart';

import 'support/app_harness.dart';
import 'support/fake_editor.dart';
import 'support/fake_instance.dart';
import 'support/fake_vault.dart';
import 'support/library_helpers.dart';

const vaultPassword = 'vault pass 123';

/// 一张能解码的 1×1 PNG（列表里的小图）
final png = Uint8List.fromList(
  base64Decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),
);

String controllerText(WidgetTester tester, String key) =>
    tester.widget<CupertinoTextFormFieldRow>(find.byKey(Key(key))).controller!.text;

Future<void> deliver(
  WidgetTester tester,
  Harness h,
  IncomingShare share, {
  Map<int, List<int>> files = const {},
  Map<int, Uint8List> thumbs = const {},
}) async {
  h.sharing.deliver(share, files: files, thumbs: thumbs);
  await settleIo(tester, until: () => find.byKey(const Key('receive-save')).evaluate().isNotEmpty);
  await tester.pumpAndSettle();
}

/// 点「保存」，等回到对方
Future<void> save(WidgetTester tester, Harness h) async {
  final before = h.sharing.toBackCount;
  await tester.tap(find.byKey(const Key('receive-save')));
  await settleIo(
    tester,
    until: () => h.sharing.toBackCount > before || find.byKey(const Key('receive-skipped')).evaluate().isNotEmpty,
  );
  // 说明框弹着时后面的按钮还在转圈，等不到静止；回到对方了就等页面退场
  if (h.sharing.toBackCount > before) {
    await tester.pumpAndSettle();
  } else {
    await tester.pump(const Duration(milliseconds: 500));
  }
}

void main() {
  late SnCrypto crypto;

  setUpAll(() async {
    crypto = await SnCrypto.init();
  });

  testWidgets('文字和标题：填好了，保存后存成一篇笔记，回到对方并提示；页面关掉、这次分享不留着', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    await deliver(tester, h, const IncomingShare(id: 's1', text: '看看这篇：https://example.com/a', subject: '一篇文章'));
    expect(find.text('保存到 SecureNote'), findsWidgets);
    expect(controllerText(tester, 'receive-title'), '一篇文章');
    expect(controllerText(tester, 'receive-body'), '看看这篇：https://example.com/a');
    expect(find.byKey(const Key('receive-space')), findsNothing, reason: '私密笔记本没解锁，不能选');
    expect(find.byKey(const Key('receive-instance')), findsNothing, reason: '只有一个实例');
    await tester.enterText(find.byKey(const Key('receive-body')), '看看这篇：https://example.com/a\n\n补一句');
    await save(tester, h);

    final note = await noteTitled(h, '一篇文章');
    final db = storeOf(h);
    final content = (await db.contentById(note.id))!;
    expect(content.markdown, contains('补一句'));
    expect(editor.composed.single['format'], 'rich', reason: '默认的笔记类型');
    expect(h.sharing.toasts, ['已保存到 SecureNote']);
    expect(h.sharing.toBackCount, 1);
    expect(find.byKey(const Key('receive-save')), findsNothing);
    expect(h.sharing.released, ['s1']);
    expect(h.keepAlive.asks, 0, reason: '没有附件，不问通知');
  });

  testWidgets('文件：小图、提前标出不合格的、去掉一个、选文件夹；存好的笔记引用合格的，都传上去；不合格的保存后说明；'
      '上传时开着保活、传完关掉；第一次加附件时问通知', (tester) async {
    final editor = FakeEditorRuntime();
    late AttachmentServer instance;
    final h = await pumpLoggedIn(
      tester,
      editor: editor,
      prepare: (h) => instance = AttachmentServer(h.server, maxBytes: 1000, allowVideo: false),
    );
    final db = storeOf(h);
    await deliver(
      tester,
      h,
      const IncomingShare(
        id: 's2',
        text: '海边',
        items: [
          SharedItem(index: 0, name: 'IMG_1.png', mime: 'image/png', size: 500),
          SharedItem(index: 1, name: 'report.pdf', mime: 'application/pdf', size: 64),
          SharedItem(index: 2, name: 'huge.png', mime: 'image/png', size: 4000),
          SharedItem(index: 3, name: 'clip.mp4', mime: 'video/mp4', size: 300),
          // 大小不知道：复制时才发现太大
          SharedItem(index: 4, name: 'notes.txt', mime: 'text/plain'),
        ],
      ),
      files: {
        0: List.filled(500, 7),
        1: List.filled(64, 1),
        2: List.filled(4000, 2),
        3: List.filled(300, 3),
        4: List.filled(2000, 4),
      },
      thumbs: {0: png},
    );
    expect(find.text('附件（5）'), findsOneWidget);
    expect(
      find.descendant(of: find.byKey(const Key('receive-item-0')), matching: find.byType(Image)),
      findsOneWidget,
      reason: '图片有小图',
    );
    expect(find.text('超过单个附件的大小上限（1000 B）'), findsOneWidget, reason: '提前知道的不合格标红');
    expect(find.text('此实例不允许上传视频'), findsOneWidget);
    expect(find.text('标红的文件不会加进笔记。'), findsOneWidget);

    await tester.tap(find.byKey(const Key('receive-remove-1')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('receive-item-1')), findsNothing);
    expect(find.text('附件（4）'), findsOneWidget);

    await tapKey(tester, 'receive-folder');
    await tapKey(tester, 'folder-picker-$syncFolderId');
    expect(
      find.descendant(of: find.byKey(const Key('receive-folder')), matching: find.text('工作')),
      findsOneWidget,
      reason: '位置是选的文件夹',
    );
    await save(tester, h);

    // 不合格的说明：太大的（提前知道的、复制时才知道的）、视频
    expect(find.byKey(const Key('receive-skipped')), findsOneWidget);
    expect(find.text('有 3 个文件没有加进笔记'), findsOneWidget);
    expect(find.textContaining('「notes.txt」：超过单个附件的大小上限'), findsOneWidget);
    await tester.tap(find.text('好'));
    await settleIo(tester, until: () => h.sharing.toBackCount == 1);
    await tester.pumpAndSettle();

    final note = (await (db.select(
      db.notes,
    )..where((t) => t.folderId.equals(syncFolderId))).get()).firstWhere((row) => row.id != syncNoteId);
    final content = (await db.contentById(note.id))!;
    final ids = (jsonDecode(content.attachmentIds!) as List).cast<String>();
    expect(ids, hasLength(1), reason: '只有合格的那张图');
    expect(h.sharing.copies.map((c) => c.$2), [0, 4], reason: '提前知道不合格的不复制');
    expect(editor.composed.single['text'], '海边');
    // 排进队列、传上去
    await settleIo(tester, until: () => instance.files.containsKey(ids.single));
    expect(instance.files[ids.single], List.filled(500, 7));
    await settleIo(tester);
    expect(await db.select(db.uploads).get(), isEmpty);
    // 暂存里不留明文
    final scratch = Directory('${h.attachments.dir.path}/scratch');
    expect(scratch.existsSync() ? scratch.listSync() : const [], isEmpty);
    // 保活：问过一次通知，上传时开着、传完关掉，通知里没有文件名
    expect(h.keepAlive.asks, 1);
    expect(h.keepAlive.holds, isNotEmpty);
    expect(h.keepAlive.holds.first.$1, startsWith('正在上传 1 个文件'));
    expect(h.keepAlive.holds.every((hold) => !hold.$1.contains('IMG_1')), isTrue);
    expect(h.keepAlive.holding, isFalse, reason: '传完就关了');
  });

  testWidgets('系统 WebView 用不了：页面上说明会存成 Markdown 笔记，正文由 Dart 版拼，附件照样加进去、传上去', (tester) async {
    late AttachmentServer instance;
    // 不给编辑页：和系统 WebView 低于 126 时一样
    final h = await pumpLoggedIn(tester, prepare: (h) => instance = AttachmentServer(h.server));
    final db = storeOf(h);
    await deliver(
      tester,
      h,
      const IncomingShare(
        id: 's9',
        text: '# 不是标题 https://example.com/a_b',
        subject: '旧手机',
        items: [
          SharedItem(index: 0, name: 'IMG_1.png', mime: 'image/png', size: 500),
          SharedItem(index: 1, name: 'report.pdf', mime: 'application/pdf', size: 64),
        ],
      ),
      files: {0: List.filled(500, 7), 1: List.filled(64, 1)},
    );
    expect(find.byKey(const Key('receive-markdown-only')), findsOneWidget);
    expect(find.textContaining('会存成 Markdown 笔记。本机上显示源码'), findsOneWidget);
    await save(tester, h);

    final note = await noteTitled(h, '旧手机');
    expect(note.format, 'markdown');
    final content = (await db.contentById(note.id))!;
    final ids = (jsonDecode(content.attachmentIds!) as List).cast<String>();
    expect(ids, hasLength(2));
    expect(
      content.markdown,
      '\\# 不是标题 [https://example.com/a\\_b](https://example.com/a_b)\n\n'
      '![IMG_1](sn-attachment:${ids[0]})\n\n'
      '[report.pdf](sn-attachment:${ids[1]})',
    );
    expect(content.doc, isNull);
    expect(note.excerpt, '# 不是标题 https://example.com/a_b report.pdf');
    expect(h.sharing.toasts, ['已保存到 SecureNote']);
    await settleIo(tester, until: () => ids.every(instance.files.containsKey));
    expect(instance.files[ids[1]], List.filled(64, 1));
  });

  testWidgets('取消：什么都不存，回到对方；没有实例时提示先连接；新的分享换掉开着的这一份', (tester) async {
    final editor = FakeEditorRuntime();
    final h = await pumpLoggedIn(tester, editor: editor);
    final db = storeOf(h);
    final before = (await db.select(db.notes).get()).length;
    await deliver(tester, h, const IncomingShare(id: 's3', text: '第一份', subject: '旧的'));
    // 开着时又来一份：换成新的，旧的不再留着
    await deliver(tester, h, const IncomingShare(id: 's4', text: '第二份', subject: '新的'));
    expect(controllerText(tester, 'receive-title'), '新的');
    expect(controllerText(tester, 'receive-body'), '第二份');
    expect(h.sharing.released, contains('s3'));
    await tester.tap(find.byKey(const Key('receive-cancel')));
    await settleIo(tester, until: () => h.sharing.toBackCount == 1);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('receive-save')), findsNothing);
    expect((await db.select(db.notes).get()).length, before);
    expect(h.sharing.toasts, isEmpty);
    expect(h.sharing.released, containsAll(['s3', 's4']));
    expect(editor.composed, isEmpty);
  });

  testWidgets('还没有实例：提示先连接，不打开保存页', (tester) async {
    final h = await pumpApp(tester);
    h.sharing.deliver(const IncomingShare(id: 's5', text: '一段文字'));
    await settleIo(tester);
    expect(find.byKey(const Key('receive-save')), findsNothing);
    expect(find.text('先连接一个实例，才能保存分享来的内容。'), findsOneWidget);
    expect(h.sharing.released, ['s5']);
  });

  testWidgets('私密笔记本解锁着：可以选它，选了就有截屏保护；存进去的笔记和附件是私密的', (tester) async {
    final editor = FakeEditorRuntime();
    late VaultServer vault;
    late AttachmentServer instance;
    final h = await pumpLoggedIn(
      tester,
      crypto: crypto,
      editor: editor,
      prepare: (h) async {
        vault = VaultServer(h.server, crypto);
        instance = AttachmentServer(h.server, vaultUnlocked: () => vault.unlocked);
        await vault.seed(password: vaultPassword);
      },
    );
    await openVault(tester);
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tester.tap(find.byKey(const Key('vault-unlock-submit')));
    await settleIo(tester, until: () => find.byKey(const Key('vault-banner')).evaluate().isNotEmpty);
    await settleIo(tester);
    await tapKey(tester, 'tab-notes');
    final db = storeOf(h);
    final normalBefore = (await db.select(db.notes).get()).length;

    await deliver(
      tester,
      h,
      const IncomingShare(
        id: 's6',
        text: '私密的一张',
        items: [SharedItem(index: 0, name: 'IMG_2.png', mime: 'image/png', size: 300)],
      ),
      files: {0: List.filled(300, 9)},
    );
    expect(find.byKey(const Key('receive-space')), findsOneWidget);
    expect(h.window.secure, isFalse);
    await tester.tap(find.text('私密笔记本').last);
    await tester.pumpAndSettle();
    expect(h.window.secure, isTrue, reason: '页面上有私密笔记本的文件夹名：和私密页面一样有截屏保护');
    await save(tester, h);

    // 推送是攒一会儿再推的
    await tester.pump(const Duration(seconds: 5));
    await settleIo(tester, until: () => vault.pushed.any((m) => m['type'] == 'note.create'));
    expect((await db.select(db.notes).get()).length, normalBefore, reason: '没有存进普通区');
    expect(await db.select(db.vaultNotes).get(), isNotEmpty);
    expect(pushedContains(vault, '私密的一张'), isFalse, reason: '推上去的是密文');
    await settleIo(tester, until: () => instance.files.isNotEmpty);
    final uploaded = instance.files.values.single;
    expect(uploaded, isNot(List.filled(300, 9)), reason: '附件是加密之后传的');
    expect(instance.inits.single['scope'], 'vault');
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
    expect(h.window.secure, isFalse, reason: '离开之后截屏保护交还给路由');
  });
}
