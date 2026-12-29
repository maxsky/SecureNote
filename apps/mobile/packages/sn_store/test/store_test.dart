// 本地库本身：排序键（和 Web 核对同一份向量）、id 的格式、全文索引、整库加密。
import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' hide isNull, isNotNull;
import 'package:sn_store/sn_store.dart';
import 'package:test/test.dart';

import 'support/device.dart';
import 'support/fake_server.dart';

/// 仓库根目录的 packages/shared/vectors（dart test 在包的目录里跑）
final vectors = Directory('../../../../packages/shared/vectors');

void main() {
  group('排序键（packages/shared/vectors/sort-key.json）', () {
    final data = jsonDecode(File('${vectors.path}/sort-key.json').readAsStringSync()) as Map<String, Object?>;

    test('between：介于前后两个之间，和 Web 的结果逐字相同', () {
      final cases = (data['between'] as List).cast<Map<String, Object?>>();
      expect(cases, hasLength(greaterThan(300)));
      for (final c in cases) {
        final a = c['a'] as String?;
        final b = c['b'] as String?;
        final key = keyBetween(a, b);
        expect(key, c['key'], reason: 'keyBetween($a, $b)');
        expect(key.endsWith('0'), isFalse);
        // 生成的键不以 0 结尾，算法也只对这样的输入保证结果居中。向量里有以 0 结尾的输入
        // （a1、a10 → a100V，并不在两者之间），那只用来核对两端的结果相同
        if ((a?.endsWith('0') ?? false) || (b?.endsWith('0') ?? false)) continue;
        if (a != null) expect(key.compareTo(a), greaterThan(0), reason: 'keyBetween($a, $b)');
        if (b != null) expect(key.compareTo(b), lessThan(0), reason: 'keyBetween($a, $b)');
      }
    });

    test('invalid：前一个不小于后一个时报错', () {
      for (final c in (data['invalid'] as List).cast<Map<String, Object?>>()) {
        expect(() => keyBetween(c['a'] as String?, c['b'] as String?), throwsArgumentError);
      }
    });

    test('order：按排序键排，键相同时按 id', () {
      for (final c in (data['order'] as List).cast<Map<String, Object?>>()) {
        final items = [
          for (final item in (c['items'] as List).cast<Map<String, Object?>>())
            (sortKey: item['sort_key'] as String, id: item['id'] as String),
        ]..sort(compareBySortKey);
        expect(items.map((item) => item.id).toList(), c['sorted_ids']);
      }
    });
  });

  test('id 的格式符合服务端的要求：小写 UUID，v7 带时间戳；变更 id 只有字母数字和横线', () {
    final uuid = RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
    final id = uuidv7(1790000000000);
    expect(id, matches(uuid));
    expect(id[14], '7');
    expect(int.parse(id.replaceAll('-', '').substring(0, 12), radix: 16), 1790000000000);
    expect(newMutationId(), matches(RegExp(r'^[A-Za-z0-9_-]{8,64}$')));
    expect(newDatabaseKey(), matches(RegExp(r'^[0-9a-f]{64}$')));
    expect(newDatabaseKey(), isNot(newDatabaseKey()));
  });

  group('全文索引（trigram，contentless-delete）', () {
    late Device device;
    setUp(() => device = Device(FakeServer()));
    tearDown(() => device.close());

    test('标题和正文三个字以上都能搜到；改了、删了索引跟着变', () async {
      final a = await device.createNote(title: '周会记录', markdown: '本周完成同步协议的评审');
      final b = await device.createNote(title: 'Shopping list', markdown: 'milk, eggs, coffee beans');
      expect(await device.search('同步协议'), [a]);
      expect(await device.search('周会记'), [a]);
      expect(await device.search('COFFEE'), [b]);

      await device.save(a, '下周开始 Android 端的本地数据库');
      expect(await device.search('同步协议'), isEmpty);
      expect(await device.search('本地数据库'), [a]);

      await device.library.updateNote(b, title: '购物清单');
      expect(await device.search('Shopping'), isEmpty);
      expect(await device.search('购物清'), [b]);
      // 改标题不会把正文从索引里丢掉
      expect(await device.search('coffee'), [b]);

      await device.library.purgeNote(a);
      expect(await device.search('本地数据库'), isEmpty);
    });

    test('VACUUM 之后仍然对得上（按显式的整数主键关联）', () async {
      final ids = [for (var i = 0; i < 5; i++) await device.createNote(title: '笔记 $i', markdown: '正文内容第 $i 篇')];
      await device.library.purgeNote(ids[1]);
      await device.library.purgeNote(ids[3]);
      await device.db.customStatement('VACUUM');
      expect(await device.search('第 4 篇'), [ids[4]]);
      expect(await device.search('第 2 篇'), [ids[2]]);
    });
  });

  group('整库加密（SQLite3MultipleCiphers）', () {
    late Directory dir;
    setUp(() => dir = Directory.systemTemp.createTempSync('sn-store-'));
    tearDown(() => dir.deleteSync(recursive: true));

    test('文件里看不出是 SQLite；密钥不对打不开，对的能打开', () async {
      final file = File('${dir.path}/store.db');
      final key = newDatabaseKey();
      var db = StoreDatabase.open(file, key: key);
      final library = LocalLibrary(db);
      await library.createNote(
        title: '机密',
        body: const NoteBody(format: 'markdown', markdown: '正文', schemaVersion: 0),
      );
      await db.customStatement('PRAGMA wal_checkpoint(TRUNCATE)');
      await db.close();

      final header = file.openSync().readSync(16);
      expect(ascii.decode(header.sublist(0, 15), allowInvalid: true), isNot('SQLite format 3'));
      expect(utf8.decode(file.readAsBytesSync(), allowMalformed: true), isNot(contains('机密')));

      db = StoreDatabase.open(file, key: newDatabaseKey());
      await expectLater(db.select(db.notes).get(), throwsA(anything));
      await db.close();

      db = StoreDatabase.open(file, key: key);
      expect((await db.select(db.notes).get()).single.title, '机密');
      await db.close();
    });

    test('密钥必须是 64 个十六进制字符', () {
      expect(() => StoreDatabase.open(File('${dir.path}/x.db'), key: "abc'; --"), throwsArgumentError);
    });
  });

  test('两个连接（前台、后台）同时开着同一个文件：一个写的另一个读得到', () async {
    driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
    final dir = Directory.systemTemp.createTempSync('sn-store-');
    addTearDown(() => dir.deleteSync(recursive: true));
    final file = File('${dir.path}/store.db');
    final key = newDatabaseKey();
    final a = StoreDatabase.open(file, key: key);
    await a.readState();
    final b = StoreDatabase.open(file, key: key);
    await LocalLibrary(a).createFolder(name: '工作');
    expect((await b.select(b.folders).get()).single.name, '工作');
    await a.close();
    await b.close();
  });

  test('本地写入：新建排在同级最后；改动排进队列', () async {
    final device = Device(FakeServer());
    addTearDown(device.close);
    final first = await device.library.createFolder(name: 'A');
    final second = await device.library.createFolder(name: 'B');
    final child = await device.library.createFolder(name: 'C', parentId: first);
    expect((await device.folder(first))!.sortKey, 'a1');
    expect((await device.folder(second))!.sortKey, 'a2');
    expect((await device.folder(child))!.sortKey, 'a1');
    expect((await device.pending()).map((p) => p.type), everyElement('folder.put'));
    expect(await device.db.select(device.db.folders).get(), hasLength(3));
    // 新建还没推上去时改名不另排
    await device.library.renameFolder(first, 'A2');
    expect(await device.pending(), hasLength(3));
  });
}
