// 假的实例：接在 dio 的 HttpClientAdapter 上，按「方法 + 地址 + 路径」回响应，记下收到的请求。
import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart' show sha256;
import 'package:dio/dio.dart';
import 'package:securenote/core/app_info.dart' show minServerVersion;

typedef FakeHandler = ResponseBody Function(RequestOptions request, Object? body);

class FakeInstance implements HttpClientAdapter {
  FakeInstance([Map<String, FakeHandler>? routes]) : routes = routes ?? {};

  /// 键是「GET https://note.example.com/api/v1/meta」这样的写法
  final Map<String, FakeHandler> routes;
  final requests = <({RequestOptions options, Object? body})>[];

  List<String> get calls => [for (final r in requests) '${r.options.method} ${r.options.uri}'];

  ({RequestOptions options, Object? body}) last(String method, String path) =>
      requests.lastWhere((r) => r.options.method == method && r.options.uri.path == path);

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    List<int>? bytes;
    if (requestStream != null) bytes = await requestStream.expand((chunk) => chunk).toList();
    // 附件的内容（application/octet-stream、image/jpeg）原样交给路由，别的按 JSON 解析
    final binary = options.contentType != null && !options.contentType!.contains('json');
    final Object? body = bytes == null || bytes.isEmpty
        ? null
        : binary
        ? bytes
        : jsonDecode(utf8.decode(bytes));
    requests.add((options: options, body: body));
    final uri = options.uri;
    final handler = routes['${options.method} ${uri.origin}${uri.path}'];
    if (handler == null) throw DioException.connectionError(requestOptions: options, reason: 'no route');
    return handler(options, body);
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody json(int status, Object? body, {Map<String, List<String>> headers = const {}}) => ResponseBody.fromString(
  jsonEncode(body),
  status,
  headers: {
    Headers.contentTypeHeader: ['application/json'],
    ...headers,
  },
);

ResponseBody text(int status, String body, {Map<String, List<String>> headers = const {}}) =>
    ResponseBody.fromString(body, status, headers: headers);

ResponseBody apiError(int status, String code, {Map<String, Object?> details = const {}}) => json(status, {
  'error': {'code': code, 'message': code, 'details': details},
});

const instanceId = '1b4e28ba-2fa1-11d2-883f-0016d3cca427';
const otherInstanceId = '6fa459ea-ee8a-3ca4-894e-db77e160355e';
const origin = 'https://note.example.com';

Map<String, Object?> metaJson({
  List<String> capabilities = const [],
  bool claimed = true,
  String title = 'SecureNote',
  String? id = instanceId,
  String? canonical = origin,
  String minClient = '0.1.0',
  String server = minServerVersion,
  int editorSchema = 3,
  String? turnstile,
}) => {
  'claimed': claimed,
  'title': title,
  'instance_id': id,
  'canonical_origin': canonical,
  'server_version': server,
  'min_client_version': minClient,
  'editor_schema_version': editorSchema,
  'capabilities': capabilities,
  'state': 'normal',
  'turnstile_site_key': turnstile,
  'client_hints': {'autosave_max_interval_sec': 30, 'sync_poll_interval_sec': 60},
};

const authParamsJson = {
  'salt': 'AAAAAAAAAAAAAAAAAAAAAA',
  'kdf': {'alg': 'argon2id', 'memory_kib': 65536, 'iterations': 3, 'parallelism': 1},
};

Map<String, Object?> grantJson({String token = 'session-token', String? device = 'device-token'}) => {
  'session': {
    'id': 'session-1',
    'kind': 'app',
    'device_name': 'Google Pixel 9',
    'created_at': 0,
    'last_seen_at': 0,
    'expires_at': 0,
    'current': true,
    'locked': false,
  },
  'token': token,
  'device_token': device,
};

Map<String, Object?> preferencesJson({String language = 'en'}) => {
  'default_note_format': 'rich',
  'external_media_normal': 'click',
  'external_media_vault': 'never',
  'folder_sort': 'manual',
  'note_sort': 'updated_desc',
  'app_title': '',
  'language': language,
  'auto_lock': 'off',
  'web_session_idle': '1d',
  'lock_shortcut': '',
};

/// 一个正常的实例：能读 meta、能登录（主密码派生出的认证值是 [fakeAuth]）
FakeInstance healthyInstance({String password = 'correct horse', String title = 'My notes', String? turnstile}) {
  final server = FakeInstance();
  server.routes.addAll({
    'GET $origin/api/v1/meta': (request, _) => json(
      200,
      metaJson(title: request.headers['Authorization'] == null ? 'SecureNote' : title, turnstile: turnstile),
    ),
    'GET $origin/api/v1/auth/params': (_, _) => json(200, authParamsJson),
    'POST $origin/api/v1/auth/login': (_, body) {
      final login = body! as Map<String, Object?>;
      if (login['login_auth'] != fakeAuth(password)) return apiError(401, 'invalid_credentials');
      if (turnstile != null && login['turnstile_token'] == null) {
        return apiError(403, 'turnstile_failed', details: {'reason': 'missing'});
      }
      return json(200, grantJson());
    },
    'GET $origin/api/v1/preferences': (_, _) => json(200, preferencesJson()),
    'POST $origin/api/v1/auth/logout': (_, _) => ResponseBody.fromString('', 204),
    ...syncRoutes(),
  });
  return server;
}

const syncFolderId = '0192f3a4-0000-7000-8000-0000000000f1';
const syncNoteId = '0192f3a4-0000-7000-8000-00000000000a';

/// 同步的几个接口：服务端有一个文件夹、一篇笔记；推上来的变更都按成功处理
Map<String, FakeHandler> syncRoutes() => {
  'GET $origin/api/v1/sync/head': (_, _) => json(200, {'epoch': 1, 'normal': 2, 'vault': null}),
  'GET $origin/api/v1/sync/changes': (request, _) {
    final fresh = request.uri.queryParameters['cursor'] == '0';
    return json(200, {
      'epoch': 1,
      'seq': 2,
      'folders': [
        if (fresh)
          {
            'id': syncFolderId,
            'parent_id': null,
            'name': '工作',
            'sort_key': 'a1',
            'created_at': 1790000000000,
            'updated_at': 1790000000000,
            'deleted_at': null,
            'change_seq': 1,
          },
      ],
      'notes': [
        if (fresh)
          {
            'id': syncNoteId,
            'folder_id': syncFolderId,
            'title': '欢迎',
            'excerpt': '第一篇',
            'format': 'markdown',
            'pinned': false,
            'schema_version': 0,
            'content_version': 1,
            'content_size': 9,
            'created_at': 1790000000000,
            'updated_at': 1790000000000,
            'deleted_at': null,
            'change_seq': 2,
          },
      ],
      'attachments': <Object>[],
      'vault_folders': <Object>[],
      'vault_notes': <Object>[],
      'vault_attachments': <Object>[],
      'deleted': <Object>[],
      'next_cursor': 2,
      'has_more': false,
    });
  },
  'POST $origin/api/v1/sync/contents': (_, _) => json(200, {
    'contents': [
      {
        'id': syncNoteId,
        'format': 'markdown',
        'schema_version': 0,
        'content_version': 1,
        'doc': null,
        'markdown': '第一篇',
      },
    ],
    'vault_contents': <Object>[],
    'remaining_ids': <String>[],
    'missing_ids': <String>[],
  }),
  // 推上来的都算成功（不回服务端的行：本地的样子就是推上去的样子）
  'POST $origin/api/v1/sync/push': (_, body) => json(200, {
    'results': [
      for (final mutation in ((body! as Map)['mutations'] as List).cast<Map>())
        {
          'mutation_id': mutation['mutation_id'],
          'status': 'ok',
          'change_seq': null,
          'content_version': null,
          'has_more': false,
        },
    ],
  }),
};

/// 测试里的密钥派生：不真的算 Argon2id，结果的形状一样（32 字节，Base64URL）
Future<String> fakeDerive(String password, String salt, Object kdf) async => fakeAuth(password);

String fakeAuth(String password) =>
    base64Url.encode(sha256.convert(utf8.encode('auth:$password')).bytes).replaceAll('=', '');

/// `GET /instance/settings` 的响应：数值的限额都是 60，[limits] 里的覆盖上去
Map<String, Object?> instanceSettingsJson({Map<String, Object?> limits = const {}}) => {
  'limits': {
    for (final key in const [
      'db_warn_bytes',
      'db_max_bytes',
      'daily_requests',
      'daily_rows_written',
      'daily_rows_read',
      'daily_anon_writes',
      'daily_share_requests',
      'daily_requests_per_share',
      'share_breaker_threshold',
      'max_active_shares',
      'share_max_ttl_hours',
      'autosave_max_interval_sec',
      'sync_poll_interval_sec',
      'trash_retention_days',
    ])
      key: 60,
    'attachment_max_bytes': 1 << 30,
    'allow_video_upload': true,
    'share_allow_media': true,
    ...limits,
  },
  'backup': {'enabled': false, 'interval_days': 7, 'keep': 3, 'retain_attachments': true},
  'storage_quota_bytes': 0,
  'ranges': <String, Object?>{},
};

/// 下载附件的响应：带 Range（单段 bytes=a-b、bytes=a-）时给那一段（206），记下收到的 Range
ResponseBody fileResponse(RequestOptions request, List<int> data, {List<String?>? ranges}) {
  final range = request.headers['range'] as String? ?? request.headers['Range'] as String?;
  ranges?.add(range);
  if (range == null) {
    return ResponseBody.fromBytes(
      data,
      200,
      headers: {
        Headers.contentLengthHeader: ['${data.length}'],
        Headers.contentTypeHeader: ['application/octet-stream'],
      },
    );
  }
  final match = RegExp(r'^bytes=(\d+)-(\d*)$').firstMatch(range)!;
  final start = int.parse(match[1]!);
  final last = match[2]!.isEmpty ? data.length - 1 : int.parse(match[2]!).clamp(start, data.length - 1);
  return ResponseBody.fromBytes(
    data.sublist(start, last + 1),
    206,
    headers: {
      Headers.contentLengthHeader: ['${last + 1 - start}'],
      'content-range': ['bytes $start-$last/${data.length}'],
      Headers.contentTypeHeader: ['application/octet-stream'],
    },
  );
}

/// 实例上的附件（部件测试）：启用了附件，限额、上传、下载的几个接口。上传的内容记在 [AttachmentServer.files]。
/// 私密附件（scope 为 vault）的上传要私密笔记本处于解锁态（[vaultUnlocked]）
class AttachmentServer {
  AttachmentServer(this.server, {this.maxBytes = 1 << 30, this.allowVideo = true, this.vaultUnlocked}) {
    server.routes['GET $origin/api/v1/meta'] = (request, _) => json(
      200,
      metaJson(
        capabilities: ['attachments'],
        title: request.headers['Authorization'] == null ? 'SecureNote' : 'My notes',
      ),
    );
    server.routes['GET $origin/api/v1/instance/settings'] = (_, _) =>
        json(200, instanceSettingsJson(limits: {'attachment_max_bytes': maxBytes, 'allow_video_upload': allowVideo}));
    server.routes['POST $origin/api/v1/attachments'] = (_, body) {
      final init = (body! as Map).cast<String, Object?>();
      final id = init['id']! as String;
      if (init['scope'] == 'vault' && !(vaultUnlocked?.call() ?? true)) return apiError(423, 'vault_locked');
      final attachment = <String, Object?>{
        'id': id,
        'kind': init['kind'],
        'status': 'pending',
        'size': init['size'],
        'name': init['name'],
        'mime': init['mime'],
        'width': init['width'],
        'height': init['height'],
        'duration_ms': init['duration_ms'],
        'sha256': init['sha256'],
        'has_thumb': false,
        'created_at': 1790000000000,
        'change_seq': 0,
      };
      inits.add(init);
      server.routes['PUT $origin/api/v1/attachments/$id/body'] = (_, body) {
        files[id] = body! as List<int>;
        return ResponseBody.fromString('', 204);
      };
      server.routes['PUT $origin/api/v1/attachments/$id/thumb'] = (_, body) {
        thumbs[id] = body! as List<int>;
        return ResponseBody.fromString('', 204);
      };
      server.routes['POST $origin/api/v1/attachments/$id/complete'] = (_, _) =>
          json(200, {...attachment, 'status': 'committed', 'has_thumb': thumbs.containsKey(id), 'change_seq': 50});
      return json(200, {
        'attachment': attachment,
        'upload': {
          'mode': 'single',
          'part_size': init['size'],
          'total_parts': 1,
          'completed_parts': <int>[],
          'expires_at': 1790000000000,
        },
      });
    };
  }

  final FakeInstance server;
  final int maxBytes;
  final bool allowVideo;
  final bool Function()? vaultUnlocked;
  final inits = <Map<String, Object?>>[];
  final files = <String, List<int>>{};
  final thumbs = <String, List<int>>{};

  /// 实例上已经有的一个附件（别处传的），可以下载
  void serve(String id, List<int> data, {String mime = 'application/pdf'}) {
    files[id] = data;
    server.routes['GET $origin/api/v1/files/$id'] = (_, _) => ResponseBody.fromBytes(
      data,
      200,
      headers: {
        Headers.contentLengthHeader: ['${data.length}'],
        Headers.contentTypeHeader: [mime],
      },
    );
  }
}
