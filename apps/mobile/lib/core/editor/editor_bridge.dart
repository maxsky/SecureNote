// 桥协议的 App 这一端（docs/15-mobile-client.md 第 5.2、5.3 节）。
// 发送：runJavaScript('window.snBridge.receive(<JSON>)')；接收：JavaScript 通道 SnBridge 收到的字符串交给 [EditorBridge.receive]。
// 带 id 的是请求，网页用 type 为 response、id 相同的消息回应；不带 id 的是通知（ready、dirty、selection……）。
// 怎么执行脚本由外面给（[JavaScriptRunner]），测试里不用 WebView 也能测。
import 'dart:async';
import 'dart:convert';

const bridgeVersion = 1;

typedef JavaScriptRunner = Future<void> Function(String script);

/// 网页发来的通知
class BridgeEvent {
  const BridgeEvent(this.type, this.payload);

  final String type;
  final Object? payload;

  Map<String, Object?> get map => payload is Map<String, Object?> ? payload! as Map<String, Object?> : const {};
}

class BridgeException implements Exception {
  const BridgeException(this.type, this.message);

  final String type;
  final String message;

  @override
  String toString() => 'BridgeException($type): $message';
}

class EditorBridge {
  EditorBridge(this._run);

  final JavaScriptRunner _run;
  final _pending = <int, (String, Completer<Object?>)>{};
  final _events = StreamController<BridgeEvent>.broadcast();
  var _ready = Completer<Map<String, Object?>>();
  int _nextId = 1;
  bool _closed = false;

  /// 网页发来的通知，按到达的顺序
  Stream<BridgeEvent> get events => _events.stream;

  /// 页面和编辑器的代码都加载完时完成（ready 的内容）。重新加载页面之前调用 [reset]
  Future<Map<String, Object?>> get ready => _ready.future;
  bool get isReady => _ready.isCompleted;

  /// 页面要重新加载（或者换成空白页）：还在等回应的请求都失败
  void reset() {
    if (_ready.isCompleted) _ready = Completer<Map<String, Object?>>();
    final pending = _pending.values.toList();
    _pending.clear();
    for (final (type, completer) in pending) {
      if (!completer.isCompleted) completer.completeError(BridgeException(type, 'page reloaded'));
    }
  }

  Future<Object?> request(
    String type, [
    Map<String, Object?> payload = const {},
    Duration timeout = const Duration(seconds: 20),
  ]) {
    if (_closed) return Future.error(BridgeException(type, 'bridge closed'));
    final id = _nextId++;
    final completer = Completer<Object?>();
    _pending[id] = (type, completer);
    final message = jsonEncode({'v': bridgeVersion, 'id': id, 'type': type, 'payload': payload});
    _run('window.snBridge.receive($message)').catchError((Object error) {
      _pending.remove(id);
      if (!completer.isCompleted) completer.completeError(BridgeException(type, '$error'));
    });
    return completer.future.timeout(
      timeout,
      onTimeout: () {
        _pending.remove(id);
        throw BridgeException(type, 'timed out after ${timeout.inMilliseconds} ms');
      },
    );
  }

  /// JavaScript 通道收到的一条消息
  void receive(String raw) {
    if (_closed) return;
    final Map<String, Object?> message;
    try {
      message = jsonDecode(raw) as Map<String, Object?>;
    } catch (_) {
      return;
    }
    // 版本不对的消息不处理（握手时版本不符，App 以只读方式打开，见第 5.3 节）
    if (message['v'] != bridgeVersion) return;
    final type = message['type'] as String? ?? '';
    final payload = message['payload'];
    if (type == 'response') {
      final entry = _pending.remove(message['id']);
      if (entry == null) return;
      final body = payload is Map<String, Object?> ? payload : const <String, Object?>{};
      if (body['ok'] == true) {
        entry.$2.complete(body['result']);
      } else {
        entry.$2.completeError(BridgeException(entry.$1, '${body['error']}'));
      }
      return;
    }
    if (type == 'ready' && !_ready.isCompleted) {
      _ready.complete(payload is Map<String, Object?> ? payload : const {});
    }
    _events.add(BridgeEvent(type, payload));
  }

  void dispose() {
    reset();
    _closed = true;
    _events.close();
  }
}
