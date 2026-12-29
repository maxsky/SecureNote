// 可以暂时关掉、再打开的连接（M12 阶段 4，D44）：关着时操作等着、手里的事务做完才关、重新打开时再取一次密钥、
// 查询流不断，打不开时仍然关着，作废时等着的操作失败。
import 'dart:async';
import 'dart:io';

import 'package:sn_store/sn_store.dart';
import 'package:test/test.dart';

void main() {
  late Directory dir;
  late File file;
  late String key;

  /// 取了几次密钥；[failNext] 不为 null 时下一次取密钥抛出它
  var fetched = 0;
  Object? failNext;

  StoreDatabase open() => StoreDatabase.openWith(
    file,
    key: () async {
      fetched++;
      if (failNext case final error?) {
        failNext = null;
        throw error;
      }
      return key;
    },
  );

  setUp(() {
    dir = Directory.systemTemp.createTempSync('sn-suspend-');
    file = File('${dir.path}/store.sn');
    key = newDatabaseKey();
    fetched = 0;
    failNext = null;
  });
  tearDown(() => dir.deleteSync(recursive: true));

  test('关掉之后的操作等着，重新打开后接着做；重新打开时再取一次密钥', () async {
    final db = open();
    final library = LocalLibrary(db);
    await library.createFolder(name: '工作');
    expect(fetched, 1);

    await db.suspend();
    expect(db.suspended, isTrue);
    var done = false;
    final pending = library.createFolder(name: '生活').then((_) => done = true);
    await Future<void>.delayed(const Duration(milliseconds: 200));
    expect(done, isFalse, reason: 'writes wait while suspended');

    await db.resume();
    await pending;
    expect(db.suspended, isFalse);
    expect(fetched, 2);
    expect((await db.select(db.folders).get()).map((f) => f.name), unorderedEquals(['工作', '生活']));
    await db.close();
  });

  test('关的时候等手里的事务做完：事务里的写入都在', () async {
    final db = open();
    await db.readState();
    final inTransaction = Completer<void>();
    final finish = Completer<void>();
    final transaction = db.transaction(() async {
      await db
          .into(db.folders)
          .insert(FoldersCompanion.insert(id: 'a', name: '一', sortKey: 'a0', createdAt: 1, updatedAt: 1));
      inTransaction.complete();
      await finish.future;
      await db
          .into(db.folders)
          .insert(FoldersCompanion.insert(id: 'b', name: '二', sortKey: 'a1', createdAt: 1, updatedAt: 1));
    });
    await inTransaction.future;
    var suspended = false;
    final suspending = db.suspend().then((_) => suspended = true);
    await Future<void>.delayed(const Duration(milliseconds: 200));
    expect(suspended, isFalse, reason: 'waits for the open transaction');
    finish.complete();
    await transaction;
    await suspending;

    await db.resume();
    expect((await db.select(db.folders).get()).map((f) => f.id), unorderedEquals(['a', 'b']));
    await db.close();
  });

  test('查询流不断：关掉、打开之后照样收到新的结果', () async {
    final db = open();
    final library = LocalLibrary(db);
    final seen = <int>[];
    final subscription = db.select(db.folders).watch().listen((rows) => seen.add(rows.length));
    await library.createFolder(name: '一');
    await Future<void>.delayed(const Duration(milliseconds: 100));
    await db.suspend();
    await db.resume();
    await library.createFolder(name: '二');
    await Future<void>.delayed(const Duration(milliseconds: 100));
    expect(seen.last, 2);
    await subscription.cancel();
    await db.close();
  });

  test('打不开（取密钥失败）时仍然关着，操作接着等；之后再打开就好了', () async {
    final db = open();
    await db.readState();
    await db.suspend();
    var done = false;
    final pending = db.readState().then((_) => done = true);

    failNext = StateError('locked');
    await expectLater(db.resume(), throwsStateError);
    expect(db.suspended, isTrue);
    await Future<void>.delayed(const Duration(milliseconds: 100));
    expect(done, isFalse);

    await db.resume();
    await pending;
    expect(done, isTrue);
    await db.close();
  });

  test('作废：等着的操作以给的错误失败', () async {
    final db = open();
    await db.readState();
    await db.suspend();
    final pending = db.readState();
    db.failSuspended(StateError('key lost'));
    await expectLater(pending, throwsA(isA<StateError>().having((e) => e.message, 'message', 'key lost')));
    await db.close();
  });

  test('作废、关库时没有操作在等：不算没处理的错误', () async {
    final db = open();
    await db.readState();
    await db.suspend();
    db.failSuspended(StateError('key lost'));
    await db.close();
    final other = open();
    await other.readState();
    await other.suspend();
    await other.close();
    // 没处理的异步错误会让这条测试失败
    await Future<void>.delayed(const Duration(milliseconds: 50));
  });

  test('关着时关库：等着的操作失败，不会卡住', () async {
    final db = open();
    await db.readState();
    await db.suspend();
    final pending = expectLater(db.readState(), throwsStateError);
    await db.close();
    await pending;
  });

  test('第一次打开就取不到密钥：那个操作失败，下一个操作再取', () async {
    final db = open();
    failNext = StateError('locked');
    await expectLater(db.readState(), throwsStateError);
    expect((await db.readState()).id, 1);
    expect(fetched, 2);
    await db.close();
  });
}
