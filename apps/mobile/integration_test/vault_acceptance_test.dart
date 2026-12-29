// M11 的验收：断网时可以用指纹解锁，并查看已同步的私密笔记；上锁后本地没有明文残留。
// 由 tool/acceptance.py 跑（它起一个开了附件的全新实例、转发端口，经 tool/screens.py 跑这条测试）：
//   uv run --no-project python3.13 tool/acceptance.py --vault
// 模拟器要设了锁屏密码、录了 1 号手指（securenote-m9：Android 17，PIN 1111）。真机（ANDROID_SERIAL 设成手机）上指纹由人来按：
// 指纹框弹出来时按一下，测试等得久一些；私密页面开着截屏保护，真机上设备里截的图是黑的。
// tool/screens.py 看到 `SNWEB` 让电脑上的「Web」（tool/web-actor.ts）做事，`SNNET offline|online` 去掉、恢复端口转发，
// `SNFINGER` 按手指（真机上提示人按），`SNHOST` 在电脑上用 adb 查 App 的目录和 logcat。
//
// 走一遍：
// 1. 「Web」（web-actor.ts vault-seed，用的是 Web 自己的代码）建私密笔记本、文件夹和两篇富文本笔记，其中一篇引用一张
//    加密上传的图。名称、标题、正文、图片的字节、二级密码每次都随机，下面拿它们当明文的标记；
// 2. App 登录，从笔记首页进私密笔记本，用二级密码解锁（真的 Argon2id），同步下来；打开「体检报告」，图显示出来；
// 3. 设置 · 私密笔记本：打开指纹解锁（按手指）；立即上锁（联网时，服务端也上锁）；
// 4. 断网：切回「笔记」（里面开着私密笔记本），指纹框自动弹出，按手指解开；打开「体检报告」，图显示出来（缓存里的密文现解密）；
//    打开「银行卡备忘」：断网时只读，不能改（D46）；
// 5. 联网：开着的编辑页恢复编辑，改正文、插入一张图；同步时服务端没有解锁态，用设备凭据续上；图传上去，改动推上去；
// 6. 「Web」（web-actor.ts vault-dump）用二级密码解开：文件夹、两篇笔记、两张图都和 App 里的一致；
// 7. 上锁，找明文：
//    - 本地库的每张表的每一列（库整个是加密的，读文件看不出来，要从库里读），全文索引用 MATCH 查；
//    - 电脑上用 run-as 读 App 数据目录里的每个文件（含 WebView 的目录、缓存、临时目录）、外部存储里 App 的目录，
//      文字按 UTF-8 和 UTF-16 找（WebView 的存储用 UTF-16）；
//    - logcat；
// 8. 移除实例。
// 没有指纹硬件的设备只用二级密码：第 3 步设置里没有这一项；第 4 步断网时用二级密码解不开、
// 页面上说明要联网，联网解开后再断网，接着看和改。
// SN_PASSWORD_ONLY=true（tool/acceptance.py --password-only）：有指纹硬件也照这样只用二级密码。Android 10 的模拟器要这样跑：
// 它的指纹 HAL 存不下录入的指纹、authenticatorId 总是 0，系统建不出要按指纹的密钥（App 提示先录指纹）。
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:crypto/crypto.dart' as hash;
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:drift/drift.dart' show Variable;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/core/editor/editor_runtime.dart';
import 'package:securenote/core/platform/attachment_platform.dart';
import 'package:securenote/domain/attachments/attachments.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
import 'package:securenote/domain/instances/instance_api.dart';
import 'package:securenote/domain/library/library_actions.dart';
import 'package:securenote/domain/library/space.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/domain/vault/vault_session.dart';
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_api/sn_api.dart';
import 'package:sn_store/sn_store.dart';

import 'editor_test.dart' show password, removeInstance;
import 'support/vault_entry.dart';
import 'support/settings_nav.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const physical = bool.fromEnvironment('SN_PHYSICAL');
const passwordOnly = bool.fromEnvironment('SN_PASSWORD_ONLY');
const package = 'cc.maxsky.securenote';

void log(String line) {
  // ignore: avoid_print
  print(line);
}

AppLifecycleState? get lifecycle => WidgetsBinding.instance.lifecycleState;

bool present(String key) => find.byKey(Key(key)).evaluate().isNotEmpty;

/// 等到条件成立，只用计时器等、不 pump（指纹框开着时 App 不在前台，pump 等不到下一帧）。帧策略是 fullyLive
Future<void> waitFor(
  Future<bool> Function() done, {
  required String what,
  Duration timeout = const Duration(seconds: 90),
}) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await Future<void>.delayed(const Duration(milliseconds: 250));
    if (await done()) return;
  }
  fail('timed out: $what');
}

/// 截一张图：打印标记，等 tool/screens.py 截完。[host]：从电脑上截（系统的指纹框在设备里截屏是黑的）
Future<void> shot(WidgetTester tester, String name, {bool host = false}) async {
  if (!host) await tester.pumpAndSettle();
  log('${host ? 'SNHOSTSHOT' : 'SNSHOT'} $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

Future<void> tapKey(WidgetTester tester, String key) async {
  await tester.tap(find.byKey(Key(key)));
  await tester.pumpAndSettle();
}

Future<void> back(WidgetTester tester) async {
  await tester.tap(find.byType(CupertinoNavigationBarBackButton).last);
  await tester.pumpAndSettle();
}

Future<void> scrollTo(WidgetTester tester, String key) async {
  await tester.scrollUntilVisible(find.byKey(Key(key)), 200, scrollable: find.byType(Scrollable).first);
  await Scrollable.ensureVisible(tester.element(find.byKey(Key(key))), alignment: 0.5);
  await tester.pumpAndSettle();
}

/// 等系统的指纹框盖上来（App 失去焦点），截一张
Future<void> waitForPrompt(WidgetTester tester, String name) async {
  await waitFor(() async => lifecycle != AppLifecycleState.resumed, what: 'prompt $name');
  await Future<void>.delayed(const Duration(seconds: 1));
  await shot(tester, name, host: true);
}

/// 按手指（模拟器上由 tool/screens.py 按 1 号手指；真机上等人按），等指纹框关上
Future<void> touchFinger(WidgetTester tester) async {
  log('SNFINGER');
  await waitFor(
    () async => lifecycle == AppLifecycleState.resumed,
    what: 'finger accepted',
    timeout: physical ? const Duration(minutes: 5) : const Duration(seconds: 90),
  );
  await tester.pumpAndSettle();
}

/// 一张 [width]×[height] 的 PNG，随机的色块：每次的字节都不一样，压缩后也不会有大段重复
Future<Uint8List> noisyPng(int width, int height) async {
  final random = Random.secure();
  final recorder = ui.PictureRecorder();
  final canvas = ui.Canvas(recorder);
  for (var i = 0; i < 600; i++) {
    canvas.drawRect(
      ui.Rect.fromLTWH(
        random.nextDouble() * width,
        random.nextDouble() * height,
        4 + random.nextDouble() * 40,
        4 + random.nextDouble() * 40,
      ),
      ui.Paint()..color = ui.Color(0xFF000000 | random.nextInt(0xFFFFFF)),
    );
  }
  final image = await recorder.endRecording().toImage(width, height);
  final data = await image.toByteData(format: ui.ImageByteFormat.png);
  return data!.buffer.asUint8List();
}

List<int> randomBytes(int length) {
  final random = Random.secure();
  return [for (var i = 0; i < length; i++) random.nextInt(256)];
}

String hexOf(List<int> bytes) => [for (final byte in bytes) byte.toRadixString(16).padLeft(2, '0')].join();

List<int> bytesOfHex(String hex) => [
  for (var i = 0; i + 1 < hex.length; i += 2) int.parse(hex.substring(i, i + 2), radix: 16),
];

/// [haystack] 里有没有 [needle]
bool containsBytes(List<int> haystack, List<int> needle) {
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
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy =
      LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('M11 验收：断网时用指纹解锁、看已同步的私密笔记，联网后和 Web 一致；上锁后本地没有明文', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final temp = await getTemporaryDirectory();
    var queries = 0;

    /// 让电脑上的「Web」做一件事（tool/web-actor.ts），读它写回来的结果，读完就删（里面有明文）
    Future<Map<String, Object?>> web(String command) async {
      final file = File('${temp.path}/web/$command.json');
      if (file.existsSync()) file.deleteSync();
      log('SNWEB $package $command');
      await waitFor(
        () async => file.existsSync(),
        what: 'web $command (run the test through tool/acceptance.py)',
        timeout: const Duration(minutes: 3),
      );
      final result = (jsonDecode(file.readAsStringSync()) as Map).cast<String, Object?>();
      file.deleteSync();
      if (result['error'] case final error?) fail('web-actor $command: $error');
      return result;
    }

    /// 在电脑上用 adb 查一下（tool/screens.py 的 host_query），等结果写回来
    Future<Map<String, Object?>> host(String query, [List<String> args = const []]) async {
      final name = 'q${++queries}';
      final file = File('${temp.path}/host/$name.json');
      log('SNHOST $package $name $query ${args.join(' ')}'.trimRight());
      await waitFor(
        () async => file.existsSync(),
        what: 'host $query (run the test through tool/screens.py)',
        timeout: const Duration(minutes: 5),
      );
      final result = (jsonDecode(file.readAsStringSync()) as Map).cast<String, Object?>();
      file.deleteSync();
      if (result['error'] case final error?) fail('host $query: $error');
      return result;
    }

    // ---- App：连接、登录
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tapKey(tester, 'connect-next');
    await waitFor(() async => present('login-password'), what: 'login');
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tapKey(tester, 'login-submit');
    await waitFor(() async => find.byType(LibraryPage).evaluate().isNotEmpty, what: 'library');
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    final db = (await container.read(currentStoreProvider.future))!;
    Future<VaultStatus> serverStatus() => container.read(instanceApiProvider)((api) => api.vault.getVault());
    Future<List<PendingRow>> queued() => db.select(db.pendingMutations).get();
    await waitFor(() async => (await db.readState()).attachmentsEnabled == true, what: 'capabilities');
    await waitFor(() async => container.read(editorEngineProvider) is! EditorWarming, what: 'webview warm');
    // 系统的 WebView 太旧时（Android 14 模拟器上的是 113）没有编辑器：笔记页只说明，改动和插入图片走同一套加密写入，不经过编辑器
    final editor = container.read(editorEngineProvider) is EditorReady;
    if (!editor) log('the editor is unavailable (system WebView too old): edits go through the library writer');
    WebEditorRuntime runtime() => (container.read(editorEngineProvider) as EditorReady).runtime as WebEditorRuntime;
    Future<Object?> js(String script) => runtime().controller.runJavaScriptReturningResult(script);
    Future<num> jsNumber(String script) async => num.tryParse('${await js(script)}') ?? -1;

    /// 阅读视图里的图显示出来了（宽是 [width]）。没有编辑器时只看笔记页上的说明
    Future<void> imageShown(int width, String what) => editor
        ? waitFor(
            () async => await jsNumber("document.querySelector('.sn-host.is-viewer img')?.naturalWidth ?? 0") == width,
            what: what,
          )
        : waitFor(() async => present('note-webview-unavailable') && present('vault-note-badge'), what: what);

    // ---- 1. 「Web」建私密笔记本和里面的东西
    final seed = await web('vault-seed');
    final vaultPassword = seed['vault_password']! as String;
    final tag = seed['tag']! as String;
    final folder = (seed['folder']! as Map).cast<String, Object?>();
    final folderId = folder['id']! as String;
    final notes = [for (final note in seed['notes']! as List) (note as Map).cast<String, Object?>()];
    final checkup = notes[0];
    final card = notes[1];
    final checkupId = checkup['id']! as String;
    final cardId = card['id']! as String;
    final image = (seed['image']! as Map).cast<String, Object?>();
    final editText = '断网时补的一句：密码器在书房的抽屉里 $tag';
    // 明文的标记：文字按 UTF-8 和 UTF-16 找，图片找明文中间的一段字节
    final textMarkers = <String>[
      folder['name']! as String,
      for (final note in notes) ...[note['title']! as String, ...(note['lines']! as List).cast<String>()],
      editText,
      vaultPassword,
      tag,
    ];
    final byteMarkers = <List<int>>[bytesOfHex(image['sample']! as String)];
    log('web created the vault: folder, 2 notes, 1 image (${image['size']} bytes)');

    // ---- 2. 从笔记首页进私密笔记本，用二级密码解锁，同步下来；打开「体检报告」，图显示出来
    await openVault(tester);
    await waitFor(() async => present('vault-password'), what: 'unlock page');
    await shot(tester, '10-unlock-page');
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.tap(find.byKey(const Key('vault-unlock-submit')));
    await waitFor(() async => present('vault-banner'), what: 'unlocked with the vault password');
    await waitFor(
      () async => present('folder-$folderId') && present('note-$cardId'),
      what: 'vault synced',
      timeout: const Duration(minutes: 2),
    );
    await tester.pumpAndSettle();
    await shot(tester, '11-unlocked');
    await tapKey(tester, 'folder-$folderId');
    await tapKey(tester, 'note-$checkupId');
    await imageShown(300, 'private image (online)');
    await shot(tester, '12-note-image');
    await back(tester);
    await back(tester);

    // ---- 3. 设置 · 私密笔记本：打开指纹解锁；立即上锁（联网，服务端也上锁）
    await openSettings(tester, 'security');
    await scrollTo(tester, 'settings-vault-lock');
    final fingerprint = !passwordOnly && present('settings-vault-fingerprint-row');
    if (fingerprint) {
      await tester.tap(find.byKey(const Key('settings-vault-fingerprint')));
      await waitForPrompt(tester, '20-enable-prompt');
      await touchFinger(tester);
      await waitFor(() async => container.read(vaultSessionProvider).deviceUnlock == true, what: 'fingerprint on');
      expect((await serverStatus()).deviceUnlock, isTrue);
    } else {
      log('no fingerprint unlock on this device: the vault password only');
    }
    await shot(tester, '21-settings-vault');
    await tapKey(tester, 'settings-vault-lock');
    expect((await serverStatus()).unlocked, isFalse);

    // ---- 4. 断网：解开（指纹；没有指纹解锁的先看二级密码解不开），看图；另一篇打得开、不能改
    log('SNNET offline');
    await Future<void>.delayed(const Duration(seconds: 2));
    await tester.tap(find.byKey(const Key('tab-notes')));
    if (fingerprint) {
      await waitForPrompt(tester, '30-offline-prompt');
      await touchFinger(tester);
      await waitFor(() async => present('vault-banner'), what: 'unlocked offline by fingerprint');
    } else {
      await tester.pumpAndSettle();
      await waitFor(() async => present('vault-password'), what: 'unlock page (offline)');
      await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
      FocusManager.instance.primaryFocus?.unfocus();
      await tester.tap(find.byKey(const Key('vault-unlock-submit')));
      await waitFor(() async => present('vault-unlock-error'), what: 'the vault password needs the network');
      await tester.pumpAndSettle();
      expect(present('vault-banner'), isFalse);
      await shot(tester, '30-offline-password');
      log('SNNET online');
      await Future<void>.delayed(const Duration(seconds: 2));
      // 断网时解锁失败，输入框里的密码留着（M12 阶段 1 起，和 Web 一样），这里照样再输一遍。
      // 先点一下输入框：上面收起了键盘，输入连接断了，
      // 同一个输入框上 enterText 不会再连上（flutter_test 按输入框判断要不要重新连）
      await tester.tap(find.byKey(const Key('vault-password')));
      await tester.pump();
      await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
      FocusManager.instance.primaryFocus?.unfocus();
      await tester.tap(find.byKey(const Key('vault-unlock-submit')));
      final started = DateTime.now();
      var shots = 0;
      await waitFor(() async {
        final error = find.byKey(const Key('vault-unlock-error'));
        if (error.evaluate().isNotEmpty) {
          final texts = [
            for (final text in tester.widgetList<Text>(find.descendant(of: error, matching: find.byType(Text))))
              text.data ?? text.textSpan?.toPlainText() ?? '',
          ];
          fail('unlock online failed: ${texts.join(' ')}');
        }
        final seconds = DateTime.now().difference(started).inSeconds;
        if (seconds >= 10 && shots == 0 || seconds >= 45 && shots == 1) {
          shots++;
          log('still locked after ${seconds}s');
          await shot(tester, '30b-online-retry-$shots', host: true);
        }
        return present('vault-banner');
      }, what: 'unlocked with the vault password (online)');
      log('unlocked online after ${DateTime.now().difference(started).inMilliseconds} ms');
      log('SNNET offline');
      await Future<void>.delayed(const Duration(seconds: 2));
    }
    await tester.pumpAndSettle();
    await shot(tester, '31-offline-unlocked');
    await tapKey(tester, 'folder-$folderId');
    await tapKey(tester, 'note-$checkupId');
    await imageShown(300, 'private image (offline, from the cached ciphertext)');
    await shot(tester, '32-offline-note-image');
    await back(tester);
    await back(tester);

    final photoBytes = await noisyPng(640, 480);
    byteMarkers.add(photoBytes.sublist(photoBytes.length ~/ 2, photoBytes.length ~/ 2 + 48));
    final photoFile = File('${temp.path}/${DateTime.now().microsecondsSinceEpoch}-手机拍的收据.png')
      ..writeAsBytesSync(photoBytes);
    final uploader = container.read(uploadControllerProvider.notifier);
    await tapKey(tester, 'note-$cardId');
    late final InsertedAttachment photo;
    if (editor) {
      // 断网时私密笔记只读（D46）：编辑器打得开，但不能改
      await tapKey(tester, 'note-edit');
      await waitFor(
        () async =>
            await js("document.querySelector('.sn-host.is-rich .ProseMirror[contenteditable=\"false\"]') !== null") ==
            true,
        what: 'read-only editor (offline)',
      );
      await shot(tester, '33-offline-read-only');
    }

    // ---- 5. 联网：开着的编辑页恢复编辑。服务端没有解锁态（上过锁），用设备凭据续上；图传上去，改动推上去
    log('SNNET online');
    await Future<void>.delayed(const Duration(seconds: 2));
    if (editor) {
      unawaited(container.read(syncControllerProvider.notifier).syncNow());
      await waitFor(
        () async =>
            await js("document.querySelector('.sn-host.is-rich .ProseMirror[contenteditable=\"true\"]') !== null") ==
            true,
        what: 'rich editor',
      );
      await js(
        "(() => { const pm = document.querySelector('.sn-host .ProseMirror'); pm.focus(); "
        'const range = document.createRange(); range.selectNodeContents(pm); range.collapse(false); '
        'const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })()',
      );
      await js('document.execCommand(${jsonEncode('insertParagraph')})');
      await js('document.execCommand(${jsonEncode('insertText')}, false, ${jsonEncode(editText)})');
      // 插入一张图：和工具栏选好文件之后走的是同一条路
      expect(await runtime().request('beginUpload', {'token': 'acceptance-0', 'name': '手机拍的收据.png'}), true);
      photo = await uploader.add(PickedFile(photoFile.path, '手机拍的收据.png'), noteId: cardId, space: Space.vault);
      await runtime().request('finishUpload', {'token': 'acceptance-0', 'attachment': photo.toJson()});
    } else {
      await waitFor(() async => present('note-webview-unavailable'), what: 'note page without the editor');
      photo = await uploader.add(PickedFile(photoFile.path, '手机拍的收据.png'), noteId: cardId, space: Space.vault);
      final line = (card['lines']! as List).single as String;
      final writer = await container.read(libraryActionsProvider(Space.vault)).writer();
      await writer.saveContent(
        cardId,
        NoteBody(
          format: 'rich',
          doc: jsonEncode({
            'type': 'doc',
            'content': [
              {
                'type': 'paragraph',
                'content': [
                  {'type': 'text', 'text': line},
                ],
              },
              {
                'type': 'paragraph',
                'content': [
                  {'type': 'text', 'text': editText},
                ],
              },
              {
                'type': 'image',
                'attrs': {'attachmentId': photo.id, 'alt': '手机拍的收据'},
              },
            ],
          }),
          markdown: '$line\n\n$editText\n\n![手机拍的收据](sn-attachment:${photo.id})\n',
          excerpt: line,
          schemaVersion: 3,
          attachmentIds: [photo.id],
        ),
      );
    }
    expect(photoFile.existsSync(), isFalse, reason: '选择器的副本加密后删掉了');
    await waitFor(
      () async =>
          (await db.vaultNoteById(cardId))!.contentVersion > 1 || (await queued()).any((r) => r.entityId == cardId),
      what: 'edit saved (encrypted)',
    );
    if (editor) await tapKey(tester, 'note-done');
    await back(tester);
    await container.read(syncControllerProvider.notifier).syncNow();
    await waitFor(
      () async => (await db.select(db.uploads).get()).isEmpty && (await queued()).isEmpty,
      what: 'uploaded and pushed',
      timeout: const Duration(minutes: 3),
    );
    expect((await serverStatus()).unlocked, isTrue);
    await shot(tester, '40-online-synced');

    // ---- 6. 「Web」解开，和 App 里的一致
    final dump = await web('vault-dump');
    final dumpFolders = [for (final item in dump['folders']! as List) (item as Map).cast<String, Object?>()];
    final dumpNotes = {
      for (final item in dump['notes']! as List) (item as Map)['id'] as String: item.cast<String, Object?>(),
    };
    final dumpFiles = {
      for (final item in dump['attachments']! as List) (item as Map)['id'] as String: item.cast<String, Object?>(),
    };
    expect(
      [for (final item in dumpFolders) (item['id'], item['name'], item['deleted'])],
      [(folderId, folder['name'], false)],
    );
    expect(dumpNotes.keys.toSet(), {checkupId, cardId});
    expect(dumpNotes[checkupId]!['title'], checkup['title']);
    expect(dumpNotes[checkupId]!['folder_id'], folderId);
    for (final line in (checkup['lines']! as List).cast<String>()) {
      expect(dumpNotes[checkupId]!['markdown'], contains(line));
    }
    final cardNote = dumpNotes[cardId]!;
    expect(cardNote['title'], card['title']);
    expect(cardNote['folder_id'], isNull);
    // App 改过（Web 建的是 1）。正文先推上去时图片还没传完，传完后由同步引擎按新的版本号再推一次（D43 阶段 6）
    expect(cardNote['content_version']! as int, greaterThan(1));
    expect(cardNote['markdown'], contains((card['lines']! as List).single as String));
    expect(cardNote['markdown'], contains(editText));
    expect(cardNote['markdown'], contains('sn-attachment:${photo.id}'));
    expect('${cardNote['doc']}', contains(photo.id));
    expect(dumpFiles.keys.toSet(), {image['id'], photo.id});
    expect(dumpFiles[image['id']]!['sha256'], image['sha256']);
    expect((dumpFiles[photo.id]!['name'], dumpFiles[photo.id]!['mime']), ('手机拍的收据.png', 'image/png'));
    expect(dumpFiles[photo.id]!['sha256'], hash.sha256.convert(photoBytes).toString());
    expect((dumpFiles[photo.id]!['width'], dumpFiles[photo.id]!['height']), (640, 480));
    log('web decrypted the vault: folder, 2 notes (the edit included), 2 images, all identical');

    // ---- 7. 上锁，找明文
    await tapKey(tester, 'vault-lock');
    await waitFor(() async => present('vault-unlock'), what: 'locked');
    await shot(tester, '50-locked');
    // 本地库：每张表的每一列
    final hits = <String>[];
    final tables = await db.customSelect("SELECT name FROM sqlite_master WHERE type = 'table'").get();
    var rows = 0;
    for (final table in tables) {
      final name = table.read<String>('name');
      for (final row in await db.customSelect('SELECT * FROM "$name"').get()) {
        rows++;
        for (final MapEntry(:key, :value) in row.data.entries) {
          final bytes = switch (value) {
            final String text => utf8.encode(text),
            final Uint8List blob => blob,
            _ => null,
          };
          if (bytes == null) continue;
          final text = utf8.decode(bytes, allowMalformed: true);
          for (final marker in textMarkers) {
            if (text.contains(marker)) hits.add('$name.$key has text marker ${textMarkers.indexOf(marker)}');
          }
          for (final marker in byteMarkers) {
            if (containsBytes(bytes, marker)) hits.add('$name.$key has image bytes ${byteMarkers.indexOf(marker)}');
          }
        }
      }
    }
    // 全文索引是无内容的 fts5（trigram）：表里读不出原文，拿标记去 MATCH
    for (final marker in [tag, ...textMarkers.where((marker) => marker.length >= 3)]) {
      final found = await db
          .customSelect(
            'SELECT rowid FROM note_fts WHERE note_fts MATCH ?',
            variables: [Variable.withString('"$marker"')],
          )
          .get();
      if (found.isNotEmpty) hits.add('note_fts matches text marker ${textMarkers.indexOf(marker)}');
    }
    expect(hits, isEmpty, reason: 'plaintext in the local database');
    // 读的确实是放着私密数据的那个库：密文都在
    expect(
      [
        for (final table in ['vault_folders', 'vault_notes', 'vault_contents', 'vault_attachments'])
          (await db.customSelect('SELECT count(*) AS n FROM $table').getSingle()).read<int>('n'),
      ],
      [1, 2, 2, 2],
    );
    log('database: ${tables.length} tables, $rows rows, no plaintext; the full-text index matches none of the markers');

    // 电脑上：App 的目录（run-as）和 logcat。对照：故意放进去的标记要找得到（UTF-8 和 UTF-16 各一个文件、logcat 一行），
    // 证明真的读到了、编码也对；私密的标记一个都不能有
    final markerArgs = [
      for (final marker in textMarkers) 't:${hexOf(utf8.encode(marker))}',
      for (final marker in byteMarkers) 'b:${hexOf(marker)}',
    ];
    // 对照的标记里不能有 [tag]（它本身也是标记）
    final canaries = ['对照的标记·文件 ${hexOf(randomBytes(6))}', '对照的标记·日志 ${hexOf(randomBytes(6))}'];
    final canaryDir = Directory('${temp.path}/acceptance-canary')..createSync(recursive: true);
    File('${canaryDir.path}/utf8.txt').writeAsStringSync(canaries[0]);
    File('${canaryDir.path}/utf16.bin').writeAsBytesSync([
      for (final unit in canaries[0].codeUnits) ...[unit & 0xFF, unit >> 8],
    ]);
    await host('log', [hexOf(utf8.encode(canaries[1]))]);
    final canaryArgs = [for (final canary in canaries) 't:${hexOf(utf8.encode(canary))}'];
    final real = markerArgs.length;
    List<String> found(Map<String, Object?> result) =>
        [for (final hit in (result['hits']! as List).cast<Map>()) '${hit['marker']}/${hit['encoding']}']..sort();

    final scan = await host('scan', [...markerArgs, ...canaryArgs]);
    log('files: ${scan['files']} files, ${scan['bytes']} bytes under ${scan['roots']}');
    expect(found(scan), ['$real/utf-16le', '$real/utf-8'], reason: 'only the canary files (no plaintext of the vault)');
    canaryDir.deleteSync(recursive: true);
    final logcat = await host('logcat', [...markerArgs, ...canaryArgs]);
    log('logcat: ${logcat['lines']} lines');
    expect(found(logcat), ['${real + 1}/utf-8'], reason: 'only the canary line (no plaintext of the vault)');

    // ---- 8. 移除实例，回到连接页（下一次从头开始）
    await tapKey(tester, 'tab-notes');
    await removeInstance(tester);
  });
}
