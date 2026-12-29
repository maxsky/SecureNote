// 对本机起的真实实例跑同步引擎（docs/17-testing.md）：App 一侧用同步引擎，另一侧直接调接口扮演 Web，
// 两边交替写、制造冲突，最后比较：手机的本地库和服务端完全一致，新设备从头同步的结果也一样。
//
//   node --import tsx apps/mobile/tool/test-instance.ts --port 8791
//   SN_BASE_URL=http://localhost:8791 dart test test/real_instance_test.dart   （在 packages/sn_store 里）
//
// 没有 SN_BASE_URL 时跳过（CI 里就是这样）。
import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' hide isNull, isNotNull;
import 'package:sn_api/sn_api.dart' hide NoteContent;
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_crypto/vault_items.dart';
import 'package:sn_store/sn_store.dart';
import 'package:sn_store/testing.dart';
import 'package:test/test.dart';

import 'support/real_instance.dart';

/// 「Web」：直接推变更（服务端的单条写接口和推送走同一段代码）
class Web {
  Web(String token) : client = ApiClient(baseUrl: baseUrl!, token: token);
  final ApiClient client;
  var _n = 0;

  Future<MutationResult> push(String type, String id, [Map<String, Object?> fields = const {}]) async {
    final result = await client.pushMutations(SyncScope.normal, [
      {'mutation_id': 'web-${DateTime.now().microsecondsSinceEpoch}-${_n++}', 'type': type, 'id': id, ...fields},
    ]);
    return result.results.single;
  }

  Future<void> createNote(String id, String title, String markdown, {String? folderId}) async {
    final result = await push('note.create', id, {
      'title': title,
      'folder_id': folderId,
      'format': 'markdown',
      'markdown': markdown,
      'excerpt': markdown,
      'schema_version': 0,
    });
    expect(result.status, MutationStatus.ok);
  }

  Future<int> contentVersion(String id) async {
    final page = await client.call(
      (api) => api.sync.getSyncContents(
        body: SyncContentsRequest(scope: SyncScope.normal, ids: [id]),
      ),
    );
    return page.contents.single.contentVersion;
  }

  Future<void> saveContent(String id, String markdown) async {
    final result = await push('note.put_content', id, {
      'base_content_version': await contentVersion(id),
      'format': 'markdown',
      'markdown': markdown,
      'excerpt': markdown,
      'schema_version': 0,
    });
    expect(result.status, MutationStatus.ok);
  }

  /// 服务端的全部状态（package:sn_store/testing.dart）
  Future<StoreSnapshot> snapshot() => serverSnapshot(client);

  Future<StoreSnapshot> vaultSnapshot() => serverVaultSnapshot(client);

  Future<MutationResult> pushVault(String type, String id, [Map<String, Object?> fields = const {}]) async {
    final result = await client.pushMutations(SyncScope.vault, [
      {'mutation_id': 'web-${DateTime.now().microsecondsSinceEpoch}-${_n++}', 'type': type, 'id': id, ...fields},
    ]);
    return result.results.single;
  }

  /// 建一个全新的私密笔记本（已有的先重建清空），这个会话随即处于解锁态。返回它的 Vault Key
  Future<VaultKeyring> createVault(sc.SnCrypto crypto, String instanceId) async {
    final params = await client.call((api) => api.auth.getAuthParams());
    final loginAuth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
    await client.call((api) => api.auth.reauthenticate(body: ReauthRequest(loginAuth: loginAuth)));
    if ((await client.call((api) => api.vault.getVault())).exists) {
      while (!(await client.call((api) => api.vault.resetVault())).done) {}
    }
    final vk = crypto.generateKey();
    final vkId = uuidv7();
    final salt = crypto.generateSalt();
    final keys = await crypto.deriveVaultPasswordKeys(vaultPassword, salt, sc.KdfParams.defaults);
    final recovery = crypto.deriveRecoveryKeys(crypto.generateKey());
    String slot(Uint8List kek, String id) =>
        sc.toBase64Url(crypto.wrapVaultKey(kek, vk, instanceId: instanceId, vkId: vkId, slotId: id));
    final passwordSlot = uuidv7();
    final recoverySlot = uuidv7();
    await client.call(
      (api) => api.vault.createVault(
        body: VaultCreateRequest(
          vkId: vkId,
          kdfSalt: salt,
          kdf: KdfParams.fromJson(const {'alg': 'argon2id', 'memory_kib': 65536, 'iterations': 3, 'parallelism': 1}),
          passwordAuth: keys.auth,
          recoveryAuth: recovery.auth,
          passwordSlot: NewKeyslot(id: passwordSlot, wrappedVk: slot(keys.kek, passwordSlot)),
          recoverySlot: NewKeyslot(id: recoverySlot, wrappedVk: slot(recovery.kek, recoverySlot)),
        ),
      ),
    );
    return VaultKeyring(crypto, instanceId: instanceId, vkId: vkId, vaultKey: vk);
  }
}

void main() {
  if (baseUrl == null) {
    test('对真实实例跑同步', () {}, skip: '需要 SN_BASE_URL（先用 tool/test-instance.ts 起一个本地实例）');
    return;
  }

  late Directory dir;
  late Web web;
  late ApiClient phoneApi;
  late String instanceId;

  setUpAll(() async {
    // 一个测试里开两个库（手机、新设备），是不同的文件
    driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
    dir = Directory.systemTemp.createTempSync('sn-store-real-');
    web = Web(await login('sn_store real test (web)'));
    phoneApi = ApiClient(baseUrl: baseUrl!, token: await login('sn_store real test (phone)'));
    instanceId = (await phoneApi.call((api) => api.instance.getMeta())).instanceId!;
  });

  tearDownAll(() {
    web.client.close();
    phoneApi.close();
    dir.deleteSync(recursive: true);
  });

  StoreDatabase openDb(String name) => StoreDatabase.open(File('${dir.path}/$name.db'), key: newDatabaseKey());

  test('两边交替写、制造冲突之后，手机的本地库和服务端完全一致；新设备从头同步也一样', () async {
    final db = openDb('phone');
    addTearDown(db.close);
    final phone = LocalLibrary(db);
    final engine = SyncEngine(db: db, api: phoneApi, instanceId: instanceId, owner: 'phone');
    Future<SyncReport> sync() async {
      final report = await engine.sync();
      expect(report.status, SyncStatus.ok, reason: '$report');
      return report;
    }

    // 1. Web 建了一些
    final f1 = uuidv7();
    final n1 = uuidv7();
    final n2 = uuidv7();
    final n5 = uuidv7();
    expect((await web.push('folder.put', f1, {'name': '工作', 'sort_key': 'a1'})).status, MutationStatus.ok);
    // 按标题找冲突副本、另存的新笔记：标题带上这次的记号，同一个实例上可以反复跑
    final run = DateTime.now().millisecondsSinceEpoch.toRadixString(36);
    await web.createNote(n1, '周会 $run', '同步协议评审', folderId: f1);
    await web.createNote(n2, '购物', 'milk, eggs');
    await web.createNote(n5, '要被彻底删除的 $run', '原文');
    var report = await sync();
    // 实例上可能还有别的测试（双端联合测试）留下的笔记，所以至少是这 3 篇
    expect(report.contents, greaterThanOrEqualTo(3));
    expect((await db.contentById(n1))!.markdown, '同步协议评审');

    // 2. 手机离线期间（不同步）改了很多；Web 同时也在改
    final g = await phone.createFolder(name: '手机建的文件夹');
    final n3 = await phone.createNote(
      folderId: g,
      title: '手机写的',
      body: const NoteBody(format: 'markdown', markdown: '离线写的正文', excerpt: '离线写的正文', schemaVersion: 0),
    );
    await phone.saveContent(n1, const NoteBody(format: 'markdown', markdown: '手机改的周会', schemaVersion: 0));
    await phone.updateNote(n1, folderId: const Value(null));
    await phone.updateNote(n2, title: '购物清单');
    await phone.deleteNote(n2);
    await phone.saveContent(n5, const NoteBody(format: 'markdown', markdown: '手机改的', schemaVersion: 0));
    final purged = await phone.createNote(title: '建了又删');
    await phone.purgeNote(purged);

    await web.saveContent(n1, 'Web 改的周会');
    expect((await web.push('folder.put', f1, {'name': '工作（改名）'})).status, MutationStatus.ok);
    expect((await web.push('note.put_meta', n2, {'pinned': true})).status, MutationStatus.ok);
    expect((await web.push('note.purge', n5)).status, MutationStatus.ok);
    final n6 = uuidv7();
    await web.createNote(n6, 'Web 新建的', '新内容', folderId: f1);

    // 3. 手机联网同步
    report = await sync();
    expect(report.conflicts, 2, reason: 'n1 冲突副本 + n5 另存为新笔记');
    expect(await db.select(db.pendingMutations).get(), isEmpty);
    final notices = await db.select(db.syncNotices).get();
    expect(notices.map((n) => n.kind).toSet(), {NoticeKind.conflictCopy, NoticeKind.savedAsNew});

    final server = await web.snapshot();
    // 冲突副本：原笔记是 Web 的内容，副本是手机的内容，都在服务端
    expect(jsonDecode(server.contents[n1]!)['markdown'], 'Web 改的周会');
    final copy = server.notes.values.singleWhere((n) => (n['title'] as String).startsWith('周会 $run（冲突副本'));
    expect(jsonDecode(server.contents[copy['id']]!)['markdown'], '手机改的周会');
    // 改正文和移动都生效
    expect(server.notes[n1]!['folder_id'], isNull);
    // n2：手机改名、删除，Web 置顶，都生效
    expect(server.notes[n2]!['title'], '购物清单');
    expect(server.notes[n2]!['pinned'], isTrue);
    expect(server.notes[n2]!['deleted_at'], isNotNull);
    // n5 被 Web 彻底删除，手机的改动另存成了新笔记
    expect(server.notes.containsKey(n5), isFalse);
    final saved = server.notes.values.singleWhere((n) => n['title'] == '要被彻底删除的 $run');
    expect(jsonDecode(server.contents[saved['id']]!)['markdown'], '手机改的');
    expect(server.notes[n3]!['folder_id'], g);
    expect(server.notes.containsKey(purged), isFalse);
    expect(server.folders[f1]!['name'], '工作（改名）');

    // 4. 再同步一次（拉回自己推上去的），本地和服务端逐字段一致
    await sync();
    final local = await localSnapshot(db);
    final latest = await web.snapshot();
    expect(local.folders, latest.folders);
    expect(local.notes, latest.notes);
    expect(local.contents, latest.contents);

    // 5. 新设备从头同步：和服务端一样
    final fresh = openDb('fresh');
    addTearDown(fresh.close);
    final freshReport = await SyncEngine(db: fresh, api: phoneApi, instanceId: instanceId, owner: 'fresh').sync();
    expect(freshReport.status, SyncStatus.ok);
    final freshLocal = await localSnapshot(fresh);
    expect(freshLocal.folders, latest.folders);
    expect(freshLocal.notes, latest.notes);
    expect(freshLocal.contents, latest.contents);
  });

  test('私密流（M11）：两边交替写、制造冲突之后，本地的密文和服务端完全一致；新设备从头同步也一样，解得开', () async {
    final crypto = await sc.SnCrypto.init();
    final keyring = await web.createVault(crypto, instanceId);
    addTearDown(keyring.dispose);
    // 手机用二级密码解锁：服务端进入解锁态，交出密钥槽，解出同一把 Vault Key
    final phoneKeyring = await unlockVault(phoneApi, crypto, instanceId);
    addTearDown(phoneKeyring.dispose);
    final cipher = VaultCipher(phoneKeyring);
    addTearDown(cipher.dispose);

    final db = openDb('vault-phone');
    addTearDown(db.close);
    final vault = VaultLibrary(db, cipher);
    final engine = SyncEngine(db: db, api: phoneApi, instanceId: instanceId, owner: 'vault-phone');
    Future<SyncReport> sync() async {
      final report = await engine.sync(vault: cipher);
      expect((report.status, report.vault), (SyncStatus.ok, VaultSyncOutcome.synced), reason: '$report');
      return report;
    }

    NoteBody body(String text) => NoteBody(format: 'markdown', markdown: text, excerpt: text, schemaVersion: 0);

    // 1. Web 建的
    final web1 = uuidv7();
    final webDek = keyring.newDek(web1);
    expect(
      (await web.pushVault('note.create', web1, {
        'folder_id': null,
        'meta_enc': keyring.sealNoteMeta(webDek.dek, web1, const NoteMeta(title: 'Web 的私密笔记')),
        'wrapped_dek': webDek.wrapped,
        'format': 'markdown',
        'schema_version': 0,
        'content_enc': keyring.sealNoteContent(
          webDek.dek,
          web1,
          1,
          const NoteContent(format: 'markdown', markdown: '一'),
        ),
      })).status,
      MutationStatus.ok,
    );
    await sync();
    expect(cipher.noteMeta((await db.vaultNoteById(web1))!).title, 'Web 的私密笔记');

    // 2. 手机离线改，Web 也改同一篇：冲突
    final folder = await vault.createFolder(name: '手机建的私密文件夹');
    final mine = await vault.createNote(folderId: folder, title: '手机写的', body: body('手机的正文'));
    await vault.saveContent(web1, body('手机改的'));
    expect(
      (await web.pushVault('note.put_content', web1, {
        'base_content_version': 1,
        'format': 'markdown',
        'schema_version': 0,
        'content_enc': keyring.sealNoteContent(
          webDek.dek,
          web1,
          2,
          const NoteContent(format: 'markdown', markdown: 'Web 改的'),
        ),
      })).status,
      MutationStatus.ok,
    );
    final report = await sync();
    expect(report.conflicts, 1);
    expect(await db.select(db.pendingMutations).get(), isEmpty);

    // 3. 服务端的密文用 Web 的钥匙解得开：冲突副本、手机建的
    final server = await web.vaultSnapshot();
    String serverText(String id) {
      final note = server.notes[id]!;
      final dek = keyring.openDek(note['wrapped_dek'] as String, id);
      final content = jsonDecode(server.contents[id]!) as Map<String, Object?>;
      return keyring.openNoteContent(dek, id, content['v'] as int, content['enc'] as String).markdown;
    }

    expect(serverText(web1), 'Web 改的');
    expect(serverText(mine), '手机的正文');
    final copy = server.notes.keys.singleWhere((id) => id != web1 && id != mine);
    expect(serverText(copy), '手机改的');

    // 4. 再同步一次，本地的密文和服务端逐字段一致
    await sync();
    final local = await localVaultSnapshot(db);
    final latest = await web.vaultSnapshot();
    expect(local.folders, latest.folders);
    expect(local.notes, latest.notes);
    expect(local.contents, latest.contents);

    // 5. 新设备从头同步私密流
    final fresh = openDb('vault-fresh');
    addTearDown(fresh.close);
    final freshReport = await SyncEngine(
      db: fresh,
      api: phoneApi,
      instanceId: instanceId,
      owner: 'vault-fresh',
    ).sync(vault: cipher);
    expect(freshReport.vault, VaultSyncOutcome.synced);
    final freshLocal = await localVaultSnapshot(fresh);
    expect(freshLocal.notes, latest.notes);
    expect(freshLocal.contents, latest.contents);
  });
}
