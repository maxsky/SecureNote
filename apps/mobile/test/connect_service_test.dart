// 连接实例和登录（lib/domain/instances/connect_service.dart）：地址的整理、meta 的各种情况、登录的请求和失败的分类。
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/data/instances/instance_store.dart';
import 'package:securenote/domain/instances/connect_service.dart';

import 'support/fake_instance.dart';

ConnectService serviceFor(FakeInstance server, {int editorSchema = 3}) =>
    ConnectService(deriveLoginAuth: fakeDerive, bundledEditorSchema: editorSchema, adapter: server);

void main() {
  group('地址', () {
    test('没写协议时补 https，去掉路径、查询和末尾的斜杠，主机名小写', () {
      expect(normalizeOrigin('Note.Example.com'), 'https://note.example.com');
      expect(normalizeOrigin('  https://note.example.com/login?x=1#y  '), 'https://note.example.com');
      expect(normalizeOrigin('https://note.example.com:8443/'), 'https://note.example.com:8443');
    });

    test('只有本机调试的 localhost、127.0.0.1 可以用 http', () {
      expect(normalizeOrigin('http://localhost:8787'), 'http://localhost:8787');
      expect(normalizeOrigin('http://127.0.0.1:8787'), 'http://127.0.0.1:8787');
      expect(() => normalizeOrigin('http://note.example.com'), throwsA(isA<InsecureOriginException>()));
      expect(() => normalizeOrigin('ftp://note.example.com'), throwsA(isA<InsecureOriginException>()));
    });

    test('规范地址（连接时跟着走、同步时收到 421 换过去）：整理得了才换，不能从 https 换成 http', () {
      expect(acceptableCanonical('https://a.example.com', 'https://B.example.com/'), 'https://b.example.com');
      expect(acceptableCanonical('https://a.example.com', 'http://127.0.0.1:8791'), isNull);
      expect(acceptableCanonical('https://a.example.com', 'http://localhost'), isNull);
      expect(acceptableCanonical('https://a.example.com', 'http://evil.example.com'), isNull);
      expect(acceptableCanonical('https://a.example.com', 'https://user@b.example.com'), isNull);
      // 本机调试的实例本来就是 http
      expect(acceptableCanonical('http://localhost:8791', 'http://127.0.0.1:8791'), 'http://127.0.0.1:8791');
    });

    test('空的、带用户名的、解析不了的地址不认', () {
      expect(() => normalizeOrigin(''), throwsFormatException);
      expect(() => normalizeOrigin('https://user:pass@note.example.com'), throwsFormatException);
      expect(() => normalizeOrigin('https://'), throwsFormatException);
    });
  });

  group('读 meta', () {
    test('正常的实例：返回规范地址和 meta，请求不跟随跳转', () async {
      final server = healthyInstance();
      final outcome = await serviceFor(server).probe('note.example.com');
      expect(outcome, isA<ProbeOk>());
      final ok = outcome as ProbeOk;
      expect(ok.origin, origin);
      expect(ok.instanceId, instanceId);
      expect(server.requests.single.options.followRedirects, isFalse);
    });

    test('Access 的服务令牌放在请求头里', () async {
      final server = healthyInstance();
      await serviceFor(server).probe(origin, access: const AccessToken('id.access', 'secret'));
      final headers = server.requests.single.options.headers;
      expect(headers['CF-Access-Client-Id'], 'id.access');
      expect(headers['CF-Access-Client-Secret'], 'secret');
    });

    test('地址不对、不是 https', () async {
      final service = serviceFor(FakeInstance());
      expect((await service.probe('')) as ProbeFailed, isA<ProbeFailed>());
      expect(((await service.probe('')) as ProbeFailed).failure, ProbeFailure.invalidAddress);
      expect(((await service.probe('http://note.example.com')) as ProbeFailed).failure, ProbeFailure.insecure);
    });

    test('连不上', () async {
      final outcome = await serviceFor(FakeInstance()).probe(origin);
      expect((outcome as ProbeFailed).failure, ProbeFailure.unreachable);
    });

    test('被 Cloudflare Access 挡住：跳到 Access 的登录页、或者 403；填了令牌还被挡就是令牌不对', () async {
      final redirect = FakeInstance({
        'GET $origin/api/v1/meta': (_, _) => text(
          302,
          '',
          headers: {
            'location': ['https://team.cloudflareaccess.com/cdn-cgi/access/login/note.example.com'],
          },
        ),
      });
      expect(((await serviceFor(redirect).probe(origin)) as ProbeFailed).failure, ProbeFailure.accessRequired);
      final forbidden = FakeInstance({'GET $origin/api/v1/meta': (_, _) => text(403, '<html>Forbidden</html>')});
      expect(((await serviceFor(forbidden).probe(origin)) as ProbeFailed).failure, ProbeFailure.accessRequired);
      final rejected = await serviceFor(forbidden).probe(origin, access: const AccessToken('id', 'wrong'));
      expect((rejected as ProbeFailed).failure, ProbeFailure.accessRejected);
    });

    test('不是 SecureNote：网页、别的 JSON、跳到别处', () async {
      for (final response in [
        text(200, '<html>hello</html>'),
        json(200, {'hello': 'world'}),
        text(
          301,
          '',
          headers: {
            'location': ['https://elsewhere.example.com/'],
          },
        ),
        text(404, 'not found'),
      ]) {
        final server = FakeInstance({'GET $origin/api/v1/meta': (_, _) => response});
        expect(((await serviceFor(server).probe(origin)) as ProbeFailed).failure, ProbeFailure.notSecureNote);
      }
    });

    test('实例暂时出错（503，约定的错误格式）', () async {
      final server = FakeInstance({'GET $origin/api/v1/meta': (_, _) => apiError(503, 'quota_exhausted')});
      expect(((await serviceFor(server).probe(origin)) as ProbeFailed).failure, ProbeFailure.unavailable);
    });

    test('还没认领', () async {
      final server = FakeInstance({
        'GET $origin/api/v1/meta': (_, _) => json(200, metaJson(claimed: false, id: null, canonical: null)),
      });
      expect(((await serviceFor(server).probe(origin)) as ProbeFailed).failure, ProbeFailure.unclaimed);
    });

    test('App 太旧：低于 min_client_version，或者编辑器的 schema 比内置的新', () async {
      final newerClient = FakeInstance({'GET $origin/api/v1/meta': (_, _) => json(200, metaJson(minClient: '99.0.0'))});
      expect(((await serviceFor(newerClient).probe(origin)) as ProbeFailed).failure, ProbeFailure.appTooOld);
      final newerSchema = FakeInstance({'GET $origin/api/v1/meta': (_, _) => json(200, metaJson(editorSchema: 4))});
      expect(((await serviceFor(newerSchema).probe(origin)) as ProbeFailed).failure, ProbeFailure.appTooOld);
      expect(await serviceFor(newerSchema, editorSchema: 4).probe(origin), isA<ProbeOk>());
    });

    test('实例太旧：低于 App 要求的最低版本（rc.1 的登录返回缺字段，D44）', () async {
      final old = FakeInstance({'GET $origin/api/v1/meta': (_, _) => json(200, metaJson(server: '1.0.0-rc.1'))});
      expect(((await serviceFor(old).probe(origin)) as ProbeFailed).failure, ProbeFailure.serverTooOld);
      final newer = FakeInstance({'GET $origin/api/v1/meta': (_, _) => json(200, metaJson(server: '1.0.0'))});
      expect(await serviceFor(newer).probe(origin), isA<ProbeOk>());
    });

    test('已经登记过的实例不能再添加；重新登录时 instance_id 对不上就拒绝', () async {
      final server = healthyInstance();
      final again = await serviceFor(server).probe(origin, registered: {instanceId});
      expect((again as ProbeFailed).failure, ProbeFailure.alreadyAdded);
      expect(again.instanceId, instanceId);
      expect(await serviceFor(server).probe(origin, registered: {instanceId}, expectedId: instanceId), isA<ProbeOk>());
      final changed = await serviceFor(server).probe(origin, expectedId: otherInstanceId);
      expect((changed as ProbeFailed).failure, ProbeFailure.instanceChanged);
    });

    test('输入的不是规范地址：换到规范地址再读一次，以后都用规范地址', () async {
      const workersDev = 'https://securenote.someone.workers.dev';
      final server = healthyInstance();
      server.routes['GET $workersDev/api/v1/meta'] = (_, _) => json(200, metaJson());
      final outcome = await serviceFor(server).probe(workersDev);
      expect((outcome as ProbeOk).origin, origin);
      expect(server.calls, ['GET $workersDev/api/v1/meta', 'GET $origin/api/v1/meta']);
    });

    test('https 的实例给的规范地址是 http（本机端口）：不跟过去', () async {
      const workersDev = 'https://securenote.someone.workers.dev';
      final server = FakeInstance({
        'GET $workersDev/api/v1/meta': (_, _) => json(200, metaJson(canonical: 'http://127.0.0.1:8791')),
      });
      expect(((await serviceFor(server).probe(workersDev)) as ProbeFailed).failure, ProbeFailure.notSecureNote);
      expect(server.calls.where((call) => call.contains('127.0.0.1')), isEmpty);
    });

    test('规范地址上是另一个实例：不认', () async {
      const workersDev = 'https://securenote.someone.workers.dev';
      final server = FakeInstance({
        'GET $workersDev/api/v1/meta': (_, _) => json(200, metaJson()),
        'GET $origin/api/v1/meta': (_, _) => json(200, metaJson(id: otherInstanceId)),
      });
      expect(((await serviceFor(server).probe(workersDev)) as ProbeFailed).failure, ProbeFailure.notSecureNote);
    });
  });

  group('登录', () {
    Future<LoginOutcome> login(
      FakeInstance server, {
      String password = 'correct horse',
      String? deviceToken,
      String? turnstileToken,
      String expectedId = instanceId,
    }) => serviceFor(server).login(
      origin: origin,
      expectedId: expectedId,
      password: password,
      deviceName: 'Google Pixel 9',
      deviceToken: deviceToken,
      turnstileToken: turnstileToken,
      access: const AccessToken('id.access', 'secret'),
    );

    test('成功：提交 client app、设备名、设备令牌和人机验证的令牌；拿到会话、带会话读 meta 和语言偏好', () async {
      final server = healthyInstance(turnstile: '0x4AAAAAAAsite');
      final outcome = await login(server, deviceToken: 'old-device', turnstileToken: 'ts-token');
      expect(outcome, isA<LoginOk>());
      final ok = outcome as LoginOk;
      expect(ok.sessionToken, 'session-token');
      expect(ok.deviceToken, 'device-token');
      expect(ok.meta.title, 'My notes');
      expect(ok.language, 'en');
      expect(ok.kdf, contains('"memory_kib":65536'));
      // 主密码的摘要：只认同一个主密码
      expect(await ok.passwordDigest.matches('correct horse', fakeDerive), isTrue);
      expect(await ok.passwordDigest.matches('correct horsE', fakeDerive), isFalse);
      expect(server.last('POST', '/api/v1/auth/login').body, {
        'login_auth': fakeAuth('correct horse'),
        'device_name': 'Google Pixel 9',
        'client': 'app',
        'turnstile_token': 'ts-token',
        'device_token': 'old-device',
      });
      final meta = server.last('GET', '/api/v1/meta').options.headers;
      expect(meta['Authorization'], 'Bearer session-token');
      expect(meta['CF-Access-Client-Id'], 'id.access');
    });

    test('服务端没给新的设备令牌时沿用旧的', () async {
      final server = healthyInstance();
      server.routes['POST $origin/api/v1/auth/login'] = (_, _) => json(200, grantJson(device: null));
      expect(((await login(server, deviceToken: 'old-device')) as LoginOk).deviceToken, 'old-device');
    });

    test('密码不对、没带人机验证的令牌', () async {
      expect(((await login(healthyInstance(), password: 'wrong')) as LoginFailed).failure, LoginFailure.wrongPassword);
      final turnstile = healthyInstance(turnstile: '0x4AAAAAAAsite');
      expect(((await login(turnstile)) as LoginFailed).failure, LoginFailure.turnstileRequired);
    });

    test('失败的分类，等多久从 retry_after 来', () async {
      final cases = {
        apiError(403, 'turnstile_failed', details: {'reason': 'mismatch'}): LoginFailure.turnstileFailed,
        apiError(503, 'turnstile_unavailable'): LoginFailure.turnstileUnavailable,
        apiError(423, 'locked_out', details: {'retry_after': 300}): LoginFailure.lockedOut,
        apiError(503, 'login_disabled', details: {'retry_after': 7200}): LoginFailure.loginDisabled,
        apiError(429, 'rate_limited'): LoginFailure.rateLimited,
        apiError(404, 'not_found'): LoginFailure.unclaimed,
        apiError(404, 'unknown_endpoint'): LoginFailure.serverTooOld,
        apiError(503, 'not_configured'): LoginFailure.unavailable,
        text(502, 'bad gateway'): LoginFailure.unexpected,
        json(200, {'unexpected': true}): LoginFailure.unexpected,
      };
      for (final MapEntry(key: response, value: failure) in cases.entries) {
        final server = healthyInstance();
        server.routes['POST $origin/api/v1/auth/login'] = (_, _) => response;
        final outcome = await login(server) as LoginFailed;
        expect(outcome.failure, failure, reason: '$failure');
        if (failure == LoginFailure.lockedOut) expect(outcome.retryAfter, const Duration(seconds: 300));
      }
    });

    test('连不上', () async {
      final outcome = await login(FakeInstance()) as LoginFailed;
      expect(outcome.failure, LoginFailure.unreachable);
    });

    test('服务器给的 KDF 参数低于安全下限：不派生、不提交', () async {
      final server = healthyInstance();
      server.routes['GET $origin/api/v1/auth/params'] = (_, _) => json(200, {
        'salt': 'AAAAAAAAAAAAAAAAAAAAAA',
        'kdf': {'alg': 'argon2id', 'memory_kib': 1024, 'iterations': 1, 'parallelism': 1},
      });
      expect(((await login(server)) as LoginFailed).failure, LoginFailure.badKdf);
      expect(server.calls.where((call) => call.contains('/auth/login')), isEmpty);
    });

    test('登录之后读到的是另一个实例：拒绝，并且把刚建的会话退掉', () async {
      final server = healthyInstance();
      final outcome = await login(server, expectedId: otherInstanceId) as LoginFailed;
      expect(outcome.failure, LoginFailure.instanceChanged);
      expect(server.calls.last, 'POST $origin/api/v1/auth/logout');
    });

    test('读不到语言偏好不影响登录', () async {
      final server = healthyInstance();
      server.routes['GET $origin/api/v1/preferences'] = (_, _) => json(200, {'broken': true});
      expect(((await login(server)) as LoginOk).language, isNull);
    });
  });

  group('退出', () {
    test('吊销成功；会话本来就失效了也算成功；连不上算失败', () async {
      final service = serviceFor(healthyInstance());
      expect(await service.logout(origin: origin, token: 't'), isTrue);
      final expired = FakeInstance({'POST $origin/api/v1/auth/logout': (_, _) => apiError(401, 'unauthenticated')});
      expect(await serviceFor(expired).logout(origin: origin, token: 't'), isTrue);
      expect(await serviceFor(FakeInstance()).logout(origin: origin, token: 't'), isFalse);
    });
  });
}
