// 「安全加载」的外部图片从实例来（domain/attachments/external_images.dart，D50）：带会话要、流式给；非 200、不是图片、
// 没有会话的不给；私密笔记在要时一律拒绝，不发请求；用完、放弃了都关掉连接。
import 'dart:async';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/attachments/external_images.dart';
import 'package:securenote/domain/instances/instance_api.dart';
import 'package:sn_api/sn_api.dart';

import 'support/fake_instance.dart';

const address = 'https://img.example/a.png?token=secret';
const route = 'GET $origin/api/v1/external-images';

/// 记下关了几次的假实例
class _Instance extends FakeInstance {
  int closed = 0;

  @override
  void close({bool force = false}) => closed++;
}

ResponseBody image(Stream<Uint8List> stream, {String type = 'image/png', int status = 200, int? size}) => ResponseBody(
  stream,
  status,
  headers: {
    Headers.contentTypeHeader: [type],
    if (size != null) Headers.contentLengthHeader: ['$size'],
  },
);

void main() {
  late _Instance server;
  late ProviderContainer container;
  var signedIn = true;

  setUp(() {
    server = _Instance();
    signedIn = true;
    container = ProviderContainer(
      overrides: [
        instanceClientProvider.overrideWithValue(
          () async => signedIn ? ApiClient(baseUrl: origin, token: 'session', adapter: server) : null,
        ),
      ],
    );
    addTearDown(container.dispose);
  });

  test('带着会话向实例要，边收边给；收完关掉连接', () async {
    final upstream = StreamController<Uint8List>();
    server.routes[route] = (_, _) => image(upstream.stream, type: 'image/webp', size: 3);
    final result = (await container.read(externalImageResolverProvider)(address))!;
    expect((result.mime, result.size), ('image/webp', 3));
    final request = server.requests.single.options;
    expect(request.uri.queryParameters, {'url': address});
    expect(request.headers['Authorization'], 'Bearer session');

    final chunks = StreamIterator(result.stream);
    upstream.add(Uint8List.fromList([1, 2]));
    expect(await chunks.moveNext(), isTrue);
    expect(chunks.current, [1, 2], reason: '还没收完就给');
    expect(server.closed, 0);
    upstream.add(Uint8List.fromList([3]));
    unawaited(upstream.close());
    expect(await chunks.moveNext(), isTrue);
    expect(await chunks.moveNext(), isFalse);
    expect(server.closed, 1);
  });

  test('传输时压缩过的：不报大小（头里的是压缩后的）', () async {
    server.routes[route] = (_, _) => ResponseBody(
      Stream.value(Uint8List(100)),
      200,
      headers: {
        Headers.contentTypeHeader: ['image/svg+xml'],
        Headers.contentLengthHeader: ['40'],
        'content-encoding': ['gzip'],
      },
    );
    final result = (await container.read(externalImageResolverProvider)(address))!;
    expect(result.size, isNull);
    expect((await result.stream.toList()).single, hasLength(100));
  });

  test('放弃了：到实例的流取消，连接关掉', () async {
    var cancelled = false;
    final upstream = StreamController<Uint8List>(onCancel: () => cancelled = true);
    server.routes[route] = (_, _) => image(upstream.stream);
    final result = (await container.read(externalImageResolverProvider)(address))!;
    final chunks = StreamIterator(result.stream);
    upstream.add(Uint8List(1));
    await chunks.moveNext();
    await chunks.cancel();
    await pumpEventQueue();
    expect(cancelled, isTrue);
    expect(server.closed, 1);
  });

  test('私密笔记在要：拒绝，一个请求都不发', () async {
    server.routes[route] = (_, _) => image(const Stream.empty());
    expect(await container.read(externalImageResolverProvider)(address, vault: true), isNull);
    expect(server.requests, isEmpty);
  });

  test('没有会话、实例取不到、不是图片（前面的登录页）、206：都不给，连接关掉', () async {
    final resolve = container.read(externalImageResolverProvider);
    signedIn = false;
    expect(await resolve(address), isNull);
    expect(server.requests, isEmpty);

    signedIn = true;
    final answers = <FakeHandler>[
      (_, _) => apiError(502, 'external_image_unavailable'),
      (_, _) => apiError(400, 'invalid_request'),
      (_, _) => image(Stream.value(Uint8List(3)), type: 'text/html; charset=utf-8'),
      (_, _) => image(Stream.value(Uint8List(3)), status: 206),
      (options, _) => throw DioException.connectionError(requestOptions: options, reason: 'offline'),
    ];
    for (final (index, answer) in answers.indexed) {
      server.routes[route] = answer;
      expect(await resolve(address), isNull, reason: '第 $index 种');
      expect(server.closed, index + 1, reason: '第 $index 种');
    }
  });
}
