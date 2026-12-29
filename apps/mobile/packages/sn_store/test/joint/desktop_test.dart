// 桌面版的核心（apps/desktop/core，Rust）和 App 的同步引擎的联合测试：Web 一侧按固定的种子随机改普通区，
// 每改一阵，两边各自增量同步一次，本地库逐字段比较，列表的顺序、搜索的结果也比较；最后各用一个新库从头同步，再比一次。
//
// 先编译比对用的程序，地址放在 SN_DESKTOP_DUMP 里（没有时跳过）。scripts/ci-local.sh 的 joint 会做好这些。
//   cargo build --release -p securenote-core --features testing --example sync_dump   （在 apps/desktop 里）
//   SN_BASE_URL=http://localhost:8791 SN_DESKTOP_DUMP=<程序的路径> dart test test/joint/desktop_test.dart
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:sn_api/sn_api.dart';
import 'package:sn_store/sn_store.dart';
import 'package:sn_store/testing.dart';
import 'package:test/test.dart';

import '../support/real_instance.dart';
import 'app_side.dart';
import 'web_side.dart';

const _searches = ['牛奶', '牛奶和鸡蛋', 'plan', 'PL', '第 1', '标题 2', '"引号"', '100%', '没有的词', 'ß', 'É'];
const _bodies = ['牛奶和鸡蛋', 'Quarterly PLAN', '说"引号"的人', '完成 100%', '# 标题\n\n- [ ] 待办', 'Straße É', ''];

void main() {
  final program = Platform.environment['SN_DESKTOP_DUMP'];
  if (baseUrl == null || program == null) {
    test('桌面版和 App 的联合测试', () {}, skip: '需要 SN_BASE_URL 和 SN_DESKTOP_DUMP（见文件开头）');
    return;
  }

  late Directory dir;
  late WebSide web;
  late String instanceId;

  setUpAll(() async {
    driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
    dir = Directory.systemTemp.createTempSync('sn-joint-desktop-');
    web = await WebSide.start(baseUrl!);
    instanceId = await web.signIn();
  });

  tearDownAll(() async {
    await web.stop();
    dir.deleteSync(recursive: true);
  });

  /// 桌面版同步一次，返回它本地库的全部内容。[login] 时自己用主密码登录，不用现成的令牌
  Future<Map<String, Object?>> desktop(String db, AppSide app, {bool login = false}) async {
    final result = await Process.run(
      program,
      const [],
      environment: {
        'SN_BASE_URL': baseUrl!,
        if (login) 'SN_PASSWORD': password else 'SN_TOKEN': app.api.token!,
        'SN_DB': '${dir.path}/$db.desktop.db',
        'SN_SEARCH': _searches.join('\n'),
      },
      stdoutEncoding: utf8,
    );
    expect(result.exitCode, 0, reason: '${result.stderr}');
    return jsonDecode(result.stdout as String) as Map<String, Object?>;
  }

  Future<void> compare(AppSide app, Map<String, Object?> desktop, String reason) async {
    final store = desktop['store']! as Map<String, Object?>;
    Map<String, Object?> byId(String name) => {
      for (final item in store[name]! as List) (item as Map)['id'] as String: item,
    };
    final local = await localSnapshot(app.db);
    expect(byId('folders'), local.folders, reason: '$reason: folders');
    expect(byId('notes'), local.notes, reason: '$reason: notes');
    expect(byId('contents'), {
      for (final row in await app.db.select(app.db.noteContents).get())
        row.noteId: {
          'id': row.noteId,
          'format': row.format,
          'schema_version': row.schemaVersion,
          'content_version': row.baseVersion,
          'doc': row.doc,
          'markdown': row.markdown,
        },
    }, reason: '$reason: contents');
    expect(byId('attachments'), {
      for (final row in await app.db.select(app.db.attachments).get())
        row.id: {
          'id': row.id,
          'kind': row.kind,
          'status': row.status,
          'size': row.size,
          'name': row.name,
          'mime': row.mime,
          'width': row.width,
          'height': row.height,
          'duration_ms': row.durationMs,
          'sha256': row.sha256,
          'has_thumb': row.hasThumb,
          'created_at': row.createdAt,
          'change_seq': row.changeSeq,
        },
    }, reason: '$reason: attachments');
    final lists = <String, List<String>>{};
    for (final scope in [
      const RecentNotes(),
      const FolderNotes(null),
      for (final folder in local.folders.keys) FolderNotes(folder),
    ]) {
      for (final order in NoteOrder.values.where((order) => !order.byTitle)) {
        final notes = await app.db.notesIn(scope: scope, order: order, limit: 1000000);
        final name = switch (scope) {
          RecentNotes() => 'recent',
          FolderNotes(:final id) => id ?? 'root',
        };
        lists['$name/${order.wire}'] = [for (final note in notes) note.id];
      }
    }
    expect(desktop['lists'], lists, reason: '$reason: lists');
    expect(desktop['searches'], {
      for (final keyword in _searches)
        keyword: [for (final note in (await app.db.searchNotes(keyword, limit: 100)).take(100)) note.id],
    }, reason: '$reason: searches');
  }

  for (final seed in [1, 2, 3]) {
    test('种子 $seed', () async {
      final random = Random(seed);
      final app = await AppSide.open('desktop-$seed', dir, instanceId, session: 'desktop');
      addTearDown(app.close);
      final folders = <String>[];
      final notes = <String>[];
      T pick<T>(List<T> items) => items[random.nextInt(items.length)];
      String? anyFolder() => folders.isEmpty || random.nextInt(3) == 0 ? null : pick(folders);
      var step = 0;
      final done = <String, int>{};

      Future<void> change() async {
        step++;
        final body = '${pick(_bodies)} 第 $step 步';
        final action = random.nextInt(12);
        try {
          switch (action) {
            case 0 || 1 || 2:
              notes.add(await web.createNote(Zone.normal, folderId: anyFolder(), title: '标题 $step', markdown: body));
            case 3:
              folders.add(await web.createFolder(Zone.normal, '文件夹 $step', parentId: anyFolder()));
            case 4 when notes.isNotEmpty:
              await web.editContent(Zone.normal, pick(notes), body);
            case 5 when notes.isNotEmpty:
              await web.setTitle(Zone.normal, pick(notes), '改名 ${pick(_bodies)}');
            case 6 when notes.isNotEmpty:
              await web.moveNote(Zone.normal, pick(notes), anyFolder());
            case 7 when notes.isNotEmpty:
              await web.pinNote(Zone.normal, pick(notes), random.nextBool());
            case 8 when notes.isNotEmpty:
              await web.trashNote(Zone.normal, pick(notes));
            case 9 when folders.isNotEmpty:
              await web.trashFolder(Zone.normal, pick(folders));
            case 10 when folders.isNotEmpty:
              await web.moveFolder(Zone.normal, pick(folders), anyFolder());
            case 11:
              final folder = folders.isNotEmpty && random.nextInt(3) == 0;
              final id = folder ? pick(folders) : (notes.isEmpty ? null : pick(notes));
              if (id == null) return;
              final type = folder ? 'folder' : 'note';
              await (random.nextBool() ? web.restore(Zone.normal, type, id) : web.purge(Zone.normal, type, id));
            default:
              return;
          }
          done['$action'] = (done['$action'] ?? 0) + 1;
        } on WebError {
          // 已经彻底删除了的、会成环的：服务端拒绝，这一步算没做
        }
      }

      for (var round = 1; round <= 6; round++) {
        for (var i = 0; i < 25; i++) {
          await change();
        }
        if (round.isOdd) await _upload(app.api, '附件 $seed-$round.txt');
        await _createRich(app.api, '富文本 $seed-$round');
        await app.sync();
        await compare(app, await desktop('seed-$seed', app), 'round $round');
      }
      // 各种改动都真的做到了，不是全被拒绝
      expect(done.keys, hasLength(greaterThanOrEqualTo(10)), reason: '$done');

      final fresh = await AppSide.open('desktop-fresh-$seed', dir, instanceId, session: 'desktop');
      addTearDown(fresh.close);
      await fresh.sync();
      await compare(fresh, await desktop('fresh-$seed', fresh, login: true), 'from scratch');
    }, timeout: const Timeout(Duration(minutes: 5)));
  }
}

/// 传一个小附件（实例没开附件时跳过）
Future<void> _upload(ApiClient api, String name) async {
  final meta = await api.call((api) => api.instance.getMeta());
  if (!meta.capabilities.contains(Capability.attachments)) return;
  final bytes = utf8.encode(name);
  final id = uuidv7(DateTime.now().millisecondsSinceEpoch);
  await api.call(
    (api) => api.attachments.initAttachmentUpload(
      body: AttachmentInit(id: id, kind: AttachmentKind.file, size: bytes.length, name: name, mime: 'text/plain'),
    ),
  );
  await api.putStream('/api/v1/attachments/$id/body', Stream.value(bytes), length: bytes.length);
  await api.completeUpload(id);
}

/// 建一篇富文本笔记（Web 一侧的命令只建 Markdown 的）
Future<void> _createRich(ApiClient api, String text) async {
  final now = DateTime.now().millisecondsSinceEpoch;
  final doc = {
    'type': 'doc',
    'content': [
      {
        'type': 'paragraph',
        'content': [
          {'type': 'text', 'text': text},
        ],
      },
    ],
  };
  final result = await api.pushMutations(SyncScope.normal, [
    {
      'mutation_id': uuidv7(now),
      'type': 'note.create',
      'id': uuidv7(now),
      'folder_id': null,
      'title': text,
      'format': 'rich',
      'doc': jsonEncode(doc),
      'markdown': text,
      'excerpt': text,
      'schema_version': 3,
    },
  ]);
  expect(result.results.single.status, MutationStatus.ok);
}
