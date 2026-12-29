// 可以暂时关掉、再打开的连接（M12 阶段 4，D44：手机锁着时本地库关着）。
//
// 关掉（[SuspendableExecutor.suspend]）：之后来的操作先等着；手里正在做的做完，关掉底下的连接，库的密钥随之从内存里去掉。
// 打开（[SuspendableExecutor.resume]）：重新取密钥、打开连接，等着的操作接着做。库对象和它的查询流一直是同一个：
// 界面上的监听、拿着库对象的代码都不用重来，息屏前开着的页面解锁后原样还在。
//
// 不用「关库、让依赖库的 provider 重建」：drift 关库要等所有查询流的监听收到结束，Riverpod 会暂停看不见的页面上的监听，
// 等下去就卡住了，连接（连同密钥）关不掉；拿着旧库对象的代码也都要换。
import 'dart:async';

import 'package:drift/backends.dart';
import 'package:drift/drift.dart';

/// 打开底下的连接。每次都重新取密钥：关着的时候内存里不留
typedef ExecutorOpener = Future<QueryExecutor> Function();

/// 库已经关掉了（登出、清掉过期的本地库、切换实例时），还有查询进来。用的地方据此作罢，不当成出错
class StoreClosedError extends StateError {
  StoreClosedError() : super('the database is closed');
}

class SuspendableExecutor extends QueryExecutor {
  SuspendableExecutor(this._open, {this.drainTimeout = const Duration(seconds: 15)});

  final ExecutorOpener _open;

  /// 关的时候最多等手里的操作这么久，超过了照样关（那个操作失败），不让库因为一个卡住的操作一直开着
  final Duration drainTimeout;

  QueryExecutor? _inner;
  Future<QueryExecutor>? _opening;
  QueryExecutorUser? _user;

  /// 不为 null：关着，操作等它
  Completer<void>? _gate;
  int _active = 0;
  Completer<void>? _idle;
  bool _closed = false;

  /// 关着（等手机解锁）
  bool get suspended => _gate != null;

  @override
  SqlDialect get dialect => SqlDialect.sqlite;

  Future<QueryExecutor> _connect() async {
    final inner = await _open();
    try {
      if (_user case final user?) await inner.ensureOpen(user);
    } catch (_) {
      await inner.close();
      rethrow;
    }
    _inner = inner;
    return inner;
  }

  /// 等到开着，占用连接（用完 [_release]）
  Future<QueryExecutor> _acquire() async {
    while (true) {
      if (_closed) throw StoreClosedError();
      if (_gate case final gate?) {
        await gate.future;
        continue;
      }
      // 开着时直接用，不去等早就完成的 _opening：那个 future 记着建它时的 zone，回调要排回那里，
      // 部件测试里在假时钟的 zone 建、在 runAsync 里等，就再也回不来
      if (_inner case final ready?) {
        _active++;
        return ready;
      }
      final opening = _opening ??= _connect();
      final QueryExecutor inner;
      try {
        inner = await opening;
      } catch (_) {
        if (identical(_opening, opening)) _opening = null;
        rethrow;
      }
      // 等着打开的时候被关了：再等
      if (_gate != null || _closed) continue;
      _active++;
      return inner;
    }
  }

  void _release() {
    _active--;
    if (_active == 0) {
      _idle?.complete();
      _idle = null;
    }
  }

  Future<T> _run<T>(Future<T> Function(QueryExecutor inner) action) async {
    final inner = await _acquire();
    try {
      return await action(inner);
    } finally {
      _release();
    }
  }

  /// 关掉底下的连接。已经关着时什么都不做
  Future<void> suspend() async {
    if (_gate != null || _closed) return;
    _gate = Completer<void>();
    await _shutInner();
  }

  /// 重新打开（取密钥、打开连接），等着的操作接着做。打不开（手机又锁上了、密钥没了）时抛出，仍然关着
  Future<void> resume() async {
    final gate = _gate;
    if (gate == null || _closed) return;
    final opening = _opening ??= _connect();
    try {
      await opening;
    } catch (_) {
      if (identical(_opening, opening)) _opening = null;
      rethrow;
    }
    if (!identical(_gate, gate)) return;
    _gate = null;
    gate.complete();
  }

  /// 再也打不开了（密钥永久失效，库要删掉重建）：等着的操作都以 [error] 失败，这个连接作废
  void fail(Object error) {
    final gate = _gate;
    _closed = true;
    _gate = null;
    _failGate(gate, error);
  }

  /// 让等着的操作以 [error] 失败。没有操作在等时不算没处理的错误
  static void _failGate(Completer<void>? gate, Object error) {
    if (gate == null || gate.isCompleted) return;
    gate.future.ignore();
    gate.completeError(error);
  }

  Future<void> _shutInner() async {
    final opening = _opening;
    if (opening != null) {
      try {
        await opening;
      } catch (_) {}
    }
    if (_active > 0) {
      final idle = _idle ??= Completer<void>();
      await idle.future.timeout(drainTimeout, onTimeout: () {});
    }
    final inner = _inner;
    _inner = null;
    _opening = null;
    if (inner != null) await inner.close();
  }

  @override
  Future<bool> ensureOpen(QueryExecutorUser user) {
    _user = user;
    return _run((inner) => inner.ensureOpen(user));
  }

  @override
  Future<List<Map<String, Object?>>> runSelect(String statement, List<Object?> args) =>
      _run((inner) => inner.runSelect(statement, args));

  @override
  Future<int> runInsert(String statement, List<Object?> args) => _run((inner) => inner.runInsert(statement, args));

  @override
  Future<int> runUpdate(String statement, List<Object?> args) => _run((inner) => inner.runUpdate(statement, args));

  @override
  Future<int> runDelete(String statement, List<Object?> args) => _run((inner) => inner.runDelete(statement, args));

  @override
  Future<void> runCustom(String statement, [List<Object?>? args]) => _run((inner) => inner.runCustom(statement, args));

  @override
  Future<void> runBatched(BatchedStatements statements) => _run((inner) => inner.runBatched(statements));

  /// 事务从开始到提交（或回滚）一直占着连接：关的时候等它做完
  @override
  TransactionExecutor beginTransaction() => _HeldTransaction(this);

  @override
  QueryExecutor beginExclusive() => throw UnsupportedError('exclusively() is not used with the local store');

  @override
  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    final gate = _gate;
    _gate = null;
    _failGate(gate, StoreClosedError());
    await _shutInner();
  }
}

class _HeldTransaction extends TransactionExecutor {
  _HeldTransaction(this._outer);

  final SuspendableExecutor _outer;
  TransactionExecutor? _transaction;
  bool _held = false;

  TransactionExecutor get _tx => _transaction ?? (throw StateError('the transaction has not started'));

  void _done() {
    if (!_held) return;
    _held = false;
    _outer._release();
  }

  @override
  SqlDialect get dialect => SqlDialect.sqlite;

  @override
  bool get supportsNestedTransactions => _transaction?.supportsNestedTransactions ?? true;

  @override
  Future<bool> ensureOpen(QueryExecutorUser user) async {
    if (_transaction == null) {
      final inner = await _outer._acquire();
      _held = true;
      _transaction = inner.beginTransaction();
    }
    try {
      return await _tx.ensureOpen(user);
    } catch (_) {
      // 事务没开起来，drift 不会再调 send、rollback
      _done();
      rethrow;
    }
  }

  @override
  Future<List<Map<String, Object?>>> runSelect(String statement, List<Object?> args) => _tx.runSelect(statement, args);

  @override
  Future<int> runInsert(String statement, List<Object?> args) => _tx.runInsert(statement, args);

  @override
  Future<int> runUpdate(String statement, List<Object?> args) => _tx.runUpdate(statement, args);

  @override
  Future<int> runDelete(String statement, List<Object?> args) => _tx.runDelete(statement, args);

  @override
  Future<void> runCustom(String statement, [List<Object?>? args]) => _tx.runCustom(statement, args);

  @override
  Future<void> runBatched(BatchedStatements statements) => _tx.runBatched(statements);

  @override
  TransactionExecutor beginTransaction() => _tx.beginTransaction();

  @override
  QueryExecutor beginExclusive() => throw UnsupportedError('exclusively() is not used with the local store');

  @override
  Future<void> send() async {
    try {
      await _tx.send();
    } finally {
      _done();
    }
  }

  @override
  Future<void> rollback() async {
    try {
      await _tx.rollback();
    } finally {
      _done();
    }
  }
}
