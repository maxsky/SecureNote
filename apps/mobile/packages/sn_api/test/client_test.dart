// 接口客户端外面那一层的测试：请求头、错误的分类、401 的回调。用假的网络层，不连服务器。
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:sn_api/sn_api.dart';
import 'package:test/test.dart';

/// 按顺序回放预先准备好的响应，并记下收到的请求。
class FakeAdapter implements HttpClientAdapter {
  FakeAdapter(this.responses);

  final List<ResponseBody Function(RequestOptions options)> responses;
  final requests = <RequestOptions>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    return responses.removeAt(0)(options);
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody Function(RequestOptions) json(int status, Object body, {Map<String, List<String>> headers = const {}}) =>
    (_) => ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: ['application/json'],
        ...headers,
      },
    );

ResponseBody Function(RequestOptions) error(
  int status,
  String code, {
  Map<String, Object?>? details,
  Map<String, List<String>> headers = const {},
}) => json(status, {
  'error': {'code': code, 'message': 'm', 'details': ?details},
}, headers: headers);

const params = {
  'salt': 'AAECAwQFBgcICQoLDA0ODw',
  'kdf': {'alg': 'argon2id', 'memory_kib': 65536, 'iterations': 3, 'parallelism': 1},
};

void main() {
  test('带上会话令牌和 Access 的服务令牌', () async {
    final adapter = FakeAdapter([json(200, params)]);
    final client = ApiClient(
      baseUrl: 'https://note.example',
      token: 'tok',
      accessHeaders: {'CF-Access-Client-Id': 'id', 'CF-Access-Client-Secret': 'secret'},
      adapter: adapter,
    );
    final result = await client.call((api) => api.auth.getAuthParams());
    expect(result.salt, 'AAECAwQFBgcICQoLDA0ODw');
    final sent = adapter.requests.single;
    expect(sent.uri.toString(), 'https://note.example/api/v1/auth/params');
    expect(sent.headers['Authorization'], 'Bearer tok');
    expect(sent.headers['CF-Access-Client-Id'], 'id');
    expect(sent.headers['CF-Access-Client-Secret'], 'secret');
  });

  test('没登录时不带 Authorization；令牌和地址可以中途改', () async {
    final adapter = FakeAdapter([json(200, params), json(200, params)]);
    final client = ApiClient(baseUrl: 'https://a.example', adapter: adapter);
    await client.call((api) => api.auth.getAuthParams());
    expect(adapter.requests[0].headers.containsKey('Authorization'), isFalse);
    client
      ..token = 'new'
      ..baseUrl = 'https://b.example';
    await client.call((api) => api.auth.getAuthParams());
    expect(adapter.requests[1].uri.host, 'b.example');
    expect(adapter.requests[1].headers['Authorization'], 'Bearer new');
  });

  test('带着令牌收到 401 unauthenticated：会话失效，回调一次', () async {
    final seen = <ApiException>[];
    final client = ApiClient(
      baseUrl: 'https://note.example',
      token: 'tok',
      adapter: FakeAdapter([error(401, 'unauthenticated')]),
      onUnauthenticated: seen.add,
    );
    final failure = await client
        .call((api) => api.sync.getSyncHead())
        .then<ApiException?>((_) => null, onError: (e) => e);
    expect(failure?.kind, ApiFailureKind.unauthenticated);
    expect(failure?.status, 401);
    expect(seen, hasLength(1));
  });

  test('登录时密码不对（401 invalid_credentials）不算会话失效', () async {
    final seen = <ApiException>[];
    final client = ApiClient(
      baseUrl: 'https://note.example',
      adapter: FakeAdapter([error(401, 'invalid_credentials')]),
      onUnauthenticated: seen.add,
    );
    await expectLater(
      client.call(
        (api) => api.auth.login(
          body: const LoginRequest(loginAuth: 'x', deviceName: 'Pixel 9', client: ClientKind.app),
        ),
      ),
      throwsA(
        isA<ApiException>()
            .having((e) => e.kind, 'kind', ApiFailureKind.api)
            .having((e) => e.code, 'code', 'invalid_credentials'),
      ),
    );
    expect(seen, isEmpty);
  });

  test('421 wrong_origin 给出规范地址', () async {
    final client = ApiClient(
      baseUrl: 'https://old.example',
      adapter: FakeAdapter([
        error(421, 'wrong_origin', details: {'canonical_origin': 'https://note.example'}),
      ]),
    );
    await expectLater(
      client.call((api) => api.instance.getMeta()),
      throwsA(
        isA<ApiException>()
            .having((e) => e.kind, 'kind', ApiFailureKind.wrongOrigin)
            .having((e) => e.canonicalOrigin, 'canonicalOrigin', 'https://note.example'),
      ),
    );
  });

  test('423 session_locked 和 423 locked_out 分开', () async {
    final client = ApiClient(
      baseUrl: 'https://note.example',
      token: 'tok',
      adapter: FakeAdapter([
        error(423, 'session_locked'),
        error(423, 'locked_out', details: {'retry_after': 60}),
      ]),
    );
    Future<ApiException> fail() =>
        client.call((api) => api.sync.getSyncHead()).then((_) => fail(), onError: (e) => e as ApiException);
    final locked = await fail();
    expect(locked.kind, ApiFailureKind.sessionLocked);
    final lockedOut = await fail();
    expect(lockedOut.kind, ApiFailureKind.api);
    expect(lockedOut.code, 'locked_out');
    expect(lockedOut.retryAfter, const Duration(seconds: 60));
  });

  test('503 没有 retry_after 时用响应头 Retry-After', () async {
    final client = ApiClient(
      baseUrl: 'https://note.example',
      token: 'tok',
      adapter: FakeAdapter([
        error(
          503,
          'write_protected',
          headers: {
            'retry-after': ['120'],
          },
        ),
      ]),
    );
    await expectLater(
      client.call((api) => api.sync.getSyncHead()),
      throwsA(
        isA<ApiException>()
            .having((e) => e.code, 'code', 'write_protected')
            .having((e) => e.retryAfter, 'retryAfter', const Duration(seconds: 120)),
      ),
    );
  });

  test('不是约定格式的响应（比如 Access 的登录页）归为 unexpected', () async {
    final client = ApiClient(
      baseUrl: 'https://note.example',
      adapter: FakeAdapter([
        (_) => ResponseBody.fromString(
          '<!DOCTYPE html><title>Sign in</title>',
          403,
          headers: {
            Headers.contentTypeHeader: ['text/html'],
          },
        ),
      ]),
    );
    await expectLater(
      client.call((api) => api.instance.getMeta()),
      throwsA(
        isA<ApiException>()
            .having((e) => e.kind, 'kind', ApiFailureKind.unexpected)
            .having((e) => e.status, 'status', 403)
            .having((e) => e.code, 'code', isNull),
      ),
    );
  });

  test('连不上归为 network', () async {
    final client = ApiClient(
      baseUrl: 'https://note.example',
      adapter: FakeAdapter([(_) => throw const SocketException('Connection refused')]),
    );
    await expectLater(
      client.call((api) => api.instance.getMeta()),
      throwsA(isA<ApiException>().having((e) => e.kind, 'kind', ApiFailureKind.network)),
    );
  });

  test('sync/changes 的 cursor 是必填的整数（阶段 1 改好的契约）', () async {
    final adapter = FakeAdapter([
      json(200, {'epoch': 'e', 'changes': <Object>[], 'next_cursor': 5, 'has_more': false}),
    ]);
    final client = ApiClient(baseUrl: 'https://note.example', token: 'tok', adapter: adapter);
    await client
        .call((api) => api.sync.getSyncChanges(scope: SyncScope.normal, cursor: 0))
        .then((_) {}, onError: (_) {});
    expect(adapter.requests.single.uri.queryParameters, {'scope': 'normal', 'cursor': '0'});
  });

  test('推送直接发 JSON：值为 null 的字段照样发出去（移到根下），没出现的字段不发', () async {
    final adapter = FakeAdapter([
      json(200, {
        'results': [
          {'mutation_id': 'm-00000001', 'status': 'ok', 'change_seq': 7, 'content_version': null, 'has_more': false},
        ],
      }),
    ]);
    final client = ApiClient(baseUrl: 'https://note.example', token: 'tok', adapter: adapter);
    final push = await client.pushMutations(SyncScope.normal, [
      {'mutation_id': 'm-00000001', 'type': 'note.put_meta', 'id': 'n1', 'folder_id': null},
    ]);
    expect(push.results.single.status, MutationStatus.ok);
    expect(push.results.single.changeSeq, 7);
    final sent = adapter.requests.single;
    expect(sent.path, '/api/v1/sync/push');
    expect(sent.headers['Authorization'], 'Bearer tok');
    final body = sent.data as Map<String, Object?>;
    final mutation = (body['mutations'] as List).single as Map<String, Object?>;
    expect(body['scope'], 'normal');
    expect(mutation.containsKey('folder_id'), isTrue);
    expect(mutation['folder_id'], isNull);
    expect(mutation.containsKey('title'), isFalse);
  });

  test('推送失败时抛 ApiException', () async {
    final client = ApiClient(
      baseUrl: 'https://note.example',
      token: 'tok',
      adapter: FakeAdapter([
        error(503, 'write_protected', details: {'retry_after': 60}),
      ]),
    );
    await expectLater(
      client.pushMutations(SyncScope.normal, [
        {'mutation_id': 'm-00000001', 'type': 'note.delete', 'id': 'n1'},
      ]),
      throwsA(
        isA<ApiException>()
            .having((e) => e.code, 'code', 'write_protected')
            .having((e) => e.retryAfter, 'retryAfter', const Duration(seconds: 60)),
      ),
    );
  });

  group('附件的上传和下载（流式）', () {
    late Directory dir;
    setUp(() => dir = Directory.systemTemp.createTempSync('sn-api-'));
    tearDown(() => dir.deleteSync(recursive: true));

    test('putFile：只发文件的那一段，带 Content-Length，报告进度', () async {
      final file = File('${dir.path}/a.bin')..writeAsBytesSync(List.generate(1000, (i) => i % 256));
      final received = <int>[];
      final adapter = _RecordingAdapter((options, body) {
        received.addAll(body);
        return ResponseBody.fromString('', 204);
      });
      final client = ApiClient(baseUrl: 'https://note.example', token: 'tok', adapter: adapter);
      final progress = <int>[];
      await client.putFile('/api/v1/attachments/x/parts/2', file, start: 100, length: 300, onProgress: progress.add);
      final request = adapter.requests.single;
      expect(request.method, 'PUT');
      expect(request.headers[Headers.contentLengthHeader], 300);
      expect(request.headers['Authorization'], 'Bearer tok');
      expect(received, [for (var i = 100; i < 400; i++) i % 256]);
      expect(progress.last, 300);
      // 系统发送缓冲里的最后一段在慢网络上也要时间：接收超时放宽到 5 分钟
      expect(request.receiveTimeout, ApiClient.slowReceiveTimeout);
    });

    test('上传的「完成」接收超时是 5 分钟（服务端要合并全部分片）；普通请求还是 30 秒', () async {
      final adapter = FakeAdapter([error(409, 'conflict'), json(200, params)]);
      final client = ApiClient(baseUrl: 'https://note.example', adapter: adapter);
      await expectLater(client.completeUpload('x'), throwsA(isA<ApiException>()));
      expect(adapter.requests.first.path, '/api/v1/attachments/x/complete');
      expect(adapter.requests.first.receiveTimeout, const Duration(minutes: 5));
      await client.call((api) => api.auth.getAuthParams());
      expect(adapter.requests.last.receiveTimeout, const Duration(seconds: 30));
    });

    test('downloadFile：写进目标文件；出错时按约定的错误格式报，不留半个文件', () async {
      final target = File('${dir.path}/f');
      final ok = ApiClient(
        baseUrl: 'https://note.example',
        adapter: FakeAdapter([
          (_) => ResponseBody.fromBytes(
            [1, 2, 3],
            200,
            headers: {
              Headers.contentLengthHeader: ['3'],
            },
          ),
        ]),
      );
      final seen = <int>[];
      await ok.downloadFile('id1', target, onProgress: (received, total) => seen.add(received));
      expect(target.readAsBytesSync(), [1, 2, 3]);
      expect(seen.last, 3);

      final missing = File('${dir.path}/g');
      final failing = ApiClient(baseUrl: 'https://note.example', adapter: FakeAdapter([error(404, 'not_found')]));
      await expectLater(
        failing.downloadFile('id2', missing, thumb: true),
        throwsA(isA<ApiException>().having((e) => e.code, 'code', 'not_found').having((e) => e.status, 'status', 404)),
      );
      expect(missing.existsSync(), isFalse);
      expect(File('${missing.path}.part').existsSync(), isFalse);
    });

    test('openFile：Range 原样转发，206 的流交回去；401 时报会话失效', () async {
      final adapter = FakeAdapter([
        (options) => ResponseBody.fromBytes(
          [9, 9],
          206,
          headers: {
            'content-range': ['bytes 10-11/100'],
          },
        ),
        error(401, 'unauthenticated'),
      ]);
      ApiException? expired;
      final client = ApiClient(
        baseUrl: 'https://note.example',
        token: 'tok',
        adapter: adapter,
        onUnauthenticated: (failure) => expired = failure,
      );
      final response = await client.openFile('id1', range: 'bytes=10-11');
      expect(adapter.requests.first.headers[HttpHeaders.rangeHeader], 'bytes=10-11');
      expect(adapter.requests.first.uri.path, '/api/v1/files/id1');
      expect(response.statusCode, 206);
      expect(await response.data!.stream.expand((chunk) => chunk).toList(), [9, 9]);
      await expectLater(client.openFile('id1'), throwsA(isA<ApiException>()));
      expect(expired?.kind, ApiFailureKind.unauthenticated);
    });

    test('openExternalImage：地址原样编码进参数，内容是流；取不到时按约定的错误格式报', () async {
      final adapter = FakeAdapter([
        (_) => ResponseBody.fromBytes(
          [7, 8],
          200,
          headers: {
            Headers.contentTypeHeader: ['image/png'],
          },
        ),
        error(502, 'external_image_unavailable'),
      ]);
      final client = ApiClient(baseUrl: 'https://note.example', token: 'tok', adapter: adapter);
      const address = 'https://img.example/图 a+b.png?x=1&y=%2F#f';
      final response = await client.openExternalImage(address);
      final request = adapter.requests.first;
      expect(request.uri.path, '/api/v1/external-images');
      expect(request.uri.queryParametersAll, {
        'url': [address],
      });
      expect(request.headers['Authorization'], 'Bearer tok');
      expect(await response.data!.stream.expand((chunk) => chunk).toList(), [7, 8]);
      await expectLater(
        client.openExternalImage(address),
        throwsA(isA<ApiException>().having((e) => e.code, 'code', 'external_image_unavailable')),
      );
    });
  });
}

/// 记下请求体的假网络层
class _RecordingAdapter implements HttpClientAdapter {
  _RecordingAdapter(this.respond);

  final ResponseBody Function(RequestOptions options, List<int> body) respond;
  final requests = <RequestOptions>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    final body = requestStream == null ? <int>[] : await requestStream.expand((chunk) => chunk).toList();
    return respond(options, body);
  }

  @override
  void close({bool force = false}) {}
}
