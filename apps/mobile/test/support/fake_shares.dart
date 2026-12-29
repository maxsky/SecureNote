// 实例上的分享（部件测试）：meta 里有 shares，创建、列出、撤销分享的几个接口。分享记在 [ShareServer.shares]。
import 'package:dio/dio.dart';

import 'fake_instance.dart';

class ShareServer {
  ShareServer(this.server, {this.maxTtlHours = 2160, this.dailyShareRequests = 1000, this.maxActive = 20}) {
    server.routes['GET $origin/api/v1/meta'] = (request, _) => json(
      200,
      metaJson(capabilities: ['shares'], title: request.headers['Authorization'] == null ? 'SecureNote' : 'My notes'),
    );
    server.routes['GET $origin/api/v1/instance/settings'] = (_, _) => json(
      200,
      instanceSettingsJson(
        limits: {
          'share_max_ttl_hours': maxTtlHours,
          'daily_share_requests': dailyShareRequests,
          'max_active_shares': maxActive,
        },
      ),
    );
    server.routes['GET $origin/api/v1/shares'] = (request, _) {
      final noteId = request.uri.queryParameters['note_id'];
      return json(200, {
        'items': [
          for (final share in shares)
            if (noteId == null || share['note_id'] == noteId) share,
        ],
        'active': shares.length,
        'max_active': maxActive,
      });
    };
    allowCreate(syncNoteId, title: '欢迎');
  }

  final FakeInstance server;
  final int maxTtlHours;
  final int dailyShareRequests;
  final int maxActive;
  final shares = <Map<String, Object?>>[];
  var serial = 0;

  /// 收到的创建请求
  final creates = <Map<String, Object?>>[];

  /// 下一次创建时回的错误（状态码、错误码、详情），用一次就清掉
  ({int status, String code, Map<String, Object?> details})? failNext;

  /// 这篇笔记可以分享（服务器上有）
  void allowCreate(String noteId, {required String title}) {
    server.routes['POST $origin/api/v1/notes/$noteId/shares'] = (_, body) {
      final request = (body! as Map).cast<String, Object?>();
      creates.add(request);
      if (failNext case final fail?) {
        failNext = null;
        return apiError(fail.status, fail.code, details: fail.details);
      }
      final share = add(
        noteId: noteId,
        title: title,
        hours: request['expires_in_hours']! as int,
        password: request['password'] != null,
        maxViews: request['max_views'] as int?,
      );
      return json(200, {'share': share, 'token': 'tok$serial', 'url': '$origin/s/tok$serial'});
    };
  }

  /// 服务器上已有的一个分享
  Map<String, Object?> add({
    required String noteId,
    required String title,
    int hours = 168,
    bool password = false,
    int? maxViews,
    int views = 0,
    bool exhausted = false,
  }) {
    final id = '0192f3a4-0000-7000-8000-${(0x5000 + serial).toRadixString(16).padLeft(12, '0')}';
    // 时间按现在算：这台设备上记着的链接，到期的会被删掉
    final now = DateTime.now().millisecondsSinceEpoch + serial++;
    final share = <String, Object?>{
      'id': id,
      'note_id': noteId,
      'note_title': title,
      'has_password': password,
      'expires_at': now + hours * 3600000,
      'max_views': maxViews,
      'view_count': views,
      'requests_today': views * 2,
      'exhausted': exhausted,
      'created_at': now,
    };
    shares.add(share);
    server.routes['DELETE $origin/api/v1/shares/$id'] = (_, _) {
      shares.removeWhere((s) => s['id'] == id);
      return ResponseBody.fromString('', 204);
    };
    return share;
  }
}
