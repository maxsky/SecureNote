// 本地回环服务（docs/15-mobile-client.md 第 5.4 节）：令牌、Host、方法、
// 路径越界、编辑页的内容安全策略和缓存头、附件的单段 Range 和 no-store、代取的外部图片（D50）、停掉之后连不上。
// 真的起一个 HttpServer，用普通的 test（不在部件测试的假时钟里）。
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/core/editor/loopback_server.dart';

class _Bytes implements AttachmentSource {
  _Bytes(this.bytes);

  final Uint8List bytes;
  @override
  int get size => bytes.length;
  @override
  String get mime => 'image/png';
  @override
  Stream<Uint8List> read(int start, int end) => Stream.value(Uint8List.sublistView(bytes, start, end));
}

void main() {
  late LoopbackServer server;
  late HttpClient client;
  final log = <String>[];
  final attachment = Uint8List.fromList(List<int>.generate(5000, (i) => i % 251));

  setUp(() async {
    log.clear();
    server = LoopbackServer(
      assets: (path) async => switch (path) {
        'index.html' => Uint8List.fromList(utf8.encode('<!doctype html><title>editor</title>')),
        'assets/abc123.js' => Uint8List.fromList(utf8.encode('console.log(1)')),
        _ => null,
      },
      csp: "default-src 'none'",
      attachments: (id, {thumb = false}) async => id == 'a1' && !thumb ? _Bytes(attachment) : null,
      onRequest: log.add,
    );
    await server.start();
    client = HttpClient();
  });

  tearDown(() async {
    client.close(force: true);
    await server.stop();
  });

  Future<HttpClientResponse> get(
    String path, {
    String method = 'GET',
    String? host,
    Map<String, String>? headers,
  }) async {
    final request = await client.openUrl(method, Uri.parse('${server.origin}$path'));
    if (host != null) request.headers.host = host;
    headers?.forEach(request.headers.set);
    return request.close();
  }

  Future<List<int>> body(HttpClientResponse response) async => [for (final chunk in await response.toList()) ...chunk];

  String token() => server.base.split('/').last;

  test('编辑页：带内容安全策略、不缓存；带哈希的文件可以长期缓存；地址带语言和主题', () async {
    final page = await get('/${token()}/app/index.html');
    expect(page.statusCode, 200);
    expect(page.headers.value('content-security-policy'), "default-src 'none'");
    expect(page.headers.value('cache-control'), 'no-store');
    expect(page.headers.value('x-content-type-options'), 'nosniff');
    expect(utf8.decode(await body(page)), contains('editor'));
    final script = await get('/${token()}/app/assets/abc123.js');
    expect(script.headers.value('cache-control'), 'max-age=31536000, immutable');
    expect(script.headers.contentType?.mimeType, 'text/javascript');
    await script.drain<void>();
    expect(server.appUri(lang: 'zh-CN', theme: 'dark').query, 'lang=zh-CN&theme=dark');
    expect(server.isAppUrl('${server.base}/app/index.html'), isTrue);
    expect(server.isAppUrl('${server.origin}/other/app/index.html'), isFalse);
    expect(log.every((line) => !line.contains(token())), isTrue, reason: '日志里不出现令牌');
  });

  test('令牌不对 404，Host 不对 421，POST 405，路径越界和不认识的文件 404', () async {
    Future<int> status(String path, {String method = 'GET', String? host}) async {
      final response = await get(path, method: method, host: host);
      await response.drain<void>();
      return response.statusCode;
    }

    expect(await status('/wrong-token/app/index.html'), 404);
    expect(await status('/${token()}/app/index.html', host: 'localhost:${server.port}'), 421);
    expect(await status('/${token()}/app/index.html', method: 'POST'), 405);
    expect(await status('/${token()}/app/%2e%2e/%2e%2e/secret'), 404);
    expect(await status('/${token()}/app/assets%2F..%2F..%2Fsecret.js'), 404);
    expect(await status('/${token()}/app/assets/missing.js'), 404);
    expect(await status('/${token()}/app/readme.txt'), 404);
    expect(await status('/${token()}/a/unknown'), 404);
  });

  test('附件：整个取、单段 Range（a-b、a-、-n）、超出范围 416，一律 no-store', () async {
    final whole = await get('/${token()}/a/a1');
    expect(whole.statusCode, 200);
    expect(whole.headers.value('cache-control'), 'no-store');
    expect(whole.headers.value('accept-ranges'), 'bytes');
    expect(await body(whole), attachment);

    final middle = await get('/${token()}/a/a1', headers: {'range': 'bytes=100-199'});
    expect(middle.statusCode, 206);
    expect(middle.headers.value('content-range'), 'bytes 100-199/5000');
    expect(await body(middle), attachment.sublist(100, 200));

    final tail = await get('/${token()}/a/a1', headers: {'range': 'bytes=-1000'});
    expect(tail.headers.value('content-range'), 'bytes 4000-4999/5000');
    expect(await body(tail), attachment.sublist(4000));

    final open = await get('/${token()}/a/a1', headers: {'range': 'bytes=4990-'});
    expect(await body(open), attachment.sublist(4990));

    final outside = await get('/${token()}/a/a1', headers: {'range': 'bytes=6000-'});
    expect(outside.statusCode, 416);
    expect(outside.headers.value('content-range'), 'bytes */5000');
    await outside.drain<void>();

    final thumb = await get('/${token()}/t/a1');
    expect(thumb.statusCode, 404, reason: '这个附件没有缩略图');
    await thumb.drain<void>();

    final head = await get('/${token()}/a/a1', method: 'HEAD');
    expect(head.headers.contentLength, 5000);
    await head.drain<void>();
  });

  group('安全加载的外部图片（/x/）', () {
    const address = 'https://img.example/图 a+b.png?token=secret&y=%2F';
    String path(String url) => '/${token()}/x/?url=${Uri.encodeComponent(url)}';

    test('边收边给：上游没发完就拿得到前面的；带约定的响应头；日志里只有路径', () async {
      final upstream = StreamController<Uint8List>();
      final asked = <String>[];
      server.externalImages = (url) async {
        asked.add(url);
        return ExternalImage(mime: 'image/svg+xml', stream: upstream.stream);
      };
      upstream.add(Uint8List.fromList(List.filled(70000, 1)));
      final response = await get(path(address));
      expect(response.statusCode, 200);
      expect(asked, [address], reason: '地址原样交给外面');
      expect(response.headers.value('content-type'), 'image/svg+xml');
      expect(response.headers.value('cache-control'), 'no-store');
      expect(response.headers.value('x-content-type-options'), 'nosniff');
      expect(response.headers.value('content-security-policy'), startsWith('sandbox;'));
      final chunks = StreamIterator(response);
      expect(await chunks.moveNext(), isTrue, reason: '上游还开着');
      var received = chunks.current.length;
      upstream.add(Uint8List.fromList([2, 3]));
      await upstream.close();
      while (await chunks.moveNext()) {
        received += chunks.current.length;
      }
      expect(received, 70002);
      expect(log, ['GET /<token>/x/ -> 200 ?']);
    });

    test('知道大小时带 Content-Length', () async {
      server.externalImages = (_) async =>
          ExternalImage(mime: 'image/png', size: 3, stream: Stream.value(Uint8List.fromList([1, 2, 3])));
      final response = await get(path(address));
      expect(response.headers.contentLength, 3);
      expect(await body(response), [1, 2, 3]);
    });

    test('取不到、没给地址、没有来源、多一段路径 404，HEAD 405，令牌不对 404（不去取）；日志里没有地址', () async {
      final asked = <String>[];
      Future<int> status(String path, {String method = 'GET'}) async {
        final response = await get(path, method: method);
        await response.drain<void>();
        return response.statusCode;
      }

      expect(await status(path(address)), 404, reason: '没有来源');
      server.externalImages = (url) async {
        asked.add(url);
        return null;
      };
      expect(await status(path(address)), 404);
      expect(asked, [address]);
      asked.clear();
      expect(await status('/${token()}/x/'), 404);
      expect(await status('/${token()}/x/more?url=https%3A%2F%2Fimg.example%2Fa.png'), 404);
      expect(await status(path(address), method: 'HEAD'), 405);
      expect(await status('/wrong-token/x/?url=https%3A%2F%2Fimg.example%2Fa.png'), 404);
      expect(asked, isEmpty);
      expect(log.where((line) => line.contains('img.example') || line.contains('secret')), isEmpty);
    });

    test('WebView 放弃了：上游的流被取消', () async {
      final cancelled = Completer<void>();
      Timer? feed;
      final upstream = StreamController<Uint8List>(
        onCancel: () {
          feed?.cancel();
          cancelled.complete();
        },
      );
      feed = Timer.periodic(const Duration(milliseconds: 5), (_) => upstream.add(Uint8List(65536)));
      server.externalImages = (_) async => ExternalImage(mime: 'image/png', stream: upstream.stream);
      final response = await get(path(address));
      final first = Completer<void>();
      final reading = response.listen((_) {
        if (!first.isCompleted) first.complete();
      }, onError: (_) {});
      await first.future;
      await reading.cancel();
      client.close(force: true);
      await cancelled.future.timeout(const Duration(seconds: 5));
    });

    test('上游中途断了：连接断开，不会当成完整的图片', () async {
      server.externalImages = (_) async => ExternalImage(
        mime: 'image/png',
        stream: () async* {
          yield Uint8List(10);
          throw const SocketException('gone');
        }(),
      );
      await expectLater(get(path(address)).then(body).timeout(const Duration(seconds: 5)), throwsA(isA<IOException>()));
    });
  });

  test('停掉之后旧地址连不上；再启动换了令牌', () async {
    final old = server.base;
    final port = server.port;
    await server.stop();
    expect(server.running, isFalse);
    await expectLater(client.getUrl(Uri.parse('http://127.0.0.1:$port/')).then((r) => r.close()), throwsA(anything));
    await server.start();
    expect(server.base, isNot(old));
  });
}
