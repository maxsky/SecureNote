// 桥协议的 App 这一端（docs/15-mobile-client.md 第 5.2 节）：请求和回应按编号对上、出错、超时、页面重新加载、
// 通知、版本不对的消息。网页那一端在编辑器包的浏览器测试里测。
import 'dart:convert';

import 'package:fake_async/fake_async.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/editor/editor_bridge.dart';

void main() {
  late List<String> sent;
  late EditorBridge bridge;

  Map<String, Object?> lastMessage() {
    final script = sent.last;
    expect(script, startsWith('window.snBridge.receive('));
    return jsonDecode(script.substring('window.snBridge.receive('.length, script.length - 1)) as Map<String, Object?>;
  }

  void respond(int id, Map<String, Object?> body) =>
      bridge.receive(jsonEncode({'v': 1, 'id': id, 'type': 'response', 'payload': body}));

  setUp(() {
    sent = [];
    bridge = EditorBridge((script) async => sent.add(script));
  });

  test('请求带编号和版本，回应按编号对上', () async {
    final first = bridge.request('getDocument');
    final second = bridge.request('exec', {'command': 'bold'});
    final message = lastMessage();
    expect(message, {
      'v': 1,
      'id': 2,
      'type': 'exec',
      'payload': {'command': 'bold'},
    });
    respond(2, {'ok': true, 'result': true});
    respond(1, {
      'ok': true,
      'result': {'format': 'markdown'},
    });
    expect(await second, true);
    expect(await first, {'format': 'markdown'});
  });

  test('网页报错时请求失败；脚本执行不了时也失败', () async {
    final failing = bridge.request('setView');
    respond(1, {'ok': false, 'error': 'no editor'});
    await expectLater(failing, throwsA(isA<BridgeException>().having((e) => e.message, 'message', 'no editor')));

    final broken = EditorBridge((_) async => throw StateError('webview gone'));
    await expectLater(broken.request('focus'), throwsA(isA<BridgeException>()));
  });

  test('超时；页面重新加载时还在等的请求都失败', () {
    fakeAsync((async) {
      Object? timeout;
      bridge.request('getDocument', const {}, const Duration(seconds: 2)).catchError((Object e) => timeout = e);
      async.elapse(const Duration(seconds: 3));
      expect(timeout, isA<BridgeException>());

      Object? reloaded;
      bridge.request('getDocument').catchError((Object e) => reloaded = e);
      bridge.reset();
      async.flushMicrotasks();
      expect((reloaded! as BridgeException).message, 'page reloaded');
    });
  });

  test('通知按到达的顺序；ready 完成就绪；版本不对、不是 JSON 的消息不理', () async {
    final events = <String>[];
    bridge.events.listen((event) => events.add(event.type));
    bridge.receive('not json');
    bridge.receive(jsonEncode({'v': 2, 'type': 'dirty'}));
    bridge.receive(
      jsonEncode({
        'v': 1,
        'type': 'ready',
        'payload': {'bridge': 1, 'schemaVersion': 3},
      }),
    );
    bridge.receive(jsonEncode({'v': 1, 'type': 'dirty'}));
    expect(await bridge.ready, {'bridge': 1, 'schemaVersion': 3});
    await Future<void>.delayed(Duration.zero);
    expect(events, ['ready', 'dirty']);
    // 重新加载之后要等新的 ready
    bridge.reset();
    expect(bridge.isReady, isFalse);
  });

  test('关掉之后不再发请求', () async {
    bridge.dispose();
    await expectLater(bridge.request('clear'), throwsA(isA<BridgeException>()));
    expect(sent, isEmpty);
  });
}
