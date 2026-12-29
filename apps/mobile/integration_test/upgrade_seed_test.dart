// 升级测试的第一步（M12 阶段 8，docs/17-testing.md 第 10 节）：在旧版本的 App 上造数据，由 tool/upgrade.py 跑。
// 它把这个文件拷进旧版本的工作树、在那里 flutter test（构建、安装的就是旧版本的调试版），跑完不卸载 App；
// 接着装上这份代码的调试版、跑 integration_test/upgrade_check_test.dart 核对。
//   uv run --no-project python3.13 tool/upgrade.py [--app-ref <版本>]
//
// 所以这里只用旧版本也有的东西：App 的入口、界面上的 key、几个 provider（本地库、附件、上传、文件夹、编辑器），
// 和 tool/screens.py 的标记（SNWEB、SNNET、SNHOST、SNSHOT）。改这个文件时，要能和基准版本（docs/17-testing.md 第 10 节）的 App 一起编译。
//
// 造的数据：
// 1. 「Web」建普通区的文件夹、一篇引用普通附件（一张图）的笔记、一篇空着等插入附件的笔记，再建私密笔记本（一篇带加密的图）。
// 2. 连接、登录、同步；把普通的图和私密的图都取进缓存（旧版本里普通附件的缓存是明文）。私密笔记本用二级密码解锁。
// 3. 在私密笔记本里建一个文件夹、推上去。断网：普通区建一个文件夹（私密笔记本断网时不能写，D46，核对它拒绝）；在等插入附件的那篇里插入一个文件（排着等上传，旧版本里也是明文）。
// 4. 对照：在 App 的目录里找得到普通图片和插入的文件的明文（新版本装上之后应该找不到）。旧版本是 1.0.0 起、已经有 D44 的
//    （SN_OLD_ENCRYPTED，tool/upgrade.py 传），缓存本来就是加密的，对照换成找不到明文。
// 5. 要核对的东西写进 App 的文档目录 upgrade-seed.json（新版本装上之后还在），断着网结束。
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/core/editor/editor_runtime.dart';
import 'package:securenote/core/platform/attachment_platform.dart';
import 'package:securenote/domain/attachments/attachments.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
import 'package:securenote/domain/instances/instances_controller.dart';
import 'package:securenote/domain/library/library_actions.dart';
import 'package:securenote/domain/library/space.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;

const baseUrl = String.fromEnvironment('SN_BASE_URL');

/// 旧版本有没有 D44（tool/upgrade.py 看旧版本的代码里有没有库密钥的包装）：有的话缓存本来就是加密的，对照换成「找不到明文」
const oldEncrypted = bool.fromEnvironment('SN_OLD_ENCRYPTED');
const package = 'cc.maxsky.securenote';

/// 和 tool/test-password.ts 的 TEST_PASSWORD 一致
const password = 'correct horse battery staple 中文口令';

void log(String line) {
  // ignore: avoid_print
  print(line);
}

bool present(Finder finder) => finder.evaluate().isNotEmpty;

Finder byKey(String key) => find.byKey(Key(key));

/// 从首页进「最新」：放进文件夹的笔记不在首页上，那里列着全部。首页上没有这一行的版本不用进。
/// 返回进去了没有
Future<bool> openRecent(WidgetTester tester) async {
  if (!present(byKey('library-recent'))) return false;
  // 登录后首页是滑进来的，转场没走完时这一行还在屏幕外
  await settle(tester);
  await tap(tester, byKey('library-recent'));
  return true;
}

Map<String, Object?> mapOf(Object? value) => (value! as Map).cast<String, Object?>();

String hexOf(List<int> bytes) => [for (final b in bytes) b.toRadixString(16).padLeft(2, '0')].join();

/// 一直 pump，直到条件成立
Future<void> pumpUntil(
  WidgetTester tester,
  FutureOr<bool> Function() done, {
  required String what,
  Duration timeout = const Duration(seconds: 90),
}) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 200));
    if (await done()) return;
  }
  fail('timed out: $what');
}

/// 让转场动画走完。不用 pumpAndSettle：同步时的转圈一直在动，等不到「静止」
Future<void> settle(WidgetTester tester) async {
  for (var i = 0; i < 8; i++) {
    await tester.pump(const Duration(milliseconds: 150));
  }
}

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.tap(finder);
  await settle(tester);
}

Future<void> shot(WidgetTester tester, String name) async {
  await settle(tester);
  log('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

/// 等电脑上的 tool/screens.py 写回来的一个 JSON 文件（SNWEB、SNHOST 的结果），读完就删
Future<Map<String, Object?>> answer(File file, String what) async {
  final deadline = DateTime.now().add(const Duration(minutes: 3));
  while (!file.existsSync()) {
    if (DateTime.now().isAfter(deadline)) fail('$what: no answer (run the test through tool/upgrade.py)');
    await Future<void>.delayed(const Duration(milliseconds: 250));
  }
  final result = (jsonDecode(file.readAsStringSync()) as Map).cast<String, Object?>();
  file.deleteSync();
  if (result['error'] case final error?) fail('$what: $error');
  return result;
}

/// 让电脑上的「Web」（tool/web-actor.ts）做一件事
Future<Map<String, Object?>> web(String command) async {
  final file = File('${(await getTemporaryDirectory()).path}/web/$command.json');
  if (file.existsSync()) file.deleteSync();
  log('SNWEB $package $command');
  return answer(file, 'web $command');
}

var _queries = 0;

/// 在电脑上用 adb 查一下（tool/screens.py 的 host_query）
Future<Map<String, Object?>> host(String query, [List<String> args = const []]) async {
  final name = 'u${++_queries}';
  final file = File('${(await getTemporaryDirectory()).path}/host/$name.json');
  if (file.existsSync()) file.deleteSync();
  log('SNHOST $package $name $query ${args.join(' ')}'.trimRight());
  return answer(file, 'host $query');
}

/// 附件的全部明文（经回环服务给 WebView 的那条路）
Future<List<int>> readAll(NoteAttachmentResolver resolver, String id, {bool vault = false}) async {
  final source = await resolver(id, vault: vault);
  expect(source, isNotNull, reason: 'attachment $id (vault: $vault) is available');
  final bytes = BytesBuilder(copy: false);
  await for (final chunk in source!.read(0, source.size)) {
    bytes.add(chunk);
  }
  return bytes.takeBytes();
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy =
      LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('升级测试（第一步，旧版本）：造数据、断网留下没推上去的改动', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final seed = await web('upgrade-seed');
    final tag = seed['tag']! as String;
    final photo = mapOf(seed['photo']);
    final draft = mapOf(seed['draft']);
    final image = mapOf(seed['image']);
    final vault = mapOf(seed['vault']);
    final vaultFolder = mapOf(vault['folder']);
    final vaultImage = mapOf(vault['image']);
    final [checkup, card] = [for (final item in vault['notes']! as List) mapOf(item)];

    // ---- 连接、登录、同步
    await app.main();
    await pumpUntil(tester, () => present(byKey('connect-address')), what: 'the connect page');
    await tester.enterText(byKey('connect-address'), baseUrl);
    await tester.tap(byKey('connect-next'));
    await pumpUntil(tester, () => present(byKey('login-password')), what: 'the login page');
    await tester.enterText(byKey('login-password'), password);
    await tester.tap(byKey('login-submit'));
    await pumpUntil(
      tester,
      () => present(byKey('note-${photo['id']}')) || present(byKey('library-recent')),
      what: 'the library',
      timeout: const Duration(minutes: 2),
    );
    final inRecent = await openRecent(tester);
    await pumpUntil(
      tester,
      () => present(byKey('note-${photo['id']}')) && present(byKey('note-${draft['id']}')),
      what: 'the notes written on the web',
      timeout: const Duration(minutes: 2),
    );
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    final instanceId = container.read(instancesProvider).currentId!;
    final db = (await container.read(currentStoreProvider.future))!;
    await pumpUntil(tester, () async => (await db.readState()).attachmentsEnabled == true, what: 'capabilities');
    await shot(tester, 'upgrade-1-old-library');

    // ---- 普通的图取进缓存（旧版本里是明文），内容和「Web」传的一样
    final resolver = container.read(attachmentResolverProvider);
    await pumpUntil(
      tester,
      () async =>
          (await (db.select(
            db.attachments,
          )..where((t) => t.id.equals(image['id']! as String))).getSingleOrNull())?.status ==
          'committed',
      what: 'the image row synced',
    );
    expect(sha256.convert(await readAll(resolver, image['id']! as String)).toString(), image['sha256']);

    // ---- 私密笔记本：二级密码解锁，带图的那篇同步下来，图取进缓存（密文）。更早的 App 底部有「私密」标签；
    // 之后的入口在笔记首页（D53，现在是导航栏左边的盾牌）
    if (inRecent) await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);
    if (present(byKey('tab-vault'))) {
      await tap(tester, byKey('tab-vault'));
    } else {
      await tester.scrollUntilVisible(byKey('library-vault'), 200, scrollable: find.byType(Scrollable).first);
      await tap(tester, byKey('library-vault'));
    }
    await pumpUntil(tester, () => present(byKey('vault-password')), what: 'the vault unlock page');
    await tester.enterText(byKey('vault-password'), vault['vault_password']! as String);
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.tap(byKey('vault-unlock-submit'));
    await pumpUntil(
      tester,
      () => present(byKey('folder-${vaultFolder['id']}')) && present(byKey('note-${card['id']}')),
      what: 'the vault synced',
      timeout: const Duration(minutes: 2),
    );
    await pumpUntil(tester, () async {
      try {
        return sha256.convert(await readAll(resolver, vaultImage['id']! as String, vault: true)).toString() ==
            vaultImage['sha256'];
      } on TestFailure {
        return false;
      }
    }, what: 'the vault image decrypted');
    await shot(tester, 'upgrade-2-old-vault');

    // ---- 私密笔记本断网时不能写（D46），趁联网建一个文件夹、推上去
    final vaultFolderName = '旧版本建的私密文件夹 $tag';
    final vaultActions = container.read(libraryActionsProvider(Space.vault));
    final vaultFolderId = await vaultActions.createFolder(vaultFolderName);
    await container.read(syncControllerProvider.notifier).syncNow();
    await pumpUntil(
      tester,
      () async => (await db.select(db.pendingMutations).get()).isEmpty,
      what: 'the vault folder pushed',
    );

    // ---- 断网：普通区建一个文件夹，在等插入附件的那篇里插入一个文件
    log('SNNET offline');
    await Future<void>.delayed(const Duration(seconds: 2));
    final normalFolderName = '断网时建的 $tag';
    final normalFolderId = await container.read(libraryActionsProvider(Space.normal)).createFolder(normalFolderName);
    await expectLater(vaultActions.createFolder('断网时建不了'), throwsA(isA<LibraryActionException>()));

    await tap(tester, byKey('tab-notes'));
    await pumpUntil(tester, () => container.read(editorEngineProvider) is EditorReady, what: 'the editor webview');
    final runtime = (container.read(editorEngineProvider) as EditorReady).runtime as WebEditorRuntime;
    await openRecent(tester);
    await pumpUntil(tester, () => present(byKey('note-${draft['id']}')), what: 'the draft note row');
    await tap(tester, byKey('note-${draft['id']}'));
    await tap(tester, byKey('note-edit'));
    await pumpUntil(
      tester,
      () async =>
          await runtime.controller.runJavaScriptReturningResult("document.querySelector('.cm-content') !== null") ==
          true,
      what: 'the editor',
    );
    // 插入的文件：随机内容（每次不一样），拿中间的一段当明文的标记
    final random = Random.secure();
    final content = Uint8List.fromList([for (var i = 0; i < 256 * 1024; i++) random.nextInt(256)]);
    final insertedSha = sha256.convert(content).toString();
    final insertedSample = hexOf(content.sublist(content.length ~/ 2, content.length ~/ 2 + 48));
    final temp = await getTemporaryDirectory();
    final file = File('${temp.path}/upgrade-$tag.bin')..writeAsBytesSync(content);
    final insertedName = '断网时插入的文件 $tag.bin';
    expect(await runtime.request('beginUpload', {'token': 'upgrade', 'name': insertedName}), true);
    final inserted = await container
        .read(uploadControllerProvider.notifier)
        .add(PickedFile(file.path, insertedName), noteId: draft['id']! as String);
    await runtime.request('finishUpload', {'token': 'upgrade', 'attachment': inserted.toJson()});
    log('inserted ${inserted.id}');
    // add 把文件挪进了缓存；测试自己写的那份如果还在，删掉（不算 App 留下的明文）
    if (file.existsSync()) file.deleteSync();
    await shot(tester, 'upgrade-3-old-offline-insert');
    await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);

    // 没推上去的：普通区的文件夹、插入附件后的这篇；上传队列里一个文件
    await pumpUntil(tester, () async {
      final ids = {for (final row in await db.select(db.pendingMutations).get()) row.entityId};
      return ids.containsAll([normalFolderId, draft['id']! as String]);
    }, what: 'the offline changes queued');
    final pending = await db.select(db.pendingMutations).get();
    final uploads = await db.select(db.uploads).get();
    log('pending: ${[for (final row in pending) '${row.scope} ${row.type} ${row.entityId}']}');
    expect([for (final row in uploads) row.id], [inserted.id]);

    // ---- 对照：旧版本的缓存里找得到普通图片和插入的文件的明文
    final scan = await host('scan', ['b:${image['sample']}', 'b:$insertedSample']);
    final hits = {for (final hit in scan['hits']! as List) mapOf(hit)['marker']};
    log('scan before the upgrade: files=${scan['files']} bytes=${scan['bytes']} hits=${scan['hits']}');
    if (oldEncrypted) {
      expect(hits, isEmpty, reason: '旧版本（1.0.0 起有 D44）的缓存是加密的，找不到明文');
    } else {
      expect(hits, containsAll([0, 1]), reason: '旧版本的缓存里普通附件是明文（对照）');
    }

    // ---- 要核对的东西：写进文档目录，新版本装上之后还在
    final docs = await getApplicationDocumentsDirectory();
    File('${docs.path}/upgrade-seed.json').writeAsStringSync(
      jsonEncode({
        'instance_id': instanceId,
        'tag': tag,
        'folder': seed['folder'],
        'photo': photo,
        'draft': draft,
        'image': image,
        'vault_password': vault['vault_password'],
        'vault_folder': vaultFolder,
        'app_vault_folder': {'id': vaultFolderId, 'name': vaultFolderName},
        'vault_image': vaultImage,
        'vault_notes': [checkup, card],
        'offline': {
          'normal_folder': {'id': normalFolderId, 'name': normalFolderName},
          'inserted': {'id': inserted.id, 'name': insertedName, 'sha256': insertedSha, 'sample': insertedSample},
          'pending': pending.length,
        },
      }),
    );
    log('SNUPGRADE seeded: ${pending.length} pending changes, 1 queued upload; still offline');
  });
}
