// M11 阶段 8：普通区和私密笔记本之间移动（docs/09-sync-protocol.md 第 9 节）。
// 移入：读出明文、附件在本机加密后传上去、私密流里新建（只有密文，带着原来的时间）、确认之后普通区的那份带「安全清除」
// 彻底删除，本机的明文缓存删掉；移出反过来；整个文件夹（子文件夹跟着走，回收站里的到那边仍在回收站里）；没解锁时先去
// 解锁；有没推上去的改动的不移；新建被拒绝时撤销、原来的不动；删除没推上去时留在队列里；顺带删除全部备份要再次验证；
// 笔记页的「更多」里移走之后回到列表；移的时候屏幕常亮。
// 加解密是真的（sn_crypto），「Web」用同一把 Vault Key 往假服务端放密文（support/fake_vault.dart）。
import 'dart:async';
import 'dart:convert';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:dio/dio.dart' show DioException;
import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/attachments/attachments.dart';
import 'package:securenote/domain/instances/instance_api.dart';
import 'package:securenote/domain/vault/vault_session.dart';
import 'package:securenote/domain/vault/zone_move.dart';
import 'package:sn_crypto/sn_crypto.dart';
import 'package:sn_store/sn_store.dart';

import 'support/app_harness.dart';
import 'support/fake_instance.dart';
import 'support/fake_vault.dart';
import 'support/library_helpers.dart';

const vaultPassword = 'vault pass 123';
const noteA = '0192f3a4-0000-7000-8000-0000000e000a';
const noteB = '0192f3a4-0000-7000-8000-0000000e000b';
const noteC = '0192f3a4-0000-7000-8000-0000000e000c';
const folderX = '0192f3a4-0000-7000-8000-0000000e00f1';
const folderY = '0192f3a4-0000-7000-8000-0000000e00f2';
const imageA = '0192f3a4-0000-7000-8000-0000000e00a1';
const vaultNote = '0192f3a4-0000-7000-8000-0000000e100a';
const vaultImage = '0192f3a4-0000-7000-8000-0000000e10a1';

/// 普通区在服务端的样子：拉取时一次给出（游标 0 → 2），推上来的都记下，按 [refuse] 拒绝
class NormalServer {
  NormalServer(this.server) {
    server.routes['GET $origin/api/v1/sync/changes'] = (request, _) {
      final fresh = request.uri.queryParameters['cursor'] == '0';
      return json(200, {
        'epoch': 1,
        'seq': 2,
        'folders': fresh ? folders.values.toList() : const <Object>[],
        'notes': fresh ? notes.values.toList() : const <Object>[],
        'attachments': fresh ? attachments.values.toList() : const <Object>[],
        'vault_folders': <Object>[],
        'vault_notes': <Object>[],
        'vault_attachments': <Object>[],
        'deleted': <Object>[],
        'next_cursor': 2,
        'has_more': false,
      });
    };
    server.routes['POST $origin/api/v1/sync/contents'] = (_, body) {
      final ids = ((body! as Map)['ids'] as List).cast<String>();
      return json(200, {
        'contents': [for (final id in ids) ?bodies[id]],
        'vault_contents': <Object>[],
        'remaining_ids': <String>[],
        'missing_ids': [
          for (final id in ids)
            if (!bodies.containsKey(id)) id,
        ],
      });
    };
    // 两条流的推送都经过这里（私密流的由 VaultServer 先记下、检查解锁态再转过来）
    server.routes['POST $origin/api/v1/sync/push'] = (request, body) {
      final map = (body! as Map).cast<String, Object?>();
      final scope = map['scope'] as String;
      final mutations = (map['mutations']! as List).cast<Map<String, Object?>>();
      if (scope == 'normal') pushed.addAll(mutations);
      if (mutations.any((m) => offline.contains((scope, m['type'])))) {
        throw DioException.connectionError(requestOptions: request, reason: 'offline');
      }
      return json(200, {
        'results': [
          for (final m in mutations)
            if (refuse[(scope, m['type'])] case final code?)
              {
                'mutation_id': m['mutation_id'],
                'status': 'rejected',
                'change_seq': null,
                'content_version': null,
                'error': {'code': code, 'message': code},
                'has_more': false,
              }
            else
              {
                'mutation_id': m['mutation_id'],
                'status': 'ok',
                'change_seq': null,
                'content_version': null,
                'has_more': false,
              },
        ],
      });
    };
  }

  final FakeInstance server;
  final folders = <String, Map<String, Object?>>{};
  final notes = <String, Map<String, Object?>>{};
  final bodies = <String, Map<String, Object?>>{};
  final attachments = <String, Map<String, Object?>>{};

  /// 推上来的普通区的变更
  final pushed = <Map<String, Object?>>[];

  /// (scope, type) → 拒绝时的错误码
  final refuse = <(String, String), String>{};

  /// (scope, type)：推这种变更时连不上
  final offline = <(String, String)>{};

  void folder(String id, String name, {String? parentId, String sortKey = 'a1', int? deletedAt}) => folders[id] = {
    'id': id,
    'parent_id': parentId,
    'name': name,
    'sort_key': sortKey,
    'created_at': 1700000000000,
    'updated_at': 1700000001000,
    'deleted_at': deletedAt,
    'change_seq': 1,
  };

  void note(String id, String title, String markdown, {String? folderId, int? deletedAt, bool pinned = false}) {
    notes[id] = {
      'id': id,
      'folder_id': folderId,
      'title': title,
      'excerpt': markdown,
      'format': 'markdown',
      'pinned': pinned,
      'schema_version': 0,
      'content_version': 1,
      'content_size': utf8.encode(markdown).length,
      'created_at': 1700000000000,
      'updated_at': 1700000002000,
      'deleted_at': deletedAt,
      'change_seq': 2,
    };
    bodies[id] = {
      'id': id,
      'format': 'markdown',
      'schema_version': 0,
      'content_version': 1,
      'doc': null,
      'markdown': markdown,
    };
  }

  void attachment(String id, int size, {required String name, required String mime}) => attachments[id] = {
    'id': id,
    'kind': mime.startsWith('image/') ? 'image' : 'file',
    'status': 'committed',
    'size': size,
    'name': name,
    'mime': mime,
    'width': null,
    'height': null,
    'duration_ms': null,
    'sha256': null,
    'has_thumb': false,
    'created_at': 1700000000000,
    'change_seq': 1,
  };
}

void main() {
  late SnCrypto crypto;

  setUpAll(() async {
    crypto = await SnCrypto.init();
  });

  List<int> pattern(int length, [int step = 1]) => List.generate(length, (i) => (i * step) % 251);

  /// 登录着的实例：启用了附件，私密笔记本已经在 Web 上创建好。[prepare] 往服务端放东西
  Future<(Harness, NormalServer, VaultServer, AttachmentServer)> pumpZones(
    WidgetTester tester, {
    void Function(NormalServer normal, VaultServer vault, AttachmentServer files)? prepare,
  }) async {
    late NormalServer normal;
    late VaultServer vault;
    late AttachmentServer files;
    final h = await pumpLoggedIn(
      tester,
      crypto: crypto,
      prepare: (h) async {
        // 普通区的路由先放：VaultServer 把普通区的请求转给它们
        normal = NormalServer(h.server);
        vault = VaultServer(h.server, crypto);
        files = AttachmentServer(h.server, vaultUnlocked: () => vault.unlocked);
        await vault.seed(password: vaultPassword);
        prepare?.call(normal, vault, files);
      },
    );
    await settleIo(tester);
    return (h, normal, vault, files);
  }

  Future<void> unlock(WidgetTester tester) async {
    await openVault(tester);
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tester.tap(find.byKey(const Key('vault-unlock-submit')));
    await settleIo(tester, until: () => find.byKey(const Key('vault-banner')).evaluate().isNotEmpty);
    await settleIo(tester);
  }

  /// 长按一行，在菜单里点「移入私密笔记本」/「移出到普通区」
  Future<void> openZoneMove(WidgetTester tester, String row, String action) async {
    await tester.longPress(find.byKey(Key(row)));
    await tester.pumpAndSettle();
    await tapKey(tester, action);
  }

  /// 点确认，等它移完（对话框关掉，或者到了结果那一步）
  Future<void> confirmMove(WidgetTester tester) async {
    await tester.tap(find.byKey(const Key('zone-move-confirm')));
    await settleIo(
      tester,
      rounds: 600,
      until: () =>
          find.byKey(const Key('zone-move-dialog-running')).evaluate().isEmpty &&
          find.byKey(const Key('zone-move-dialog-confirm')).evaluate().isEmpty,
    );
    await settleIo(tester);
  }

  VaultHandle handleOf(Harness h) => h.container.read(vaultSessionProvider).handle!;

  /// 私密笔记本里（本地库）的笔记，解开之后：标题 → 正文
  Future<Map<String, String>> vaultNotes(WidgetTester tester, Harness h) async {
    final handle = handleOf(h);
    final db = storeOf(h);
    final out = <String, String>{};
    await tester.runAsync(() async {
      for (final row in await db.select(db.vaultNotes).get()) {
        final content = await db.vaultContentById(row.id);
        out[handle.cipher.noteMeta(row).title] = content == null ? '' : handle.cipher.content(row, content).markdown;
      }
    });
    return out;
  }

  Future<T> io<T>(WidgetTester tester, Future<T> Function() action) async => (await tester.runAsync(action)) as T;

  testWidgets('移入一篇带图片的笔记：附件在本机加密后传上去，私密流里新建（只有密文、带着原来的时间），确认之后普通区的那份'
      '带安全清除彻底删除，本机的明文缓存删掉；移的时候屏幕常亮', (tester) async {
    final image = pattern(2000, 3);
    final (h, normal, vault, files) = await pumpZones(
      tester,
      prepare: (normal, vault, files) {
        normal.note(noteA, '工资单', '收入明细 ![](sn-attachment:$imageA)', pinned: true);
        normal.attachment(imageA, image.length, name: 'pay.png', mime: 'image/png');
        files.serve(imageA, image, mime: 'image/png');
      },
    );
    // 先在普通区看一次图片：明文进了缓存
    final cache = (await io(tester, () => h.container.read(attachmentFilesProvider.future)))!;
    await io(tester, () async {
      final client = (await h.container.read(instanceClientProvider)())!;
      await cache.fetch(client, imageA);
      client.close();
    });
    expect(cache.fileOf(imageA).existsSync(), isTrue);
    await unlock(tester);
    await tapKey(tester, 'tab-notes');

    await openZoneMove(tester, 'note-$noteA', 'note-action-zone');
    expect(find.text('把这篇笔记移入私密笔记本'), findsOneWidget);
    expect(find.textContaining('「工资单」和附件会加密后放进私密笔记本'), findsOneWidget);
    expect(find.textContaining('Cloudflare 的历史备份最长 7 天'), findsOneWidget);
    expect(find.text('这篇笔记的分享会被撤销。'), findsOneWidget);
    await confirmMove(tester);
    expect(find.text('已移入私密笔记本'), findsOneWidget);
    expect(h.window.keepScreenOnCalls, [true, false]);

    // 附件：交给服务端的是密文，解开是原来的图片和名称
    final init = files.inits.single;
    expect(init['scope'], 'vault');
    expect((init['kind'], init['name'], init['mime']), ('file', '', 'application/octet-stream'));
    final newImage = init['id']! as String;
    expect(newImage, isNot(imageA));
    final opened = vault.openUploaded(init, files.files[newImage]!, files.thumbs[newImage]);
    expect(opened.plain, image);
    expect((opened.meta.name, opened.meta.mime), ('pay.png', 'image/png'));

    // 私密流：新建的笔记只有密文，带着原来的置顶和时间
    final created = vault.pushed.singleWhere((m) => m['type'] == 'note.create');
    expect(created['id'], isNot(noteA));
    expect((created['pinned'], created['created_at'], created['updated_at']), (true, 1700000000000, 1700000002000));
    expect(created['attachment_ids'], [newImage]);
    expect(pushedContains(vault, '工资单'), isFalse);
    expect(pushedContains(vault, '收入明细'), isFalse);
    expect(await vaultNotes(tester, h), {'工资单': '收入明细 ![](sn-attachment:$newImage)'});

    // 普通区：确认之后带安全清除彻底删除；本地没有了，明文的缓存也删掉了
    final purge = normal.pushed.singleWhere((m) => m['type'] == 'note.purge');
    expect((purge['id'], purge['secure']), (noteA, true));
    final db = storeOf(h);
    expect(await io(tester, () => db.noteById(noteA)), isNull);
    expect(await io(tester, () => db.pendingFor(noteA)), isEmpty);
    expect(cache.fileOf(imageA).existsSync(), isFalse);
    expect(find.byKey(const Key('note-$noteA')), findsNothing);
  });

  testWidgets('移出一篇带图片的私密笔记：解密后以明文新建在普通区，附件解密后传上去（带名称、类型），私密笔记本里的那份'
      '带安全清除彻底删除', (tester) async {
    final image = pattern(1500, 7);
    final (h, normal, vault, files) = await pumpZones(
      tester,
      prepare: (normal, vault, files) {
        vault.webNote(vaultNote, title: '体检报告', markdown: '血压正常 ![](sn-attachment:$vaultImage)');
        vault.webAttachment(vaultImage, image, name: 'scan.png', mime: 'image/png');
      },
    );
    await unlock(tester);
    await openZoneMove(tester, 'note-$vaultNote', 'note-action-zone');
    expect(find.text('把这篇笔记移出到普通区'), findsOneWidget);
    expect(find.textContaining('服务端（包括 Cloudflare 账号）能读到这些内容'), findsOneWidget);
    await confirmMove(tester);
    expect(find.text('已移出到普通区'), findsOneWidget);

    final init = files.inits.single;
    expect((init['scope'], init['name'], init['mime'], init['kind']), ('normal', 'scan.png', 'image/png', 'image'));
    final newImage = init['id']! as String;
    expect(files.files[newImage], image);

    final created = normal.pushed.singleWhere((m) => m['type'] == 'note.create');
    expect((created['title'], created['markdown']), ('体检报告', '血压正常 ![](sn-attachment:$newImage)'));
    expect(created['attachment_ids'], [newImage]);
    final purge = vault.pushed.singleWhere((m) => m['type'] == 'note.purge');
    expect((purge['id'], purge['secure']), (vaultNote, true));
    final db = storeOf(h);
    expect(await io(tester, () => db.vaultNoteById(vaultNote)), isNull);
    expect((await io(tester, () => db.noteById(created['id']! as String)))!.title, '体检报告');
  });

  testWidgets('移入整个文件夹：子文件夹保持原来的排序，回收站里的笔记到那边仍在回收站里；笔记逐篇删，最后删原来的文件夹；'
      '进度按篇数', (tester) async {
    final (h, normal, vault, _) = await pumpZones(
      tester,
      prepare: (normal, vault, files) {
        normal.folder(folderX, '税务');
        normal.folder(folderY, '2025', parentId: folderX, sortKey: 'a7');
        normal.note(noteA, '申报表', '个税', folderId: folderX);
        normal.note(noteB, '发票', '餐饮', folderId: folderY);
        normal.note(noteC, '旧草稿', '作废', folderId: folderY, deletedAt: 1700000005000);
      },
    );
    await unlock(tester);
    await tapKey(tester, 'tab-notes');
    await openZoneMove(tester, 'folder-$folderX', 'folder-action-zone');
    expect(find.text('把这个文件夹移入私密笔记本'), findsOneWidget);
    expect(find.text('其中已在回收站里的内容也一并移过去，到那边仍在回收站里。'), findsOneWidget);
    await confirmMove(tester);
    expect(find.text('已把 3 篇笔记移入私密笔记本'), findsOneWidget);

    final folders = vault.pushed.where((m) => m['type'] == 'folder.put').toList();
    expect(folders, hasLength(2));
    expect(folders[0]['parent_id'], isNull);
    expect((folders[1]['parent_id'], folders[1]['sort_key']), (folders[0]['id'], 'a7'));
    final creates = vault.pushed.where((m) => m['type'] == 'note.create').toList();
    expect(creates, hasLength(3));
    final trashed = vault.pushed.where((m) => m['type'] == 'note.delete').toList();
    expect(trashed.single['id'], creates[2]['id']);
    final purges = normal.pushed.where((m) => m['type'] == 'note.purge').toList();
    expect([for (final m in purges) m['id']], [noteA, noteB, noteC]);
    expect(purges.every((m) => m['secure'] == true), isTrue);
    expect(normal.pushed.last, containsPair('type', 'folder.purge'));
    expect(normal.pushed.last, containsPair('id', folderX));
    expect(pushedContains(vault, '税务'), isFalse);

    final db = storeOf(h);
    expect(await io(tester, () => db.select(db.folders).get()), isEmpty);
    expect(await io(tester, () => db.select(db.notes).get()), isEmpty);
    expect((await vaultNotes(tester, h)).keys.toSet(), {'申报表', '发票', '旧草稿'});
    final reader = handleOf(h).reader;
    final index = await io(tester, reader.read);
    expect({for (final f in index.folders) f.name}, {'税务', '2025'});
    expect(index.notes.values.singleWhere((n) => n.title == '旧草稿').deletedAt, isNotNull);
  });

  testWidgets('私密笔记本没解锁：先问要不要过去，点了去私密笔记本', (tester) async {
    final (h, normal, vault, _) = await pumpZones(
      tester,
      prepare: (normal, vault, files) => normal.note(noteA, '工资单', '收入'),
    );
    await tapKey(tester, 'tab-notes');
    await openZoneMove(tester, 'note-$noteA', 'note-action-zone');
    expect(find.text('先解锁私密笔记本'), findsOneWidget);
    await tapKey(tester, 'zone-go-unlock');
    expect(find.byKey(const Key('vault-password')), findsOneWidget);
    expect(normal.pushed, isEmpty);
    expect(vault.pushed, isEmpty);
    expect(h.window.keepScreenOnCalls, isEmpty);
  });

  testWidgets('有没推上去的改动（被拒绝的）：这篇不移，说明原因；什么都没推', (tester) async {
    final (h, normal, vault, _) = await pumpZones(
      tester,
      prepare: (normal, vault, files) => normal.note(noteA, '工资单', '收入'),
    );
    final db = storeOf(h);
    await io(
      tester,
      () => db
          .into(db.pendingMutations)
          .insert(
            PendingMutationsCompanion.insert(
              mutationId: 'stuck-1',
              entity: 'note',
              entityId: noteA,
              type: MutationKind.notePutMeta,
              fields: const Value('["title"]'),
              createdAt: 1,
              rejectedCode: const Value('invalid_request'),
            ),
          ),
    );
    await unlock(tester);
    await tapKey(tester, 'tab-notes');
    await openZoneMove(tester, 'note-$noteA', 'note-action-zone');
    await confirmMove(tester);
    expect(find.byKey(const Key('zone-move-dialog-done')), findsOneWidget);
    expect(find.textContaining('这篇笔记还有改动没同步完'), findsOneWidget);
    expect(vault.pushed.where((m) => m['type'] == 'note.create'), isEmpty);
    expect(normal.pushed.where((m) => m['type'] == 'note.purge'), isEmpty);
    await tapKey(tester, 'zone-move-close');
    expect(find.byKey(const Key('note-$noteA')), findsOneWidget);
  });

  testWidgets('私密流不接受新建：撤销（本地没有它、不推删除），原来的那份不动', (tester) async {
    final (h, normal, vault, _) = await pumpZones(
      tester,
      prepare: (normal, vault, files) {
        normal.note(noteA, '工资单', '收入');
        normal.refuse[('vault', 'note.create')] = 'database_full';
      },
    );
    await unlock(tester);
    await tapKey(tester, 'tab-notes');
    await openZoneMove(tester, 'note-$noteA', 'note-action-zone');
    await confirmMove(tester);
    expect(find.text('没有移动：服务器没有接受（database_full）。'), findsOneWidget);
    final db = storeOf(h);
    expect(await io(tester, () => db.select(db.vaultNotes).get()), isEmpty);
    expect(await io(tester, () => db.select(db.pendingMutations).get()), isEmpty);
    expect(await io(tester, () => db.noteById(noteA)), isNotNull);
    expect(normal.pushed.where((m) => m['type'] == 'note.purge'), isEmpty);
  });

  testWidgets('删除原来的那份时连不上：新的那份已经在私密笔记本里，原来的本地删了，删除留在队列里（带安全清除），'
      '结果里说下次同步时删', (tester) async {
    final (h, normal, vault, _) = await pumpZones(
      tester,
      prepare: (normal, vault, files) {
        normal.note(noteA, '工资单', '收入');
        normal.offline.add(('normal', 'note.purge'));
      },
    );
    await unlock(tester);
    await tapKey(tester, 'tab-notes');
    await openZoneMove(tester, 'note-$noteA', 'note-action-zone');
    await confirmMove(tester);
    expect(find.byKey(const Key('zone-move-dialog-done')), findsOneWidget);
    expect(find.byKey(const Key('zone-move-line-success')), findsOneWidget);
    expect(find.textContaining('普通区里原来的那份这次没能从服务器上删掉'), findsOneWidget);
    final db = storeOf(h);
    expect(await io(tester, () => db.noteById(noteA)), isNull);
    final queued = await io(tester, () => db.pendingFor(noteA));
    expect(queued.single.type, MutationKind.notePurge);
    expect(jsonDecode(queued.single.wire!), containsPair('secure', true));
    expect((await vaultNotes(tester, h)).keys, ['工资单']);
  });

  /// 上锁，再用二级密码解锁（私密页刚解锁时会问要不要接着做上次的移动）
  Future<void> relock(WidgetTester tester) async {
    await openVault(tester);
    await tapKey(tester, 'vault-lock');
    await tester.enterText(find.byKey(const Key('vault-password')), vaultPassword);
    await tester.tap(find.byKey(const Key('vault-unlock-submit')));
    await settleIo(tester, until: () => find.byKey(const Key('vault-banner')).evaluate().isNotEmpty);
    await settleIo(tester);
  }

  testWidgets('移文件夹时私密流的新建连不上：停下来，记录留在本地库（只有 id，没有名称和内容），原来的都还在；'
      '上锁再解锁时问要不要接着做，继续之后移完、记录删掉（D44）', (tester) async {
    final (h, normal, vault, _) = await pumpZones(
      tester,
      prepare: (normal, vault, files) {
        normal.folder(folderX, '税务');
        normal.note(noteA, '申报表', '个税', folderId: folderX);
        normal.note(noteB, '发票', '餐饮', folderId: folderX);
        normal.offline.add(('vault', 'note.create'));
      },
    );
    await unlock(tester);
    await tapKey(tester, 'tab-notes');
    await openZoneMove(tester, 'folder-$folderX', 'folder-action-zone');
    await confirmMove(tester);
    expect(find.textContaining('移动中断了'), findsOneWidget);
    expect(find.textContaining('原来的那份（含分享链接）还在普通区'), findsOneWidget);
    final db = storeOf(h);
    final saved = (await io(tester, db.readState)).zoneMove!;
    for (final id in [folderX, noteA, noteB]) {
      expect(saved, contains(id));
    }
    for (final secret in ['税务', '申报表', '发票', '个税', '餐饮']) {
      expect(saved, isNot(contains(secret)));
    }
    expect(await io(tester, () => db.noteById(noteA)), isNotNull);
    expect(await io(tester, () => db.noteById(noteB)), isNotNull);
    expect(normal.pushed.where((m) => m['type'] == 'note.purge'), isEmpty);
    await tapKey(tester, 'zone-move-close');

    normal.offline.clear();
    await relock(tester);
    expect(find.byKey(const Key('zone-move-dialog-resume')), findsOneWidget);
    expect(find.text('上次把文件夹「税务」移入私密笔记本时中断了。还剩 2 篇没处理。'), findsOneWidget);
    // 移入的：写明原来那份的明文和分享链接还在普通区（2026-12-08 安全自查）
    expect(find.textContaining('普通区里的明文和分享链接请自己检查并删除'), findsOneWidget);
    expect(find.byKey(const Key('zone-resume-backups')), findsNothing);
    await tester.tap(find.byKey(const Key('zone-resume-continue')));
    await settleIo(
      tester,
      rounds: 600,
      until: () =>
          find.byKey(const Key('zone-move-dialog-running')).evaluate().isEmpty &&
          find.byKey(const Key('zone-move-dialog-resume')).evaluate().isEmpty,
    );
    await settleIo(tester);
    expect(find.text('已把 2 篇笔记移入私密笔记本'), findsOneWidget);
    // 文件夹上次就建好了，没有再建一个
    expect(vault.pushed.where((m) => m['type'] == 'folder.put'), hasLength(1));
    expect([for (final m in normal.pushed.where((m) => m['type'] == 'note.purge')) m['id']], [noteA, noteB]);
    expect(normal.pushed.last, containsPair('type', 'folder.purge'));
    expect(await io(tester, () => db.select(db.notes).get()), isEmpty);
    expect((await vaultNotes(tester, h)).keys.toSet(), {'申报表', '发票'});
    expect((await io(tester, db.readState)).zoneMove, isNull);
  });

  testWidgets('问要不要接着做时点「放弃」：记录删掉，下次解锁不再问；已经移过去的不变', (tester) async {
    final (h, normal, vault, _) = await pumpZones(
      tester,
      prepare: (normal, vault, files) {
        normal.note(noteA, '工资单', '收入');
        normal.offline.add(('vault', 'note.create'));
      },
    );
    await unlock(tester);
    await tapKey(tester, 'tab-notes');
    await openZoneMove(tester, 'note-$noteA', 'note-action-zone');
    await confirmMove(tester);
    expect(find.textContaining('移动中断了'), findsOneWidget);
    await tapKey(tester, 'zone-move-close');
    normal.offline.clear();

    await relock(tester);
    expect(find.text('上次把笔记「工资单」移入私密笔记本时中断了。还剩 1 篇没处理。'), findsOneWidget);
    await tapKey(tester, 'zone-resume-discard');
    await settleIo(tester);
    final db = storeOf(h);
    expect((await io(tester, db.readState)).zoneMove, isNull);
    expect(await io(tester, () => db.noteById(noteA)), isNotNull);
    await relock(tester);
    expect(find.byKey(const Key('zone-move-dialog-resume')), findsNothing);
  });

  testWidgets('移入时勾「同时删除现有的全部备份」：移完之后删，服务端要再次验证时输主密码', (tester) async {
    final (h, normal, vault, _) = await pumpZones(
      tester,
      prepare: (normal, vault, files) => normal.note(noteA, '工资单', '收入'),
    );
    var deleted = 0;
    h.server.routes['GET $origin/api/v1/backups'] = (_, _) => json(200, {
      'settings': {'enabled': true, 'interval_days': 7, 'keep': 3, 'retain_attachments': true},
      'backups': [
        {
          'id': 'b1',
          'status': 'complete',
          'triggered_by': 'schedule',
          'started_at': 1700000000000,
          'completed_at': 1700000001000,
          'bytes': 100,
          'note_count': 1,
          'chunk_count': 1,
          'error': null,
        },
      ],
      'total_bytes': 100,
      'next_backup_at': null,
    });
    h.server.routes['DELETE $origin/api/v1/backups'] = (_, _) {
      if (!vault.reauthed) return apiError(403, 'reauth_required');
      deleted++;
      return json(200, {'removed': 1});
    };
    await unlock(tester);
    await tapKey(tester, 'tab-notes');
    await openZoneMove(tester, 'note-$noteA', 'note-action-zone');
    await settleIo(tester, until: () => find.byKey(const Key('zone-move-purge-backups')).evaluate().isNotEmpty);
    expect(find.text('同时删除现有的全部备份'), findsOneWidget);
    await tester.tap(find.byKey(const Key('zone-move-purge-backups')));
    await tester.pump();
    await tester.tap(find.byKey(const Key('zone-move-confirm')));
    await settleIo(tester, rounds: 600, until: () => find.byKey(const Key('reauth-dialog')).evaluate().isNotEmpty);
    await tester.enterText(find.byKey(const Key('reauth-password')), 'correct horse');
    await tester.tap(find.byKey(const Key('reauth-submit')));
    await settleIo(
      tester,
      rounds: 600,
      until: () => find.byKey(const Key('zone-move-dialog-running')).evaluate().isEmpty,
    );
    await settleIo(tester);
    expect(deleted, 1);
    expect(find.text('已移入私密笔记本；现有的备份已全部删除'), findsOneWidget);
  });

  /// 服务端有一份备份；删除全部备份要再次验证过。返回删了几次
  int Function() serveBackups(Harness h, VaultServer vault) {
    var deleted = 0;
    h.server.routes['GET $origin/api/v1/backups'] = (_, _) => json(200, {
      'settings': {'enabled': true, 'interval_days': 7, 'keep': 3, 'retain_attachments': true},
      'backups': [
        if (deleted == 0)
          {
            'id': 'b1',
            'status': 'complete',
            'triggered_by': 'schedule',
            'started_at': 1700000000000,
            'completed_at': 1700000001000,
            'bytes': 100,
            'note_count': 1,
            'chunk_count': 1,
            'error': null,
          },
      ],
      'total_bytes': 100,
      'next_backup_at': null,
    });
    h.server.routes['DELETE $origin/api/v1/backups'] = (_, _) {
      if (!vault.reauthed) return apiError(403, 'reauth_required');
      deleted++;
      return json(200, {'removed': 1});
    };
    return () => deleted;
  }

  testWidgets('勾了删除全部备份、移的途中断网：中断时说明备份还没删；接着做完时再删（2026-12-08 安全自查）', (tester) async {
    final (h, normal, vault, _) = await pumpZones(
      tester,
      prepare: (normal, vault, files) {
        normal.note(noteA, '工资单', '收入');
        normal.offline.add(('vault', 'note.create'));
      },
    );
    final deleted = serveBackups(h, vault);
    await unlock(tester);
    await tapKey(tester, 'tab-notes');
    await openZoneMove(tester, 'note-$noteA', 'note-action-zone');
    await settleIo(tester, until: () => find.byKey(const Key('zone-move-purge-backups')).evaluate().isNotEmpty);
    await tester.tap(find.byKey(const Key('zone-move-purge-backups')));
    await tester.pump();
    await confirmMove(tester);
    expect(find.textContaining('移动中断了'), findsOneWidget);
    expect(find.text('移入时选了同时删除现有的全部备份：还没有删，接着做完时再删。'), findsOneWidget);
    expect(deleted(), 0);
    await tapKey(tester, 'zone-move-close');
    normal.offline.clear();

    await relock(tester);
    expect(find.byKey(const Key('zone-resume-backups')), findsOneWidget);
    await tester.tap(find.byKey(const Key('zone-resume-continue')));
    await settleIo(tester, rounds: 600, until: () => find.byKey(const Key('reauth-dialog')).evaluate().isNotEmpty);
    await tester.enterText(find.byKey(const Key('reauth-password')), 'correct horse');
    await tester.tap(find.byKey(const Key('reauth-submit')));
    await settleIo(
      tester,
      rounds: 600,
      until: () =>
          find.byKey(const Key('zone-move-dialog-running')).evaluate().isEmpty &&
          find.byKey(const Key('zone-move-dialog-resume')).evaluate().isEmpty,
    );
    await settleIo(tester);
    expect(deleted(), 1);
    expect(find.text('已移入私密笔记本；现有的备份已全部删除'), findsOneWidget);
    expect((await io(tester, storeOf(h).readState)).zoneMove, isNull);
  });

  testWidgets('勾了删除全部备份、中断之后放弃：说明备份没有删', (tester) async {
    final (h, normal, vault, _) = await pumpZones(
      tester,
      prepare: (normal, vault, files) {
        normal.note(noteA, '工资单', '收入');
        normal.offline.add(('vault', 'note.create'));
      },
    );
    final deleted = serveBackups(h, vault);
    await unlock(tester);
    await tapKey(tester, 'tab-notes');
    await openZoneMove(tester, 'note-$noteA', 'note-action-zone');
    await settleIo(tester, until: () => find.byKey(const Key('zone-move-purge-backups')).evaluate().isNotEmpty);
    await tester.tap(find.byKey(const Key('zone-move-purge-backups')));
    await tester.pump();
    await confirmMove(tester);
    await tapKey(tester, 'zone-move-close');
    normal.offline.clear();

    await relock(tester);
    await tapKey(tester, 'zone-resume-discard');
    await settleIo(tester);
    expect(find.text('现有的备份没有删除，可在网页版的设置 · 备份里手动删除。'), findsOneWidget);
    expect(deleted(), 0);
    expect((await io(tester, storeOf(h).readState)).zoneMove, isNull);
    await tapKey(tester, 'zone-move-close');
    expect(find.byKey(const Key('zone-move-dialog-done')), findsNothing);
  });

  testWidgets('笔记页的「更多」：先存好编辑器里的改动，移过去之后回到列表', (tester) async {
    final (h, normal, vault, _) = await pumpZones(
      tester,
      prepare: (normal, vault, files) => normal.note(noteA, '工资单', '收入'),
    );
    await unlock(tester);
    await tapKey(tester, 'tab-notes');
    await tapKey(tester, 'note-$noteA');
    await tapKey(tester, 'note-more');
    expect(find.text('移入私密笔记本'), findsOneWidget);
    await tapKey(tester, 'note-action-zone');
    await confirmMove(tester);
    expect(find.text('已移入私密笔记本'), findsOneWidget);
    expect(find.byKey(const Key('note-more')), findsNothing);
    expect(find.byKey(const Key('note-$noteA')), findsNothing);
    expect((await vaultNotes(tester, h)).keys, ['工资单']);
  });

  testWidgets('移动的时候离开 App：超过设定的时长也先不锁，移完还在后台就锁；移的途中回来了，移完不锁', (tester) async {
    final (h, normal, vault, _) = await pumpZones(tester);
    await unlock(tester);
    final session = h.container.read(vaultSessionProvider.notifier);
    var release = Completer<void>();
    var holding = session.keepUnlocked(() => release.future);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump(const Duration(minutes: 3));
    expect(session.handle, isNotNull, reason: '移动还没完，不锁');
    release.complete();
    await holding;
    await tester.pump();
    expect(session.handle, isNull, reason: '移完了，离开已经超过 1 分钟');
    expect(h.container.read(vaultSessionProvider).lockReason, VaultLockReason.background);

    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    await unlock(tester);
    release = Completer<void>();
    holding = session.keepUnlocked(() => release.future);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    await tester.pump(const Duration(minutes: 3));
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();
    release.complete();
    await holding;
    await tester.pump(const Duration(minutes: 3));
    expect(session.handle, isNotNull);
  });

  group('正文里的附件', () {
    test('富文本看文档里的 attachmentId，Markdown 看 sn-attachment 地址；去重、按出现的顺序', () {
      const doc =
          '{"type":"doc","content":[{"type":"image","attrs":{"attachmentId":"$imageA"}},'
          '{"type":"paragraph","content":[{"type":"file","attrs":{"attachmentId":"$vaultImage"}}]},'
          '{"type":"image","attrs":{"attachmentId":"$imageA"}},{"type":"image","attrs":{"attachmentId":"../etc"}}]}';
      expect(attachmentIdsOf('rich', doc, 'ignored sn-attachment:other'), [imageA, vaultImage]);
      expect(
        attachmentIdsOf(
          'markdown',
          null,
          '![](sn-attachment:$imageA) [f](sn-attachment:$vaultImage#video) sn-attachment:$imageA',
        ),
        [imageA, vaultImage],
      );
      expect(attachmentIdsOf('rich', '{broken', ''), isEmpty);
    });

    test('换成新 id：文档和源码里的都换', () {
      expect(replaceIds('a $imageA b $imageA', {imageA: 'new-id'}), 'a new-id b new-id');
      final note = MovableNote(
        title: 't',
        excerpt: '',
        format: 'markdown',
        schemaVersion: 0,
        pinned: false,
        createdAt: 1,
        updatedAt: 2,
        doc: null,
        markdown: '![](sn-attachment:$imageA) ![](sn-attachment:$vaultImage)',
        attachmentIds: const [imageA, vaultImage],
      );
      final moved = note.withAttachments({imageA: 'n1'});
      expect(moved.markdown, '![](sn-attachment:n1) ![](sn-attachment:$vaultImage)');
      expect(moved.attachmentIds, ['n1'], reason: '没带过去的不声明引用');
    });

    test('要移的文件夹：它自己和下面的（上级在前），里面的笔记，回收站里的也算', () {
      FolderRow folder(String id, String? parent, {int? deletedAt}) => FolderRow(
        id: id,
        parentId: parent,
        name: id,
        sortKey: 'a1',
        createdAt: 1,
        updatedAt: 1,
        deletedAt: deletedAt,
        changeSeq: 0,
        seenGen: 0,
      );
      final plan = planFolderMove(
        ZoneSnapshot(
          folders: [folder('c', 'b'), folder('a', null), folder('b', 'a', deletedAt: 5), folder('z', null)],
          notes: const [
            (id: 'n1', folderId: 'c', trashed: false),
            (id: 'n2', folderId: 'z', trashed: false),
            (id: 'n3', folderId: 'a', trashed: true),
            (id: 'n4', folderId: null, trashed: false),
          ],
        ),
        'a',
      );
      expect([for (final f in plan.folders) (f.folder.id, f.trashed)], [('a', false), ('b', true), ('c', false)]);
      expect([for (final n in plan.notes) n.id], ['n1', 'n3']);
    });
  });
}
