// 升级测试的第二步（M12 阶段 8，docs/17-testing.md 第 10 节）：旧版本造好数据（integration_test/upgrade_seed_test.dart），
// 不卸载，直接装上这份代码的调试版，核对。由 tool/upgrade.py 跑，开始时手机还断着网（连不上实例）：
//
// 1. 对照：旧版本存的库密钥是明文的（旧版本是 1.0.0 起、已经有 D44 的，存的就是包好的；tool/upgrade.py 传 SN_OLD_ENCRYPTED）。
// 2. 打开 App：不用重新连接、登录；库密钥换成了包好的形式（设置里这一项默认开着，手机设了锁屏密码）。
// 3. 数据都在：普通区、私密笔记本的文件夹和笔记；断网时的改动还排着，上传队列里还有那个文件。
// 4. 升级前缓存的普通附件（明文）删掉了：App 的目录里找不到那张图的明文。
// 5. 联网：普通区的改动、那个文件推上去；私密笔记本用二级密码解锁后，旧版本建的文件夹还在。服务端读到的和手机上的一致，
//    那个文件的内容和插入时的一样。
// 6. 本机读得到三个附件（普通的图重新下载进加密的缓存），缓存里的普通附件都有自己的钥匙；App 的目录里三个附件的明文都找不到。
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:securenote/core/editor/editor_runtime.dart';
import 'package:securenote/data/instances/instance_store.dart';
import 'package:securenote/data/store/store_keys.dart';
import 'package:securenote/domain/attachments/attachments.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_device/sn_device.dart';

import 'upgrade_seed_test.dart' show byKey, host, log, mapOf, password, present, pumpUntil, settle, shot, tap, web;
import 'support/vault_entry.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');

/// 旧版本有没有 D44（见 tool/upgrade.py）
const oldEncrypted = bool.fromEnvironment('SN_OLD_ENCRYPTED');

Future<ApiClient> webClient() async {
  final client = ApiClient(baseUrl: baseUrl);
  final params = await client.call((api) => api.auth.getAuthParams());
  final crypto = await sc.SnCrypto.init();
  final auth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
  final grant = await client.call(
    (api) => api.auth.login(
      body: LoginRequest(loginAuth: auth, deviceName: 'upgrade_check_test (web)', client: ClientKind.app),
    ),
  );
  client.token = grant.token;
  return client;
}

/// 附件的全部明文（经回环服务给 WebView 的那条路）
Future<String> sha256Of(NoteAttachmentResolver resolver, String id, {bool vault = false}) async {
  final source = await resolver(id, vault: vault);
  expect(source, isNotNull, reason: 'attachment $id (vault: $vault) is available');
  final bytes = BytesBuilder(copy: false);
  await for (final chunk in source!.read(0, source.size)) {
    bytes.add(chunk);
  }
  return sha256.convert(bytes.takeBytes()).toString();
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy =
      LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('升级测试（第二步，新版本）：数据都在、库密钥包上、缓存加密、没推上去的推上去', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final docs = await getApplicationDocumentsDirectory();
    final seedFile = File('${docs.path}/upgrade-seed.json');
    expect(seedFile.existsSync(), isTrue, reason: '旧版本造的数据还在（装新版本时没有卸载；先跑 upgrade_seed_test.dart）');
    final seed = (jsonDecode(seedFile.readAsStringSync()) as Map).cast<String, Object?>();
    final instanceId = seed['instance_id']! as String;
    final photo = mapOf(seed['photo']);
    final draft = mapOf(seed['draft']);
    final image = mapOf(seed['image']);
    final vaultFolder = mapOf(seed['vault_folder']);
    final vaultImage = mapOf(seed['vault_image']);
    final vaultNotes = [for (final item in seed['vault_notes']! as List) mapOf(item)];
    final offline = mapOf(seed['offline']);
    final normalFolder = mapOf(offline['normal_folder']);
    final appVaultFolder = mapOf(seed['app_vault_folder']);
    final inserted = mapOf(offline['inserted']);
    final markers = ['b:${image['sample']}', 'b:${inserted['sample']}', 'b:${vaultImage['sample']}'];

    // ---- 1. 对照：旧版本存的库密钥是明文
    final status = await const ChannelDeviceKeystore().status();
    log('SNTEST device sdk=${status.sdk} secure=${status.secure}');
    expect(status.secure, isTrue, reason: 'set a lock screen PIN on the device first');
    final secrets = InstanceSecretsStore(SystemSecretStore());
    if (oldEncrypted) {
      expect(StoredKey.parse(await secrets.readDatabaseKey(instanceId)), isA<WrappedKey>(), reason: '旧版本存的就是包好的库密钥');
    } else {
      expect(StoredKey.parse(await secrets.readDatabaseKey(instanceId)), isA<PlainKey>(), reason: '旧版本存的是明文的库密钥');
    }

    // ---- 2. 打开 App：还登录着；库密钥包起来
    await app.main();
    await pumpUntil(tester, () => present(find.byType(LibraryPage)), what: 'the library (still signed in)');
    expect(present(byKey('connect-address')) || present(byKey('login-password')), isFalse);
    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    final db = (await container.read(currentStoreProvider.future))!;
    await pumpUntil(
      tester,
      () async => StoredKey.parse(await secrets.readDatabaseKey(instanceId)) is WrappedKey,
      what: 'the store key wrapped',
    );
    log('store key: wrapped');

    // ---- 3. 数据都在；断网时的改动还排着
    final noteIds = {for (final row in await db.select(db.notes).get()) row.id};
    expect(noteIds, containsAll([photo['id'], draft['id']]));
    final folderIds = {for (final row in await db.select(db.folders).get()) row.id};
    expect(folderIds, containsAll([mapOf(seed['folder'])['id'], normalFolder['id']]));
    final vaultFolderIds = {for (final row in await db.select(db.vaultFolders).get()) row.id};
    expect(vaultFolderIds, containsAll([vaultFolder['id'], appVaultFolder['id']]));
    final vaultNoteIds = {for (final row in await db.select(db.vaultNotes).get()) row.id};
    expect(vaultNoteIds, containsAll([for (final note in vaultNotes) note['id']]));
    final pendingIds = {for (final row in await db.select(db.pendingMutations).get()) row.entityId};
    expect(pendingIds, containsAll([normalFolder['id'], draft['id']]));
    expect([for (final row in await db.select(db.uploads).get()) row.id], [inserted['id']]);
    await shot(tester, 'upgrade-4-new-library-offline');

    // ---- 4. 升级前缓存的普通附件（明文）删掉了；排着等上传的那个还在队列里，传之前就地加密
    await pumpUntil(
      tester,
      () async => (await db.select(db.attachmentCache).get()).every(
        (row) => row.scope != 'normal' || row.fileKey != null || row.pinned,
      ),
      what: 'the legacy plaintext cache dropped',
    );
    final offlineScan = await host('scan', markers);
    final offlineHits = {for (final hit in offlineScan['hits']! as List) mapOf(hit)['marker']};
    log('scan offline after the upgrade: hits=${offlineScan['hits']}');
    expect(offlineHits, isNot(contains(0)), reason: '升级前缓存的普通图片（明文）删掉了');

    // ---- 5. 联网：普通区推上去、文件传上去
    log('SNNET online');
    await Future<void>.delayed(const Duration(seconds: 2));
    unawaited(container.read(syncControllerProvider.notifier).syncNow());
    await pumpUntil(
      tester,
      () async =>
          (await db.select(db.uploads).get()).isEmpty &&
          (await (db.select(db.pendingMutations)..where((t) => t.scope.equals('normal'))).get()).isEmpty,
      what: 'the normal changes and the upload pushed',
      timeout: const Duration(minutes: 3),
    );
    log('normal changes and the upload pushed');

    // 私密笔记本：二级密码解锁，它的改动推上去，图解得开
    await openVault(tester);
    await pumpUntil(tester, () => present(byKey('vault-password')), what: 'the vault unlock page');
    await tester.enterText(byKey('vault-password'), seed['vault_password']! as String);
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.tap(byKey('vault-unlock-submit'));
    await pumpUntil(
      tester,
      () => present(byKey('folder-${appVaultFolder['id']}')),
      what: 'the vault unlocked',
      timeout: const Duration(minutes: 2),
    );
    unawaited(container.read(syncControllerProvider.notifier).syncNow());
    await pumpUntil(
      tester,
      () async => (await db.select(db.pendingMutations).get()).isEmpty,
      what: 'the vault changes pushed',
      timeout: const Duration(minutes: 2),
    );
    await shot(tester, 'upgrade-5-new-vault');
    final resolver = container.read(attachmentResolverProvider);
    expect(await sha256Of(resolver, vaultImage['id']! as String, vault: true), vaultImage['sha256']);

    // ---- 6. 本机读得到普通的两个附件（普通的图重新下载进加密的缓存）
    expect(await sha256Of(resolver, image['id']! as String), image['sha256']);
    expect(await sha256Of(resolver, inserted['id']! as String), inserted['sha256']);
    final cache = await db.select(db.attachmentCache).get();
    log('cache rows: ${[for (final row in cache) '${row.scope} ${row.variant} key=${row.fileKey != null}']}');
    expect(cache.where((row) => row.scope == 'normal' && row.fileKey == null), isEmpty, reason: '缓存里的普通附件都加密了');

    // 服务端：普通区的文件夹、那篇的正文引用了插入的文件，文件的内容和插入时的一样；私密笔记本的文件夹
    final dump = await web('dump');
    expect([for (final folder in dump['folders']! as List) mapOf(folder)['name']], contains(normalFolder['name']));
    final draftOnServer = [
      for (final note in dump['notes']! as List)
        if (mapOf(note)['title'] == draft['title']) mapOf(note),
    ].single;
    expect(draftOnServer['markdown'] as String, contains('sn-attachment:${inserted['id']}'));
    final client = await webClient();
    final download = File('${(await getTemporaryDirectory()).path}/upgrade-check.bin');
    await client.downloadFile(inserted['id']! as String, download);
    expect(sha256.convert(await download.readAsBytes()).toString(), inserted['sha256']);
    await download.delete();
    client.close();
    // vault-dump 用完会把服务端的私密笔记本上锁，放在 App 这边读完之后
    final vaultDump = await web('vault-dump');
    expect([
      for (final folder in vaultDump['folders']! as List) mapOf(folder)['name'],
    ], containsAll([vaultFolder['name'], appVaultFolder['name']]));

    // 找明文：三个附件的明文都找不到
    final scan = await host('scan', markers);
    log('scan after the upgrade: files=${scan['files']} bytes=${scan['bytes']} hits=${scan['hits']}');
    expect(scan['hits'], isEmpty, reason: 'App 的目录里找不到附件的明文');

    await tap(tester, byKey('tab-notes'));
    await settle(tester);
    log('SNUPGRADE checked');
  });
}
