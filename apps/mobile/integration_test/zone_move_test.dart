// M11 阶段 8：普通区和私密笔记本之间移动，在模拟器上对本机起的、带本地 R2 的全新实例跑（真的加解密、真的推送和
// 安全清除）：
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791 --attachments
//   adb reverse tcp:8791 tcp:8791
//   uv run --no-project python3.13 tool/screens.py --port 8791 --out build/screens/zone-move -- \
//     flutter test integration_test/zone_move_test.dart -d emulator-5554 --dart-define=SN_BASE_URL=http://localhost:8791
// 私密笔记本留在服务端上，每次要重新起实例。
//
// 走一遍：
// - App 登录、创建私密笔记本；「Web」（这台手机上另一个会话）自己用二级密码解锁、解开 Vault Key；
// - 「Web」在普通区建一篇带图片的笔记，给它建一个分享，做一份备份；一个文件夹（下面一个子文件夹，里面三篇，其中一篇
//   在回收站里）；一篇引用了不存在的附件的笔记；在私密笔记本里建一篇带附件的笔记。App 同步下来；
// - 移入那篇带图片的笔记，顺带删除全部备份：服务端普通区里没有它了（笔记、图片都是 404：安全清除立刻删了文件），
//   分享撤销了、备份没了；「Web」在私密流里拉到一篇新的，用 Vault Key 解开标题、正文和图片都和原来的一样；推上去的
//   只有密文；本机缓存里图片的明文没了；
// - 移入整个文件夹：私密流里有两个文件夹、三篇笔记（回收站里的那篇仍在回收站里），普通区的都没了；
// - 移入引用了不存在的附件的笔记：结果里说有 1 个附件没带过去；
// - 移出：私密笔记本里那篇带附件的移出到普通区，服务端普通区里是明文（标题、正文、附件的名称和内容），私密流里原来的
//   那篇没了；
// - 移除实例。
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/domain/attachments/attachments.dart';
import 'package:securenote/domain/instances/instance_api.dart';
import 'package:securenote/domain/instances/instances_controller.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/domain/vault/vault_session.dart';
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_api/sn_api.dart' hide NoteContent;
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_crypto/vault_items.dart';
import 'package:sn_store/sn_store.dart';

import 'editor_test.dart' show password, removeInstance;
import 'support/sample_media.dart';
import 'support/vault_entry.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const vaultPassword = 'Vault-Secret-2026!';

void log(String line) {
  // ignore: avoid_print
  print(line);
}

bool present(String key) => find.byKey(Key(key)).evaluate().isNotEmpty;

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

Future<void> shot(WidgetTester tester, String name) async {
  await tester.pumpAndSettle();
  log('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

Future<void> tapKey(WidgetTester tester, String key) async {
  await tester.tap(find.byKey(Key(key)));
  await tester.pumpAndSettle();
}

bool containsBytes(Uint8List haystack, List<int> needle) {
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

  testWidgets('普通区和私密笔记本之间移动：笔记带附件、整个文件夹、移出；服务端只拿到密文，原来的安全清除', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final temp = await getTemporaryDirectory();
    Future<File> write(String name, List<int> bytes) async =>
        File('${temp.path}/${DateTime.now().microsecondsSinceEpoch}-$name')..writeAsBytesSync(bytes);

    // ---- App：连接、登录，创建私密笔记本
    await app.main();
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tapKey(tester, 'connect-next');
    await waitFor(() async => present('login-password'), what: 'login');
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tapKey(tester, 'login-submit');
    await waitFor(() async => find.byType(LibraryPage).evaluate().isNotEmpty, what: 'library');
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    final instanceId = container.read(instancesProvider).currentId!;
    final session = container.read(vaultSessionProvider.notifier);
    final prepared = await session.prepareCreation(vaultPassword);
    await session.commitCreation(prepared, reauth: () async => fail('reauth required'));
    final db = (await container.read(currentStoreProvider.future))!;
    final files = (await container.read(attachmentFilesProvider.future))!;
    await waitFor(() async => (await db.readState()).attachmentsEnabled == true, what: 'capabilities');

    // ---- 「Web」：另一个会话，自己用二级密码解锁、解开 Vault Key
    final web = ApiClient(baseUrl: baseUrl);
    final crypto = await sc.SnCrypto.init();
    final params = await web.call((api) => api.auth.getAuthParams());
    web.token = (await web.call(
      (api) async => api.auth.login(
        body: LoginRequest(
          loginAuth: await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson())),
          deviceName: 'zone_move_test (web)',
          client: ClientKind.app,
        ),
      ),
    )).token;
    final vaultParams = (await web.call((api) => api.vault.getVault())).params!;
    final keys = await crypto.deriveVaultPasswordKeys(
      vaultPassword,
      vaultParams.kdfSalt,
      sc.KdfParams.fromJson(vaultParams.kdf.toJson()),
    );
    final grant = await web.call(
      (api) => api.vault.unlockVault(
        body: VaultUnlockRequest(method: VaultUnlockRequestMethod.password, auth: keys.auth),
      ),
    );
    final ring = VaultKeyring(
      crypto,
      instanceId: instanceId,
      vkId: grant.vkId,
      vaultKey: crypto.unwrapVaultKey(
        keys.kek,
        sc.fromBase64Url(grant.keyslot.wrappedVk),
        instanceId: instanceId,
        vkId: grant.vkId,
        slotId: grant.keyslot.id,
      ),
    );
    var mutation = 0;
    Future<void> push(SyncScope scope, String type, String id, Map<String, Object?> fields) async {
      final result = (await web.pushMutations(scope, [
        {'mutation_id': 'zone-web-${++mutation}-${uuidv7()}', 'type': type, 'id': id, ...fields},
      ])).results.single;
      expect(result.status.toJson(), anyOf('ok', 'adjusted'), reason: '$type $id: ${result.error?.code.toJson()}');
    }

    /// 「Web」传一个普通附件（明文）
    Future<String> uploadNormal(List<int> bytes, {required String name, required String mime}) async {
      final id = uuidv7();
      await web.call(
        (api) => api.attachments.initAttachmentUpload(
          body: AttachmentInit(
            id: id,
            scope: SyncScope.normal,
            kind: AttachmentKind.fromJson(mime.startsWith('image/') ? 'image' : 'file'),
            size: bytes.length,
            thumbSize: 0,
            name: name,
            mime: mime,
          ),
        ),
      );
      final body = await write('$id.plain', bytes);
      await web.putFile('/api/v1/attachments/$id/body', body, length: bytes.length);
      await body.delete();
      await web.call((api) => api.attachments.completeAttachmentUpload(id: id));
      return id;
    }

    /// 「Web」传一个私密附件：本机加密，服务端只拿到密文
    Future<String> uploadVault(List<int> bytes, {required String name, required String mime}) async {
      final id = uuidv7();
      final made = ring.newDek(id);
      final prefix = crypto.generateNoncePrefix();
      final sealed = crypto.encryptBytes(
        made.dek,
        prefix,
        sc.ChunkAad(instanceId: instanceId, attachmentId: id),
        Uint8List.fromList(bytes),
      );
      await web.call(
        (api) => api.attachments.initAttachmentUpload(
          body: AttachmentInit(
            id: id,
            scope: SyncScope.vault,
            kind: AttachmentKind.file,
            size: sealed.length,
            thumbSize: 0,
            name: '',
            mime: 'application/octet-stream',
            metaEnc: ring.sealAttachmentMeta(made.dek, id, AttachmentMeta(name: name, mime: mime, size: bytes.length)),
            wrappedDek: made.wrapped,
            noncePrefix: sc.toBase64Url(prefix),
          ),
        ),
      );
      final body = await write('$id.sealed', sealed);
      await web.putFile('/api/v1/attachments/$id/body', body, length: sealed.length);
      await body.delete();
      await web.call((api) => api.attachments.completeAttachmentUpload(id: id));
      return id;
    }

    Future<int> status(Future<Object?> Function() request) async {
      try {
        await request();
        return 200;
      } on ApiException catch (error) {
        return error.status ?? -1;
      }
    }

    Future<int> fileStatus(String id) => status(() async {
      final target = await write('$id.check', const []);
      try {
        await web.downloadFile(id, target);
      } finally {
        if (target.existsSync()) target.deleteSync();
      }
      return null;
    });

    // ---- 「Web」放好要移的东西
    final image = await samplePng(320, 200);
    const noteTitle = '移入的工资单';
    const noteBody = '只在明文里的收入明细 9c41e7';
    final imageId = await uploadNormal(image, name: '工资条.png', mime: 'image/png');
    final noteId = uuidv7();
    await push(SyncScope.normal, 'note.create', noteId, {
      'folder_id': null,
      'title': noteTitle,
      'pinned': false,
      'format': 'markdown',
      'markdown': '$noteBody\n\n![工资条](sn-attachment:$imageId)\n',
      'excerpt': noteBody,
      'schema_version': 0,
      'attachment_ids': [imageId],
    });
    await web.call((api) => api.shares.createShare(id: noteId, body: const CreateShareRequest(expiresInHours: 24)));
    // 一份备份：里面有这篇笔记的明文
    await web.call((api) => api.backups.startBackup());
    await waitFor(
      () async =>
          (await web.call((api) => api.backups.listBackups())).backups
              .every((backup) => backup.status == BackupStatus.complete),
      what: 'backup',
    );

    final folderId = uuidv7();
    final childId = uuidv7();
    await push(SyncScope.normal, 'folder.put', folderId, {'name': '税务资料', 'parent_id': null, 'sort_key': 'm0'});
    await push(SyncScope.normal, 'folder.put', childId, {'name': '2025', 'parent_id': folderId, 'sort_key': 'b5'});
    final folderNotes = <String, String>{'申报表': folderId, '发票': childId, '作废的草稿': childId};
    final folderNoteIds = <String, String>{};
    for (final MapEntry(key: title, value: parent) in folderNotes.entries) {
      final id = uuidv7();
      folderNoteIds[title] = id;
      await push(SyncScope.normal, 'note.create', id, {
        'folder_id': parent,
        'title': title,
        'pinned': false,
        'format': 'markdown',
        'markdown': '$title 的正文',
        'excerpt': '$title 的正文',
        'schema_version': 0,
      });
    }
    await push(SyncScope.normal, 'note.delete', folderNoteIds['作废的草稿']!, const {});

    final lostId = uuidv7();
    await push(SyncScope.normal, 'note.create', lostId, {
      'folder_id': null,
      'title': '图片丢了的笔记',
      'pinned': false,
      'format': 'markdown',
      'markdown': '![](sn-attachment:${uuidv7()})',
      'excerpt': '',
      'schema_version': 0,
    });

    final secretFile = utf8.encode('私密附件里的一句话 5be0d2');
    final vaultFileId = await uploadVault(secretFile, name: '病历.txt', mime: 'text/plain');
    final vaultNoteId = uuidv7();
    final made = ring.newDek(vaultNoteId);
    final vaultMarkdown = '复查结果正常\n\n[病历.txt](sn-attachment:$vaultFileId)\n';
    await push(SyncScope.vault, 'note.create', vaultNoteId, {
      'folder_id': null,
      'meta_enc': ring.sealNoteMeta(made.dek, vaultNoteId, const NoteMeta(title: '体检报告', excerpt: '复查结果正常')),
      'wrapped_dek': made.wrapped,
      'pinned': false,
      'format': 'markdown',
      'schema_version': 0,
      'content_enc': ring.sealNoteContent(
        made.dek,
        vaultNoteId,
        1,
        NoteContent(format: 'markdown', markdown: vaultMarkdown),
      ),
      'attachment_ids': [vaultFileId],
    });
    log('web prepared: note $noteId (image $imageId), folder $folderId, vault note $vaultNoteId');

    // ---- App：同步下来；先看一次图片（明文进了缓存）
    await container.read(syncControllerProvider.notifier).syncNow();
    await waitFor(
      () async => await db.noteById(noteId) != null && await db.vaultNoteById(vaultNoteId) != null,
      what: 'sync',
    );
    final client = (await container.read(instanceClientProvider)())!;
    await files.fetch(client, imageId);
    client.close();
    expect(files.fileOf(imageId).existsSync(), isTrue);
    await tester.pumpAndSettle();

    // ---- 移入那篇带图片的笔记，顺带删除全部备份
    await tester.longPress(find.byKey(Key('note-$noteId')));
    await tester.pumpAndSettle();
    await shot(tester, '80-zone-menu');
    await tapKey(tester, 'note-action-zone');
    await waitFor(() async => present('zone-move-purge-backups'), what: 'backups checkbox');
    await tapKey(tester, 'zone-move-purge-backups');
    await shot(tester, '81-zone-confirm');
    await tester.tap(find.byKey(const Key('zone-move-confirm')));
    await tester.pump();
    await waitFor(
      () async {
        // 登录太久之前的会话，删除备份要再次验证
        if (present('reauth-dialog') && !present('reauth-error')) {
          await tester.enterText(find.byKey(const Key('reauth-password')), password);
          await tester.tap(find.byKey(const Key('reauth-submit')));
        }
        await tester.pump();
        return !present('zone-move-dialog-running') && !present('zone-move-dialog-confirm');
      },
      what: 'moved in',
      timeout: const Duration(minutes: 3),
    );
    await tester.pump();
    expect(find.text('已移入私密笔记本；现有的备份已全部删除'), findsOneWidget);
    await shot(tester, '82-zone-moved');

    expect(await status(() => web.call((api) => api.notes.getNote(id: noteId))), 404);
    expect(await fileStatus(imageId), 404, reason: '安全清除：只被它引用的图片立刻删了');
    final shares = await web.call((api) => api.shares.listShares());
    expect(shares.items.where((share) => share.noteId == noteId), isEmpty, reason: '分享撤销了');
    expect((await web.call((api) => api.backups.listBackups())).backups, isEmpty);
    expect(await db.noteById(noteId), isNull);
    expect(files.fileOf(imageId).existsSync(), isFalse, reason: '本机缓存里图片的明文删了');

    // 「Web」在私密流里拉到新的一篇，解开标题、正文、图片
    Future<({List<VaultNote> notes, List<VaultFolder> folders, List<VaultAttachment> attachments})>
    vaultChanges() async {
      final changes = await web.call((api) => api.sync.getSyncChanges(scope: SyncScope.vault, cursor: 0));
      return (notes: changes.vaultNotes, folders: changes.vaultFolders, attachments: changes.vaultAttachments);
    }

    NoteMeta metaOf(VaultNote note) => ring.openNoteMeta(ring.openDek(note.wrappedDek, note.id), note.id, note.metaEnc);
    Future<String> bodyOf(VaultNote note) async {
      final page = await web.call(
        (api) => api.sync.getSyncContents(
          body: SyncContentsRequest(scope: SyncScope.vault, ids: [note.id]),
        ),
      );
      final content = page.vaultContents.single;
      return ring
          .openNoteContent(ring.openDek(note.wrappedDek, note.id), note.id, content.contentVersion, content.contentEnc)
          .markdown;
    }

    var vault = await vaultChanges();
    final moved = vault.notes.singleWhere((note) => metaOf(note).title == noteTitle);
    expect(moved.id, isNot(noteId));
    final movedBody = await bodyOf(moved);
    expect(movedBody, startsWith(noteBody));
    final newImageId = RegExp(r'sn-attachment:([0-9a-f-]{36})').firstMatch(movedBody)!.group(1)!;
    expect(newImageId, isNot(imageId));
    final sealed = vault.attachments.singleWhere((attachment) => attachment.id == newImageId);
    final dek = ring.openDek(sealed.wrappedDek, sealed.id);
    expect(ring.openAttachmentMeta(dek, sealed.id, sealed.metaEnc).name, '工资条.png');
    final sealedFile = await write('sealed', const []);
    await web.downloadFile(newImageId, sealedFile);
    final cipherBytes = await sealedFile.readAsBytes();
    expect(containsBytes(cipherBytes, image.sublist(40, 72)), isFalse, reason: '服务端存的是密文');
    expect(
      crypto.decryptBytes(
        dek,
        sc.fromBase64Url(sealed.noncePrefix),
        sc.ChunkAad(instanceId: instanceId, attachmentId: sealed.id),
        cipherBytes,
      ),
      image,
    );
    await sealedFile.delete();

    // ---- 移入整个文件夹
    await tester.longPress(find.byKey(Key('folder-$folderId')));
    await tester.pumpAndSettle();
    await tapKey(tester, 'folder-action-zone');
    await shot(tester, '83-zone-folder-confirm');
    await tester.tap(find.byKey(const Key('zone-move-confirm')));
    await tester.pump();
    await waitFor(
      () async {
        await tester.pump();
        return !present('zone-move-dialog-running');
      },
      what: 'folder moved in',
      timeout: const Duration(minutes: 3),
    );
    await tester.pump();
    expect(find.text('已把 3 篇笔记移入私密笔记本'), findsOneWidget);
    for (final id in [...folderNoteIds.values, folderId, childId]) {
      expect(await db.noteById(id), isNull);
      expect(await db.folderById(id), isNull);
    }
    for (final id in folderNoteIds.values) {
      expect(await status(() => web.call((api) => api.notes.getNote(id: id))), 404);
    }
    vault = await vaultChanges();
    final names = {
      for (final folder in vault.folders)
        ring.openFolderMeta(ring.openDek(folder.wrappedDek, folder.id), folder.id, folder.metaEnc).name: folder,
    };
    expect(names.keys.toSet(), {'税务资料', '2025'});
    expect(names['2025']!.parentId, names['税务资料']!.id);
    expect(names['2025']!.sortKey, 'b5');
    final byTitle = {for (final note in vault.notes) metaOf(note).title: note};
    expect(byTitle['申报表']!.folderId, names['税务资料']!.id);
    expect(byTitle['发票']!.folderId, names['2025']!.id);
    expect(byTitle['作废的草稿']!.deletedAt, isNotNull, reason: '回收站里的到那边仍在回收站里');

    // ---- 引用了不存在的附件：结果里说有 1 个附件没带过去
    await tester.longPress(find.byKey(Key('note-$lostId')));
    await tester.pumpAndSettle();
    await tapKey(tester, 'note-action-zone');
    await tester.tap(find.byKey(const Key('zone-move-confirm')));
    await tester.pump();
    await waitFor(() async {
      await tester.pump();
      return present('zone-move-dialog-done');
    }, what: 'result');
    expect(find.textContaining('有 1 个附件没带过去'), findsOneWidget);
    await shot(tester, '84-zone-result');
    await tapKey(tester, 'zone-move-close');

    // ---- 移出：私密笔记本里那篇带附件的移出到普通区
    await openVault(tester);
    await waitFor(() async => present('vault-banner'), what: 'vault page');
    await tester.pumpAndSettle();
    await shot(tester, '85-zone-vault');
    await tester.longPress(find.byKey(Key('note-$vaultNoteId')));
    await tester.pumpAndSettle();
    await tapKey(tester, 'note-action-zone');
    await shot(tester, '86-zone-out-confirm');
    await tester.tap(find.byKey(const Key('zone-move-confirm')));
    await tester.pump();
    await waitFor(() async {
      await tester.pump();
      return !present('zone-move-dialog-running') && !present('zone-move-dialog-confirm');
    }, what: 'moved out');
    await tester.pump();
    expect(find.text('已移出到普通区'), findsOneWidget);
    vault = await vaultChanges();
    expect(vault.notes.where((note) => note.id == vaultNoteId), isEmpty);
    final normal = await web.call((api) => api.sync.getSyncChanges(scope: SyncScope.normal, cursor: 0));
    final out = normal.notes.singleWhere((note) => note.title == '体检报告');
    final detail = await web.call((api) => api.notes.getNote(id: out.id));
    expect(detail.markdown, startsWith('复查结果正常'));
    final outFileId = RegExp(r'sn-attachment:([0-9a-f-]{36})').firstMatch(detail.markdown)!.group(1)!;
    final outAttachment = normal.attachments.singleWhere((attachment) => attachment.id == outFileId);
    expect((outAttachment.name, outAttachment.mime), ('病历.txt', 'text/plain'));
    final plainFile = await write('plain', const []);
    await web.downloadFile(outFileId, plainFile);
    expect(await plainFile.readAsBytes(), secretFile);
    await plainFile.delete();
    expect(await fileStatus(vaultFileId), 404, reason: '私密笔记本里原来的附件也安全清除了');

    // ---- 本机：移入的那几篇的明文不在 App 的目录里（本地库是加密的，缓存里的图片删了）
    final dataRoot = (await getApplicationSupportDirectory()).parent;
    final markers = {'正文': utf8.encode('收入明细 9c41e7'), '图片': image.sublist(40, 72)};
    var scanned = 0;
    for (final entity in dataRoot.listSync(recursive: true, followLinks: false)) {
      if (entity is! File) continue;
      final Uint8List bytes;
      try {
        if (entity.lengthSync() > 64 * 1024 * 1024) continue;
        bytes = entity.readAsBytesSync();
      } on FileSystemException {
        continue;
      }
      scanned++;
      for (final MapEntry(key: name, value: marker) in markers.entries) {
        expect(containsBytes(bytes, marker), isFalse, reason: '移入的$name的明文出现在 ${entity.path}');
      }
    }
    log('scanned $scanned files under ${dataRoot.path}: no plaintext of the moved note');

    ring.dispose();
    web.close();
    await tapKey(tester, 'tab-notes');
    await removeInstance(tester);
  });
}
