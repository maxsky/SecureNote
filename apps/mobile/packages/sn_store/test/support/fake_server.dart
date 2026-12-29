// 测试用的假服务端：在内存里按 docs/09-sync-protocol.md 和服务端的 mutation.service.ts 的规则实现
// sync/head、changes、contents、push 和 meta，接在 dio 的网络层上。另一台设备的写入用 [FakeServer.other] 直接调。
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:sn_api/sn_api.dart';

const instanceId = '0192f3a4-5b6c-7d8e-9f01-23456789abcd';
const origin = 'https://note.example.com';

class ServerFolder {
  ServerFolder(this.json, this.mutationId);
  Map<String, Object?> json;
  String mutationId;
}

class ServerNote {
  ServerNote(this.json, this.content, this.mutationId);
  Map<String, Object?> json;

  /// format、doc、markdown、schema_version
  Map<String, Object?> content;
  String mutationId;
}

class ServerAttachment {
  ServerAttachment(this.json, {required this.thumbSize, required this.multipart});

  /// 附件的元数据（接口里的 Attachment），status 是 pending 或 committed
  Map<String, Object?> json;
  final int thumbSize;
  final bool multipart;
  List<int>? body;
  final parts = <int, List<int>>{};
  List<int>? thumb;

  int get size => json['size'] as int;
  bool get committed => json['status'] == 'committed';

  /// 私密附件（M11 阶段 6）：json 里没有名称、类型，带着 meta_enc、wrapped_dek、nonce_prefix
  bool get vault => json['scope'] == 'vault';

  /// 私密流里的样子（接口里的 VaultAttachment）
  Map<String, Object?> get vaultJson => {
    for (final key in const [
      'id',
      'status',
      'size',
      'meta_enc',
      'wrapped_dek',
      'nonce_prefix',
      'sha256',
      'has_thumb',
      'created_at',
      'change_seq',
    ])
      key: json[key],
  };
}

class ServerOtpItem {
  ServerOtpItem(this.version, this.data, this.changeSeq, this.mutationId);
  int version;
  String data;
  int changeSeq;
  String mutationId;

  Map<String, Object?> json(String id) => {'id': id, 'version': version, 'data': data, 'change_seq': changeSeq};
}

class FakeServer implements HttpClientAdapter {
  FakeServer({this.now = _now});

  static int _now() => 1790000000000;

  final int Function() now;
  int epoch = 1;
  int seq = 0;
  int minValid = 0;
  final folders = <String, ServerFolder>{};
  final notes = <String, ServerNote>{};

  /// 墓碑：(type, id) → 序号
  final tombstones = <(String, String), int>{};

  // 私密流（M11）：自己的序号和墓碑，条目里只有密文（meta_enc、wrapped_dek、content_enc）
  int vaultSeq = 0;
  final vaultFolders = <String, ServerFolder>{};
  final vaultNotes = <String, ServerNote>{};
  final vaultTombstones = <(String, String), int>{};

  /// 这个会话的私密笔记本处于解锁态：为假时 sync/head 的 vault 为空，私密流的请求都是 423
  bool vaultUnlocked = false;

  /// 为真时 sync/head 照样给出私密流的序号（解锁态刚好在两次请求之间过期），之后的请求才得到 423
  bool vaultHeadStale = false;

  // 验证码器的流（M13）：条目只有 id、版本、密文；拉取的游标是「序号加 id」
  bool otpEnabled = true;

  /// meta 的 capabilities 里有 otp
  bool otpCapable = true;
  bool otpUnlocked = true;
  int otpSeq = 0;
  int otpMinValid = 0;
  final otpItems = <String, ServerOtpItem>{};
  final otpTombstones = <String, int>{};

  /// 生效过的验证码器变更：变更 id → 条目 id
  final otpApplied = <String, String>{};
  int otpPageSize = 100;
  int maxOtpItems = 500;

  /// 收到的验证码器变更
  final otpPushed = <Map<String, Object?>>[];

  /// 不为 null 时，验证码器推送成功的结果里报这个版本（恶意的服务端）
  int? otpReportVersion;

  /// 每页最多几行（测试分页时调小）
  int pageSize = 500;

  /// 为真时所有请求都连不上
  bool offline = false;

  /// 为真时下载正文连不上，别的照常
  bool failContents = false;

  /// 下一次推送：变更照常执行，但响应「丢在网络上」
  bool loseNextPushResponse = false;

  /// 数据库满了：新建被拒绝
  bool databaseFull = false;

  /// 彻底删除文件夹时先回几次「没删完」（has_more），模拟内容太多要分批删
  int folderPurgeBatches = 0;

  /// 推送整个返回这个错误（比如 503 write_protected）
  ({int status, String code, int? retryAfter})? pushError;

  /// meta 里的实例 id（测「地址上换了实例」时改掉）
  String metaInstanceId = instanceId;

  /// 为真时带令牌的请求都返回 401（会话失效）
  bool unauthenticated = false;

  /// 收到的请求（方法和路径）
  final requests = <String>[];

  /// 收到的推送里的变更
  final pushed = <Map<String, Object?>>[];

  // ---------------------------------------------------------------- 附件（docs/11-attachments.md）

  final attachments = <String, ServerAttachment>{};

  /// 实例启用了附件（meta 的 capabilities 里有 attachments）
  bool attachmentsEnabled = true;

  /// 实例能分享（meta 的 capabilities 里有 shares）
  bool sharesEnabled = true;

  /// 实例能代取外部图片（meta 的 capabilities 里有 external_image_proxy）
  bool externalImageProxy = true;

  /// 实例认「凭恢复密钥设新的二级密码」（vault_password_reset）
  bool vaultPasswordReset = true;
  int attachmentMaxBytes = 2 * 1024 * 1024 * 1024;
  bool allowVideoUpload = true;
  bool storageFull = false;

  /// 不超过这个大小的整个传，否则按 [partSize] 分片（真实的是 16 MiB 和 8 MiB，测试里调小）
  int singleMax = 16 * 1024 * 1024;
  int partSize = 8 * 1024 * 1024;

  /// 每篇笔记的正文声明的引用：服务端只认已经传完的附件
  final references = <String, Set<String>>{};

  /// 传到这个分片时连接断了（模拟上传途中断网），只断一次
  int? dropPart;

  /// 完成上传时「忘了」这几个分片（记录分片的那次写入丢了），只忘一次
  Set<int> forgetParts = {};

  // ---------------------------------------------------------------- 网络层

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    if (offline) {
      throw DioException(
        requestOptions: options,
        type: DioExceptionType.connectionError,
        error: const SocketException('offline'),
      );
    }
    final path = options.uri.path;
    requests.add('${options.method} $path');
    Object? body = options.data;
    if (body is String) body = jsonDecode(body);
    List<int>? bytes;
    if (options.method == 'PUT' && requestStream != null) {
      bytes = await requestStream.expand((chunk) => chunk).toList();
    }
    if (unauthenticated && path != '/api/v1/meta') {
      return _json(401, {
        'error': {'code': 'unauthenticated', 'message': 'expired'},
      });
    }
    if (path.startsWith('/api/v1/otp/')) return _otpRoute(options, path, body);
    if (path.startsWith('/api/v1/attachments') || path.startsWith('/api/v1/files/')) {
      return _attachmentRoute(options, path, body, bytes);
    }
    switch ((options.method, path)) {
      case ('GET', '/api/v1/instance/settings'):
        return _json(200, settings());
      case ('GET', '/api/v1/meta'):
        return _json(200, meta(id: metaInstanceId));
      case ('GET', '/api/v1/sync/head'):
        return _json(200, {'epoch': epoch, 'normal': seq, 'vault': vaultUnlocked || vaultHeadStale ? vaultSeq : null});
      case ('GET', '/api/v1/sync/changes'):
        final cursor = int.parse(options.uri.queryParameters['cursor']!);
        final vault = options.uri.queryParameters['scope'] == 'vault';
        if (vault && !vaultUnlocked) return _vaultLocked();
        if ((cursor != 0 && cursor < minValid) || cursor > (vault ? vaultSeq : seq)) {
          return _json(410, {
            'error': {'code': 'cursor_expired', 'message': 'expired'},
          });
        }
        return _json(200, vault ? vaultChanges(cursor) : changes(cursor));
      case ('POST', '/api/v1/sync/contents'):
        if (failContents) throw DioException(requestOptions: options, type: DioExceptionType.connectionError);
        final ids = ((body as Map)['ids'] as List).cast<String>();
        if (body['scope'] == 'vault') {
          if (!vaultUnlocked) return _vaultLocked();
          return _json(200, vaultContents(ids));
        }
        return _json(200, contents(ids));
      case ('POST', '/api/v1/sync/push') when (body as Map)['scope'] == 'vault':
        if (!vaultUnlocked) return _vaultLocked();
        final mutations = (body['mutations'] as List).cast<Map<String, Object?>>();
        pushed.addAll(mutations);
        final results = [for (final m in mutations) apply(m, vault: true)];
        if (loseNextPushResponse) {
          loseNextPushResponse = false;
          throw DioException(requestOptions: options, type: DioExceptionType.receiveTimeout);
        }
        return _json(200, {'results': results});
      case ('POST', '/api/v1/sync/push'):
        if (pushError case final error?) {
          return _json(error.status, {
            'error': {
              'code': error.code,
              'message': 'm',
              'details': {'retry_after': ?error.retryAfter},
            },
          });
        }
        final mutations = ((body as Map)['mutations'] as List).cast<Map<String, Object?>>();
        // 和真实的服务端一样：字段超出接口的长度限制时，整个请求在校验时就被拒绝
        if (mutations.any((m) => (m['title'] as String? ?? '').length > 2500)) {
          return _json(400, {
            'error': {'code': 'invalid_request', 'message': 'too long'},
          });
        }
        pushed.addAll(mutations);
        final results = [for (final m in mutations) apply(m)];
        if (loseNextPushResponse) {
          loseNextPushResponse = false;
          throw DioException(requestOptions: options, type: DioExceptionType.receiveTimeout);
        }
        return _json(200, {'results': results});
    }
    return _json(404, {
      'error': {'code': 'not_found', 'message': path},
    });
  }

  @override
  void close({bool force = false}) {}

  ResponseBody _vaultLocked() => _json(423, {
    'error': {'code': 'vault_locked', 'message': 'The vault is locked'},
  });

  ResponseBody _json(int status, Object body) => ResponseBody.fromString(
    jsonEncode(body),
    status,
    headers: {
      Headers.contentTypeHeader: ['application/json'],
    },
  );

  ApiClient client() => ApiClient(baseUrl: origin, token: 'token', adapter: this);

  Map<String, Object?> meta({String id = instanceId}) => {
    'claimed': true,
    'title': 'SecureNote',
    'instance_id': id,
    'canonical_origin': origin,
    'server_version': '1.0.0',
    'min_client_version': '0.1.0',
    'editor_schema_version': 3,
    'capabilities': [
      if (attachmentsEnabled) 'attachments',
      if (sharesEnabled) 'shares',
      if (otpCapable) 'otp',
      if (externalImageProxy) 'external_image_proxy',
      if (vaultPasswordReset) 'vault_password_reset',
    ],
    'state': 'normal',
    'turnstile_site_key': null,
    'client_hints': {'autosave_max_interval_sec': 30, 'sync_poll_interval_sec': 45},
  };

  // ---------------------------------------------------------------- 验证码器（docs/09-sync-protocol.md 第 12 节）

  ResponseBody _otpError(int status, String code) => _json(status, {
    'error': {'code': code, 'message': code},
  });

  ResponseBody _otpRoute(RequestOptions options, String path, Object? body) {
    if (!otpEnabled) return _otpError(404, 'not_found');
    if (!otpUnlocked) return _otpError(423, 'otp_locked');
    switch ((options.method, path)) {
      case ('GET', '/api/v1/otp/changes'):
        final cursor = int.parse(options.uri.queryParameters['cursor'] ?? '0');
        final after = options.uri.queryParameters['after'];
        if ((cursor != 0 && cursor < otpMinValid) || cursor > otpSeq) return _otpError(410, 'cursor_expired');
        return _json(200, otpChanges(cursor, after));
      case ('POST', '/api/v1/otp/push'):
        final mutations = ((body as Map)['mutations'] as List).cast<Map<String, Object?>>();
        otpPushed.addAll(mutations);
        final results = [for (final m in mutations) applyOtp(m)];
        if (loseNextPushResponse) {
          loseNextPushResponse = false;
          throw DioException(requestOptions: options, type: DioExceptionType.receiveTimeout);
        }
        return _json(200, {'results': results});
    }
    return _otpError(404, 'not_found');
  }

  Map<String, Object?> otpChanges(int cursor, String? after) {
    bool later((int, String) key) =>
        key.$1 > cursor || (key.$1 == cursor && after != null && key.$2.compareTo(after) > 0);
    final rows = <(int, String, Map<String, Object?>?)>[
      for (final e in otpItems.entries)
        if (later((e.value.changeSeq, e.key))) (e.value.changeSeq, e.key, e.value.json(e.key)),
      for (final e in otpTombstones.entries)
        if (later((e.value, e.key))) (e.value, e.key, null),
    ]..sort((a, b) => a.$1 != b.$1 ? a.$1.compareTo(b.$1) : a.$2.compareTo(b.$2));
    final page = rows.take(otpPageSize).toList();
    final hasMore = rows.length > page.length;
    final last = page.lastOrNull;
    // 和服务端一样：没拉完、断在一个序号中间时才给 next_after
    final midSeq = hasMore && last != null && rows[page.length].$1 == last.$1;
    return {
      'epoch': epoch,
      'seq': otpSeq,
      'items': [for (final r in page) ?r.$3],
      'deleted': [
        for (final r in page)
          if (r.$3 == null) {'id': r.$2, 'change_seq': r.$1},
      ],
      'next_cursor': hasMore ? last!.$1 : otpSeq,
      if (midSeq) 'next_after': last.$2,
      'has_more': hasMore,
      if (otpServerTime) 'server_time': now(),
    };
  }

  /// 验证码器的拉取带不带服务端的时间（旧版本的实例不带）
  bool otpServerTime = true;

  Map<String, Object?> applyOtp(Map<String, Object?> m) {
    final mutationId = m['mutation_id'] as String;
    final id = m['id'] as String;
    final base = m['base_version'] as int;
    final existing = otpItems[id];
    Map<String, Object?> result(String status, [Map<String, Object?> extra = const {}]) => {
      'mutation_id': mutationId,
      'status': status,
      ...extra,
      if (status == 'ok' && extra.containsKey('version') && otpReportVersion != null) 'version': otpReportVersion,
    };
    if (m['type'] == 'item.purge') {
      if (existing == null) {
        final tomb = otpTombstones[id];
        return tomb == null ? result('gone') : result('ok', {'change_seq': tomb});
      }
      if (existing.version != base) return result('conflict', {'item': existing.json(id)});
      otpItems.remove(id);
      otpTombstones[id] = ++otpSeq;
      return result('ok', {'change_seq': otpSeq});
    }
    if (otpApplied[mutationId] == id) {
      return result('ok', {'change_seq': existing?.changeSeq, 'version': base + 1});
    }
    if (base == 0) {
      if (existing != null) return result('conflict', {'item': existing.json(id)});
      if (otpTombstones.containsKey(id)) return result('gone');
      if (otpItems.length >= maxOtpItems) {
        return result('rejected', {
          'error': {'code': 'too_many_items', 'message': 'full'},
        });
      }
      otpItems[id] = ServerOtpItem(1, m['data'] as String, ++otpSeq, mutationId);
      otpApplied[mutationId] = id;
      return result('ok', {'change_seq': otpSeq, 'version': 1});
    }
    if (existing == null) return result('gone');
    if (existing.version != base) return result('conflict', {'item': existing.json(id)});
    existing
      ..version = base + 1
      ..data = m['data'] as String
      ..changeSeq = ++otpSeq
      ..mutationId = mutationId;
    otpApplied[mutationId] = id;
    return result('ok', {'change_seq': otpSeq, 'version': base + 1});
  }

  /// 另一台手机写进来的一条（直接改服务端）
  void otherOtp(String id, int version, String data) {
    otpItems[id] = ServerOtpItem(version, data, ++otpSeq, 'other-$otpSeq');
    otpTombstones.remove(id);
  }

  /// 另一台手机彻底删除了一条
  void otherOtpPurge(String id) {
    otpItems.remove(id);
    otpTombstones[id] = ++otpSeq;
  }

  // ---------------------------------------------------------------- 拉取

  Map<String, Object?> changes(int cursor) {
    final rows = <(int, String, Object)>[
      for (final f in folders.values)
        if ((f.json['change_seq'] as int) > cursor) (f.json['change_seq'] as int, 'folder', f.json),
      for (final n in notes.values)
        if ((n.json['change_seq'] as int) > cursor) (n.json['change_seq'] as int, 'note', n.json),
      for (final a in attachments.values)
        if (a.committed && !a.vault && (a.json['change_seq'] as int) > cursor)
          (a.json['change_seq'] as int, 'attachment', a.json),
      for (final t in tombstones.entries)
        if (t.value > cursor) (t.value, 'deleted', {'type': t.key.$1, 'id': t.key.$2}),
    ]..sort((a, b) => a.$1.compareTo(b.$1));
    var taken = rows;
    var hasMore = false;
    var next = seq;
    if (rows.length > pageSize) {
      final cutoff = rows[pageSize - 1].$1;
      taken = rows.where((row) => row.$1 <= cutoff).toList();
      hasMore = true;
      next = cutoff;
    }
    return {
      'epoch': epoch,
      'seq': seq,
      'folders': [
        for (final r in taken)
          if (r.$2 == 'folder') r.$3,
      ],
      'notes': [
        for (final r in taken)
          if (r.$2 == 'note') r.$3,
      ],
      'attachments': [
        for (final r in taken)
          if (r.$2 == 'attachment') r.$3,
      ],
      'vault_folders': <Object>[],
      'vault_notes': <Object>[],
      'vault_attachments': <Object>[],
      'deleted': [
        for (final r in taken)
          if (r.$2 == 'deleted') r.$3,
      ],
      'next_cursor': next,
      'has_more': hasMore,
    };
  }

  Map<String, Object?> vaultChanges(int cursor) {
    final rows = <(int, String, Object)>[
      for (final f in vaultFolders.values)
        if ((f.json['change_seq'] as int) > cursor) (f.json['change_seq'] as int, 'folder', f.json),
      for (final n in vaultNotes.values)
        if ((n.json['change_seq'] as int) > cursor) (n.json['change_seq'] as int, 'note', n.json),
      for (final a in attachments.values)
        if (a.committed && a.vault && (a.json['change_seq'] as int) > cursor)
          (a.json['change_seq'] as int, 'attachment', a.vaultJson),
      for (final t in vaultTombstones.entries)
        if (t.value > cursor) (t.value, 'deleted', {'type': t.key.$1, 'id': t.key.$2}),
    ]..sort((a, b) => a.$1.compareTo(b.$1));
    return {
      'epoch': epoch,
      'seq': vaultSeq,
      'folders': <Object>[],
      'notes': <Object>[],
      'attachments': <Object>[],
      'vault_folders': [
        for (final r in rows)
          if (r.$2 == 'folder') r.$3,
      ],
      'vault_notes': [
        for (final r in rows)
          if (r.$2 == 'note') r.$3,
      ],
      'vault_attachments': [
        for (final r in rows)
          if (r.$2 == 'attachment') r.$3,
      ],
      'deleted': [
        for (final r in rows)
          if (r.$2 == 'deleted') r.$3,
      ],
      'next_cursor': vaultSeq,
      'has_more': false,
    };
  }

  Map<String, Object?> vaultContents(List<String> ids) => {
    'contents': <Object>[],
    'vault_contents': [
      for (final id in ids)
        if (vaultNotes[id] case final note?)
          {'id': id, 'content_version': note.json['content_version'], ...note.content},
    ],
    'remaining_ids': <String>[],
    'missing_ids': [
      for (final id in ids)
        if (!vaultNotes.containsKey(id)) id,
    ],
  };

  Map<String, Object?> contents(List<String> ids) => {
    'contents': [
      for (final id in ids)
        if (notes[id] case final note?) {'id': id, 'content_version': note.json['content_version'], ...note.content},
    ],
    'vault_contents': <Object>[],
    'remaining_ids': <String>[],
    'missing_ids': [
      for (final id in ids)
        if (!notes.containsKey(id)) id,
    ],
  };

  // ---------------------------------------------------------------- 推送

  Map<String, Object?> _result(
    String mutationId,
    String status, {
    int? changeSeq,
    int? contentVersion,
    Map<String, Object?>? folder,
    Map<String, Object?>? note,
    String? error,
    bool vault = false,
    bool hasMore = false,
  }) => {
    'mutation_id': mutationId,
    'status': status,
    'change_seq': changeSeq,
    'content_version': contentVersion,
    if (vault) 'vault_folder': ?folder else 'folder': ?folder,
    if (vault) 'vault_note': ?note else 'note': ?note,
    if (error != null) 'error': {'code': error, 'message': error},
    'has_more': hasMore,
  };

  bool _usable(String? folderId, [Map<String, ServerFolder>? within]) {
    final folders = within ?? this.folders;
    var current = folderId;
    while (current != null) {
      final f = folders[current];
      if (f == null || f.json['deleted_at'] != null) return false;
      current = f.json['parent_id'] as String?;
    }
    return true;
  }

  int _bump() => ++seq;

  /// 执行一个变更。[vault] 为真时是私密流：另一套表和序号，条目里只有密文
  Map<String, Object?> apply(Map<String, Object?> m, {bool vault = false}) {
    final mid = m['mutation_id'] as String;
    final id = m['id'] as String;
    final type = m['type'] as String;
    final folders = vault ? vaultFolders : this.folders;
    final notes = vault ? vaultNotes : this.notes;
    final tombstones = vault ? vaultTombstones : this.tombstones;
    int bump() => vault ? ++vaultSeq : _bump();
    int current() => vault ? vaultSeq : seq;
    Map<String, Object?> result(
      String mutationId,
      String status, {
      int? changeSeq,
      int? contentVersion,
      Map<String, Object?>? folder,
      Map<String, Object?>? note,
      String? error,
    }) => _result(
      mutationId,
      status,
      changeSeq: changeSeq,
      contentVersion: contentVersion,
      folder: folder,
      note: note,
      error: error,
      vault: vault,
    );
    Map<String, Object?> noteResult(String mid, ServerNote note, String status) => result(
      mid,
      status,
      changeSeq: note.json['change_seq'] as int,
      contentVersion: note.json['content_version'] as int,
      note: note.json,
    );
    // 名称、标题：普通区是明文，私密流是 meta_enc 和 wrapped_dek
    final folderLabel = vault ? const ['meta_enc', 'wrapped_dek'] : const ['name'];
    final noteLabel = vault ? const ['meta_enc', 'wrapped_dek'] : const ['title'];
    Map<String, Object?> content(Map<String, Object?> m) => vault
        ? {'format': m['format'], 'content_enc': m['content_enc'], 'schema_version': m['schema_version']}
        : _content(m);
    int size(Map<String, Object?> m) => vault ? (m['content_enc'] as String).length : _size(m);
    switch (type) {
      case 'folder.put':
        final existing = folders[id];
        if (existing == null) {
          if (tombstones.containsKey(('folder', id))) return result(mid, 'gone');
          if (databaseFull) return result(mid, 'rejected', error: 'database_full');
          var parent = m['parent_id'] as String?;
          var adjusted = false;
          if (parent != null && !_usable(parent, folders)) {
            parent = null;
            adjusted = true;
          }
          final json = {
            'id': id,
            'parent_id': parent,
            for (final field in folderLabel) field: m[field],
            'sort_key': m['sort_key'],
            'created_at': m['created_at'] ?? now(),
            'updated_at': m['updated_at'] ?? now(),
            'deleted_at': null,
            'change_seq': bump(),
          };
          folders[id] = ServerFolder(json, mid);
          return result(mid, adjusted ? 'adjusted' : 'ok', changeSeq: current(), folder: json);
        }
        if (existing.mutationId == mid) {
          return result(mid, 'ok', changeSeq: existing.json['change_seq'] as int, folder: existing.json);
        }
        var adjusted = false;
        final patch = <String, Object?>{};
        for (final field in folderLabel) {
          if (m.containsKey(field) && m[field] != existing.json[field]) patch[field] = m[field];
        }
        if (m.containsKey('sort_key') && m['sort_key'] != existing.json['sort_key']) patch['sort_key'] = m['sort_key'];
        if (m.containsKey('parent_id') && m['parent_id'] != existing.json['parent_id']) {
          final parent = m['parent_id'] as String?;
          if (parent != null && !_usable(parent, folders)) {
            adjusted = true;
            if (existing.json['parent_id'] != null) patch['parent_id'] = null;
          } else {
            // 成环
            var current = parent;
            while (current != null) {
              if (current == id) return result(mid, 'rejected', error: 'invalid_request');
              current = folders[current]?.json['parent_id'] as String?;
            }
            patch['parent_id'] = parent;
          }
        }
        if (patch.isEmpty) {
          return result(
            mid,
            adjusted ? 'adjusted' : 'ok',
            changeSeq: existing.json['change_seq'] as int,
            folder: existing.json,
          );
        }
        existing.json = {...existing.json, ...patch, 'updated_at': m['updated_at'] ?? now(), 'change_seq': bump()};
        existing.mutationId = mid;
        return result(mid, adjusted ? 'adjusted' : 'ok', changeSeq: current(), folder: existing.json);
      case 'folder.delete' || 'folder.restore':
        final existing = folders[id];
        if (existing == null) return result(mid, 'gone');
        final deleted = type == 'folder.delete';
        if ((existing.json['deleted_at'] != null) == deleted) {
          return result(mid, 'ok', changeSeq: existing.json['change_seq'] as int, folder: existing.json);
        }
        var adjusted = false;
        final patch = <String, Object?>{'deleted_at': deleted ? now() : null};
        if (!deleted && existing.json['parent_id'] != null && !_usable(existing.json['parent_id'] as String, folders)) {
          patch['parent_id'] = null;
          adjusted = true;
        }
        existing.json = {...existing.json, ...patch, 'change_seq': bump()};
        existing.mutationId = mid;
        return result(mid, adjusted ? 'adjusted' : 'ok', changeSeq: current(), folder: existing.json);
      case 'folder.purge':
        if (!folders.containsKey(id)) {
          final t = tombstones[('folder', id)];
          return t == null ? result(mid, 'gone') : result(mid, 'ok', changeSeq: t);
        }
        if (folderPurgeBatches > 0) {
          folderPurgeBatches--;
          return _result(mid, 'ok', changeSeq: bump(), vault: vault, hasMore: true);
        }
        final ids = <String>[id];
        for (var i = 0; i < ids.length; i++) {
          ids.addAll(folders.values.where((f) => f.json['parent_id'] == ids[i]).map((f) => f.json['id'] as String));
        }
        final s = bump();
        for (final note in notes.values.where((n) => ids.contains(n.json['folder_id'])).toList()) {
          notes.remove(note.json['id']);
          tombstones[('note', note.json['id'] as String)] = s;
        }
        for (final folderId in ids) {
          folders.remove(folderId);
          tombstones[('folder', folderId)] = s;
        }
        return result(mid, 'ok', changeSeq: s);
      case 'note.create':
        final existing = notes[id];
        if (existing != null) return noteResult(mid, existing, 'ok');
        if (tombstones.containsKey(('note', id))) return result(mid, 'gone');
        if (databaseFull) return result(mid, 'rejected', error: 'database_full');
        if ((m['title'] as String? ?? '').length > 500) return result(mid, 'rejected', error: 'too_large');
        if ((m['meta_enc'] as String? ?? '').length > 8192) return result(mid, 'rejected', error: 'too_large');
        var folderId = m['folder_id'] as String?;
        var adjusted = false;
        if (folderId != null && !_usable(folderId, folders)) {
          folderId = null;
          adjusted = true;
        }
        final note = ServerNote(
          {
            'id': id,
            'folder_id': folderId,
            if (vault) ...{
              'meta_enc': m['meta_enc'],
              'wrapped_dek': m['wrapped_dek'],
            } else ...{
              'title': m['title'] ?? '',
              'excerpt': m['excerpt'] ?? '',
            },
            'format': m['format'],
            'pinned': m['pinned'] ?? false,
            'schema_version': m['schema_version'],
            'content_version': 1,
            'content_size': size(m),
            'created_at': m['created_at'] ?? now(),
            'updated_at': m['updated_at'] ?? now(),
            'deleted_at': null,
            'change_seq': bump(),
          },
          content(m),
          mid,
        );
        notes[id] = note;
        if (m['attachment_ids'] case final List ids) {
          references[id] = {
            for (final a in ids.cast<String>())
              if (attachments[a]?.committed ?? false) a,
          };
        }
        return noteResult(mid, note, adjusted ? 'adjusted' : 'ok');
      case 'note.put_meta':
        final existing = notes[id];
        if (existing == null) return result(mid, 'gone');
        if (existing.mutationId == mid) return noteResult(mid, existing, 'ok');
        if ((m['title'] as String? ?? '').length > 500) return result(mid, 'rejected', error: 'too_large');
        if ((m['meta_enc'] as String? ?? '').length > 8192) return result(mid, 'rejected', error: 'too_large');
        var adjusted = false;
        final patch = <String, Object?>{};
        for (final field in [...noteLabel, 'pinned']) {
          if (m.containsKey(field) && m[field] != existing.json[field]) patch[field] = m[field];
        }
        if (m.containsKey('folder_id') && m['folder_id'] != existing.json['folder_id']) {
          final folderId = m['folder_id'] as String?;
          if (folderId == null || _usable(folderId, folders)) {
            patch['folder_id'] = folderId;
          } else {
            adjusted = true;
            if (existing.json['folder_id'] != null) patch['folder_id'] = null;
          }
        }
        if (patch.isEmpty) return noteResult(mid, existing, adjusted ? 'adjusted' : 'ok');
        if (m.containsKey('updated_at')) patch['updated_at'] = m['updated_at'];
        existing.json = {...existing.json, ...patch, 'change_seq': bump()};
        existing.mutationId = mid;
        return noteResult(mid, existing, adjusted ? 'adjusted' : 'ok');
      case 'note.put_content':
        final existing = notes[id];
        if (existing == null) return result(mid, 'gone');
        if (existing.json['content_version'] != m['base_content_version']) {
          if (existing.mutationId == mid) return noteResult(mid, existing, 'ok');
          return noteResult(mid, existing, 'conflict');
        }
        final version = (existing.json['content_version'] as int) + 1;
        existing.json = {
          ...existing.json,
          'format': m['format'],
          'schema_version': m['schema_version'],
          if (vault) 'meta_enc': m['meta_enc'] ?? existing.json['meta_enc'] else 'excerpt': m['excerpt'] ?? '',
          'content_size': size(m),
          'content_version': version,
          'updated_at': m['updated_at'] ?? now(),
          'change_seq': bump(),
        };
        existing.content = content(m);
        existing.mutationId = mid;
        // 引用关系：带了附件列表就整个换掉，只认已经传完的（docs/11-attachments.md 第 4 节）
        if (m['attachment_ids'] case final List ids) {
          references[id] = {
            for (final a in ids.cast<String>())
              if (attachments[a]?.committed ?? false) a,
          };
        }
        return result(mid, 'ok', changeSeq: current(), contentVersion: version);
      case 'note.delete' || 'note.restore':
        final existing = notes[id];
        if (existing == null) return result(mid, 'gone');
        final deleted = type == 'note.delete';
        final patch = <String, Object?>{};
        var adjusted = false;
        if ((existing.json['deleted_at'] != null) != deleted) patch['deleted_at'] = deleted ? now() : null;
        if (!deleted && existing.json['folder_id'] != null && !_usable(existing.json['folder_id'] as String, folders)) {
          patch['folder_id'] = null;
          adjusted = true;
        }
        if (patch.isEmpty) return noteResult(mid, existing, 'ok');
        existing.json = {...existing.json, ...patch, 'change_seq': bump()};
        existing.mutationId = mid;
        return noteResult(mid, existing, adjusted ? 'adjusted' : 'ok');
      case 'note.purge':
        if (!notes.containsKey(id)) {
          final t = tombstones[('note', id)];
          return t == null ? result(mid, 'gone') : result(mid, 'ok', changeSeq: t);
        }
        notes.remove(id);
        tombstones[('note', id)] = bump();
        return result(mid, 'ok', changeSeq: current());
    }
    return result(mid, 'rejected', error: 'invalid_request');
  }

  Map<String, Object?> _content(Map<String, Object?> m) => {
    'format': m['format'],
    'doc': m['format'] == 'rich' ? m['doc'] : null,
    'markdown': m['markdown'],
    'schema_version': m['schema_version'],
  };

  int _size(Map<String, Object?> m) =>
      (m['format'] == 'rich' ? utf8.encode(m['doc'] as String? ?? '').length : 0) +
      utf8.encode(m['markdown'] as String? ?? '').length;

  // ---------------------------------------------------------------- 另一台设备

  var _otherSeq = 0;

  /// 另一台设备（比如 Web）推一个变更。返回结果
  Map<String, Object?> other(String type, String id, [Map<String, Object?> fields = const {}, bool vault = false]) =>
      apply({'mutation_id': 'other-${++_otherSeq}-mutation', 'type': type, 'id': id, ...fields}, vault: vault);

  /// 另一台设备在私密笔记本里推一个变更（字段是密文）
  Map<String, Object?> otherVault(String type, String id, [Map<String, Object?> fields = const {}]) =>
      other(type, id, fields, true);

  /// 另一台设备新建一篇 Markdown 笔记
  void otherCreateNote(String id, {String title = '', String markdown = '', String? folderId}) => other(
    'note.create',
    id,
    {'title': title, 'format': 'markdown', 'markdown': markdown, 'schema_version': 0, 'folder_id': folderId},
  );

  /// 另一台设备改正文（以服务端当前版本为基准）
  void otherSaveContent(String id, String markdown) => other('note.put_content', id, {
    'base_content_version': notes[id]!.json['content_version'],
    'format': 'markdown',
    'markdown': markdown,
    'schema_version': 0,
  });

  /// 模拟墓碑被回收：游标早于这个序号的客户端要全量重同步
  void expireTombstones() {
    minValid = seq;
    tombstones.clear();
  }

  // ---------------------------------------------------------------- 附件的接口

  Map<String, Object?> settings() => {
    'limits': {
      'attachment_max_bytes': attachmentMaxBytes,
      'db_warn_bytes': 0,
      'db_max_bytes': 0,
      'daily_requests': 0,
      'daily_rows_written': 0,
      'daily_rows_read': 0,
      'daily_anon_writes': 0,
      'daily_share_requests': 0,
      'daily_requests_per_share': 0,
      'share_breaker_threshold': 0,
      'max_active_shares': 0,
      'share_max_ttl_hours': 0,
      'autosave_max_interval_sec': 30,
      'sync_poll_interval_sec': 60,
      'trash_retention_days': 30,
      'allow_video_upload': allowVideoUpload,
      'share_allow_media': true,
    },
    'backup': {'enabled': false, 'interval_days': 7, 'keep': 3, 'retain_attachments': true},
    'storage_quota_bytes': 0,
    'ranges': <String, Object?>{},
  };

  ResponseBody _error(int status, String code, [Map<String, Object?> details = const {}]) => _json(status, {
    'error': {'code': code, 'message': code, 'details': details},
  });

  Map<String, Object?> _session(ServerAttachment a) {
    final total = a.multipart ? (a.size + partSize - 1) ~/ partSize : 1;
    return {
      'attachment': a.json,
      'upload': {
        'mode': a.multipart ? 'multipart' : 'single',
        'part_size': a.multipart ? partSize : a.size,
        'total_parts': total,
        'completed_parts': a.multipart ? (a.parts.keys.toList()..sort()) : [if (a.body != null) 1],
        'expires_at': now() + 7 * 86400000,
      },
    };
  }

  ResponseBody _attachmentRoute(RequestOptions options, String path, Object? body, List<int>? bytes) {
    if (!attachmentsEnabled) return _error(404, 'attachments_disabled');
    final segments = path.split('/').skip(3).toList(); // attachments|files, id, ...
    final method = options.method;
    if (segments.first == 'files') return _file(options, segments[1], thumb: segments.length > 2);
    if (method == 'POST' && segments.length == 1) return _init((body! as Map).cast<String, Object?>());
    final a = attachments[segments[1]];
    if (a == null) return _error(404, 'not_found');
    if (a.vault && !vaultUnlocked) return _vaultLocked();
    final action = segments.length > 2 ? segments[2] : '';
    switch ((method, action)) {
      case ('GET', 'upload'):
        return _json(200, _session(a));
      case ('PUT', 'body'):
        if (a.multipart) return _error(400, 'invalid_request');
        if (bytes!.length != a.size) return _error(400, 'invalid_request');
        a.body = bytes;
        return ResponseBody.fromString('', 204);
      case ('PUT', 'parts'):
        final n = int.parse(segments[3]);
        if (dropPart == n) {
          dropPart = null;
          throw DioException(
            requestOptions: options,
            type: DioExceptionType.connectionError,
            error: const SocketException('reset'),
          );
        }
        final total = (a.size + partSize - 1) ~/ partSize;
        final expected = n < total ? partSize : a.size - partSize * (total - 1);
        if (n < 1 || n > total || bytes!.length != expected) return _error(400, 'invalid_request');
        a.parts[n] = bytes;
        return ResponseBody.fromString('', 204);
      case ('PUT', 'thumb'):
        if (a.thumbSize == 0 || bytes!.length != a.thumbSize) return _error(400, 'invalid_request');
        a.thumb = bytes;
        return ResponseBody.fromString('', 204);
      case ('POST', 'complete'):
        if (a.committed) return _json(200, a.json);
        if (a.multipart) {
          for (final n in forgetParts) {
            a.parts.remove(n);
          }
          forgetParts = {};
          final total = (a.size + partSize - 1) ~/ partSize;
          final missing = [
            for (var n = 1; n <= total; n++)
              if (!a.parts.containsKey(n)) n,
          ];
          if (missing.isNotEmpty) return _error(409, 'conflict', {'missing_parts': missing});
          a.body = [for (var n = 1; n <= total; n++) ...a.parts[n]!];
        } else if (a.body == null) {
          return _error(409, 'conflict');
        }
        a.json = {
          ...a.json,
          'status': 'committed',
          'has_thumb': a.thumb != null,
          'change_seq': a.vault ? ++vaultSeq : _bump(),
        };
        return _json(200, a.json);
    }
    return _error(404, 'not_found');
  }

  ResponseBody _init(Map<String, Object?> input) {
    final id = input['id'] as String;
    final size = input['size'] as int;
    final kind = input['kind'] as String;
    final vault = input['scope'] == 'vault';
    if (vault) {
      if (!vaultUnlocked) return _vaultLocked();
      // 和真实的服务端一样：私密附件的种类一律是 file，三样密文都要有
      if (kind != 'file' ||
          input['meta_enc'] == null ||
          input['wrapped_dek'] == null ||
          input['nonce_prefix'] == null) {
        return _error(400, 'invalid_request');
      }
    }
    if (size > attachmentMaxBytes) return _error(413, 'too_large', {'max_bytes': attachmentMaxBytes});
    if (!allowVideoUpload && kind == 'video') return _error(403, 'attachment_type_disabled');
    if (attachments[id] case final existing?) {
      if (existing.size != size || existing.json['kind'] != kind) return _error(409, 'conflict');
      return _json(200, _session(existing));
    }
    if (tombstones.containsKey(('attachment', id))) return _error(410, 'gone');
    if (storageFull) return _error(507, 'storage_full');
    final a = ServerAttachment(
      {
        'id': id,
        'kind': kind,
        'status': 'pending',
        'size': size,
        'name': input['name'],
        'mime': input['mime'],
        'width': input['width'],
        'height': input['height'],
        'duration_ms': input['duration_ms'],
        'sha256': input['sha256'],
        'has_thumb': false,
        'created_at': now(),
        'change_seq': 0,
        if (vault) ...{
          'scope': 'vault',
          'meta_enc': input['meta_enc'],
          'wrapped_dek': input['wrapped_dek'],
          'nonce_prefix': input['nonce_prefix'],
        },
      },
      thumbSize: input['thumb_size'] as int? ?? 0,
      multipart: size > singleMax,
    );
    attachments[id] = a;
    return _json(200, _session(a));
  }

  ResponseBody _file(RequestOptions options, String id, {required bool thumb}) {
    final a = attachments[id];
    if (a == null || !a.committed) return _error(404, 'not_found');
    if (a.vault && !vaultUnlocked) return _vaultLocked();
    final data = thumb ? a.thumb : a.body;
    if (data == null) return _error(404, 'not_found');
    final range = options.headers[HttpHeaders.rangeHeader] as String?;
    if (range == null) {
      return ResponseBody.fromBytes(
        data,
        200,
        headers: {
          Headers.contentLengthHeader: ['${data.length}'],
          Headers.contentTypeHeader: [a.vault ? 'application/octet-stream' : a.json['mime'] as String],
        },
      );
    }
    final match = RegExp(r'^bytes=(\d*)-(\d*)$').firstMatch(range)!;
    final start = match.group(1)!.isEmpty ? data.length - int.parse(match.group(2)!) : int.parse(match.group(1)!);
    final end = match.group(1)!.isEmpty || match.group(2)!.isEmpty ? data.length - 1 : int.parse(match.group(2)!);
    if (start >= data.length) return _error(416, 'invalid_request', {'size': data.length});
    final last = end.clamp(start, data.length - 1);
    return ResponseBody.fromBytes(
      data.sublist(start, last + 1),
      206,
      headers: {
        Headers.contentLengthHeader: ['${last + 1 - start}'],
        'content-range': ['bytes $start-$last/${data.length}'],
        Headers.contentTypeHeader: [a.vault ? 'application/octet-stream' : a.json['mime'] as String],
      },
    );
  }

  /// 另一台设备（比如 Web）传了一个私密附件：[data]、[thumb] 是密文，名称、类型在 [metaEnc] 里
  String otherVaultUpload(
    String id,
    List<int> data, {
    required String metaEnc,
    required String wrappedDek,
    required String noncePrefix,
    List<int>? thumb,
  }) {
    attachments[id] =
        ServerAttachment(
            {
              'id': id,
              'scope': 'vault',
              'kind': 'file',
              'status': 'committed',
              'size': data.length,
              'name': '',
              'mime': 'application/octet-stream',
              'width': null,
              'height': null,
              'duration_ms': null,
              'sha256': null,
              'meta_enc': metaEnc,
              'wrapped_dek': wrappedDek,
              'nonce_prefix': noncePrefix,
              'has_thumb': thumb != null,
              'created_at': now(),
              'change_seq': ++vaultSeq,
            },
            thumbSize: thumb?.length ?? 0,
            multipart: false,
          )
          ..body = data
          ..thumb = thumb;
    return id;
  }

  /// 另一台设备（比如 Web）传了一个附件，内容是 [data]
  String otherUpload(
    String id,
    List<int> data, {
    String kind = 'image',
    String mime = 'image/png',
    String name = 'a.png',
    List<int>? thumb,
  }) {
    attachments[id] =
        ServerAttachment(
            {
              'id': id,
              'kind': kind,
              'status': 'committed',
              'size': data.length,
              'name': name,
              'mime': mime,
              'width': null,
              'height': null,
              'duration_ms': null,
              'sha256': null,
              'has_thumb': thumb != null,
              'created_at': now(),
              'change_seq': _bump(),
            },
            thumbSize: thumb?.length ?? 0,
            multipart: false,
          )
          ..body = data
          ..thumb = thumb;
    return id;
  }
}
