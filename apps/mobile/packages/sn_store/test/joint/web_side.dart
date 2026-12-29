// 双端联合测试里的 Web 一侧：启动 apps/mobile/tool/joint/web-side.ts（在 Node 里跑 Web 自己的代码，用 Web 的会话），
// 一行一条命令（协议见那个文件的开头）。
import 'dart:async';
import 'dart:convert';
import 'dart:io';

/// 普通区、私密笔记本
enum Zone { normal, vault }

/// Web 一侧报的错：接口的错误码，程序自己出错时是 internal
class WebError implements Exception {
  WebError(this.code, this.message);

  final String code;
  final String message;

  @override
  String toString() => 'WebError($code: $message)';
}

class WebSide {
  WebSide._(this._process) {
    _process.stdout.transform(utf8.decoder).transform(const LineSplitter()).listen(_onLine);
    _process.stderr.transform(utf8.decoder).listen(_log.write);
    unawaited(
      _process.exitCode.then((code) {
        final error = StateError('web side exited with $code\n$_log');
        if (!_ready.isCompleted) _ready.completeError(error);
        for (final pending in _pending.values) {
          pending.completeError(error);
        }
        _pending.clear();
      }),
    );
  }

  /// 起 Web 一侧并等它准备好。工作目录是仓库的根目录（Node 在那里找依赖）
  static Future<WebSide> start(String baseUrl) async {
    final process = await Process.start('node', [
      '--import',
      'tsx',
      'apps/mobile/tool/joint/web-side.ts',
      '--base',
      baseUrl,
    ], workingDirectory: repoRoot().path);
    final side = WebSide._(process);
    await side._ready.future.timeout(const Duration(minutes: 1));
    return side;
  }

  final Process _process;
  final _pending = <int, Completer<Object?>>{};
  final _ready = Completer<void>();
  final _log = StringBuffer();
  var _next = 0;

  void _onLine(String line) {
    if (line.trim().isEmpty) return;
    final message = jsonDecode(line) as Map<String, Object?>;
    if (message['ready'] == true) {
      if (!_ready.isCompleted) _ready.complete();
      return;
    }
    final pending = _pending.remove(message['id']);
    if (pending == null) return;
    if (message['ok'] == true) {
      pending.complete(message['result']);
    } else {
      final error = message['error']! as Map<String, Object?>;
      pending.completeError(WebError(error['code']! as String, error['message']! as String));
    }
  }

  /// 发一条命令，等它的结果。失败时抛 [WebError]
  Future<Object?> call(String command, [Map<String, Object?> args = const {}]) {
    final id = ++_next;
    final completer = _pending[id] = Completer<Object?>();
    _process.stdin.writeln(jsonEncode({'id': id, 'cmd': command, 'args': args}));
    return completer.future.timeout(
      const Duration(minutes: 2),
      onTimeout: () => throw TimeoutException('web side: $command\n$_log'),
    );
  }

  Future<void> stop() async {
    await _process.stdin.close();
    await _process.exitCode.timeout(
      const Duration(seconds: 10),
      onTimeout: () {
        _process.kill();
        return -1;
      },
    );
  }

  // ------------------------------------------------------------ 常用的几条命令

  /// 用 Web 的会话登录，返回实例的 id。登录每分钟最多 5 次（RL_AUTH）：碰上限流就等一分钟再试
  Future<String> signIn() async {
    for (var attempt = 0; ; attempt++) {
      try {
        return ((await call('login'))! as Map)['instanceId']! as String;
      } on WebError catch (error) {
        if (error.code != 'rate_limited' || attempt >= 3) rethrow;
        await Future<void>.delayed(const Duration(seconds: 61));
      }
    }
  }

  Future<void> vaultCreate(String password) => call('vaultCreate', {'password': password});
  Future<void> vaultUnlock(String password) => call('vaultUnlock', {'password': password});

  Future<void> pull(Zone zone) => call('pull', {'space': zone.name});

  Future<String> createFolder(Zone zone, String name, {String? parentId}) async =>
      ((await call('createFolder', {'space': zone.name, 'name': name, 'parentId': parentId}))! as Map)['id']! as String;

  Future<void> renameFolder(Zone zone, String id, String name) =>
      call('renameFolder', {'space': zone.name, 'id': id, 'name': name});

  /// 结果里 adjusted 为真表示服务端把它改放到了根下；refused 是 Web 在本地就拒绝了（成环、太深）
  Future<Map<String, Object?>> moveFolder(Zone zone, String id, String? parentId) async =>
      ((await call('moveFolder', {'space': zone.name, 'id': id, 'parentId': parentId}))! as Map)
          .cast<String, Object?>();

  Future<void> trashFolder(Zone zone, String id) => call('trashFolder', {'space': zone.name, 'id': id});

  Future<String> createNote(Zone zone, {String? folderId, String title = '', String markdown = ''}) async =>
      ((await call('createNote', {'space': zone.name, 'folderId': folderId, 'title': title, 'markdown': markdown}))!
              as Map)['id']!
          as String;

  /// 打开一篇：之后的修改以这时的正文版本为基准
  Future<void> open(Zone zone, String id) => call('open', {'space': zone.name, 'id': id});

  /// 改正文并保存。冲突时按 [choice]（overwrite、copy、discard）处理，和编辑页一样；
  /// 结果的 outcome 是 saved、conflict、gone 或 rejected，另存了副本时带着 copyId
  Future<Map<String, Object?>> editContent(
    Zone zone,
    String id,
    String markdown, {
    String choice = 'overwrite',
  }) async =>
      ((await call('editContent', {'space': zone.name, 'id': id, 'markdown': markdown, 'choice': choice}))! as Map)
          .cast<String, Object?>();

  Future<void> setTitle(Zone zone, String id, String title) =>
      call('setTitle', {'space': zone.name, 'id': id, 'title': title});

  Future<Map<String, Object?>> moveNote(Zone zone, String id, String? folderId) async =>
      ((await call('moveNote', {'space': zone.name, 'id': id, 'folderId': folderId}))! as Map).cast<String, Object?>();

  Future<void> pinNote(Zone zone, String id, bool pinned) =>
      call('pinNote', {'space': zone.name, 'id': id, 'pinned': pinned});

  Future<void> trashNote(Zone zone, String id) => call('trashNote', {'space': zone.name, 'id': id});

  Future<void> restore(Zone zone, String type, String id) =>
      call('restore', {'space': zone.name, 'type': type, 'id': id});

  Future<void> purge(Zone zone, String type, String id) => call('purge', {'space': zone.name, 'type': type, 'id': id});

  /// Web 一侧看到的全部内容（私密笔记本的已经解密），形状和 [AppSide.view] 一样
  Future<Map<String, Object?>> view(Zone zone) async =>
      ((await call('snapshot', {'space': zone.name}))! as Map).cast<String, Object?>();
}

/// 仓库的根目录：从测试的工作目录（packages/sn_store）往上找
Directory repoRoot() {
  var dir = Directory.current.absolute;
  while (!File('${dir.path}/apps/mobile/tool/joint/web-side.ts').existsSync()) {
    final parent = dir.parent;
    if (parent.path == dir.path) throw StateError('repository root not found from ${Directory.current.path}');
    dir = parent;
  }
  return dir;
}
