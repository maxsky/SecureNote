// 生成的接口客户端外面包的一层（Android 和以后的 iOS 共用）：
// - 契约里没有声明认证方式，生成的客户端不带认证，这里用拦截器加上会话令牌和 Cloudflare Access 的服务令牌；
// - 把 dio 的异常换成 ApiException，按服务端的错误码（docs/10-api.md 第 1.2 节）分出 App 要分别处理的几种情况。
library;

import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';

import 'generated/secure_note_api.dart';

export 'generated/secure_note_api.dart';

extension SecureNoteApiNames on SecureNoteApi {
  /// 同步的接口。生成器把 `sync` 当作保留字，生成的名字是 `sync2`
  SyncClient get sync => sync2;
}

/// 请求失败的种类。App 按它决定怎么处理，具体的错误码在 [ApiException.code]。
enum ApiFailureKind {
  /// 没有收到响应：断网、超时、域名解析失败、证书不对。
  network,

  /// 调用方取消了请求。
  cancelled,

  /// 401 `unauthenticated`：会话过期、被吊销或密码改了。要重新登录；本地数据和待推送的改动都保留。
  unauthenticated,

  /// 421 `wrong_origin`：用的地址不是实例的规范地址，[ApiException.canonicalOrigin] 是该用的地址。
  wrongOrigin,

  /// 423 `session_locked`：这个会话锁着屏（Web 的锁屏功能），先解锁。
  sessionLocked,

  /// 服务端按约定的格式返回的其它错误，看 [ApiException.code]。
  api,

  /// 收到了响应，但不是服务端约定的错误格式：前面的代理、Cloudflare Access 的登录页、
  /// 不是 SecureNote 的地址等。
  unexpected,
}

class ApiException implements Exception {
  ApiException(
    this.kind, {
    this.status,
    this.code,
    this.message = '',
    this.details = const {},
    this.retryAfter,
    this.cause,
  });

  /// 从 dio 的异常换算。
  factory ApiException.fromDio(DioException error) {
    switch (error.type) {
      case DioExceptionType.cancel:
        return ApiException(ApiFailureKind.cancelled, message: 'cancelled', cause: error);
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
      case DioExceptionType.transformTimeout:
      case DioExceptionType.connectionError:
      case DioExceptionType.badCertificate:
        return ApiException(ApiFailureKind.network, message: error.message ?? '${error.type}', cause: error);
      case DioExceptionType.badResponse:
      case DioExceptionType.unknown:
        break;
    }
    final response = error.response;
    if (response == null) {
      return ApiException(ApiFailureKind.network, message: error.message ?? '${error.error}', cause: error);
    }
    return ApiException.fromResponse(response.statusCode, response.headers, response.data, cause: error);
  }

  /// 从一个出错的响应换算：[data] 是解析过的响应体（流式的响应先读出来、解析好再交给这里）。
  factory ApiException.fromResponse(int? status, Headers headers, Object? data, {Object? cause}) {
    final headerRetry = int.tryParse(headers.value('retry-after') ?? '');
    final body = _errorBody(data);
    if (body == null) {
      return ApiException(
        ApiFailureKind.unexpected,
        status: status,
        message: 'HTTP $status',
        retryAfter: headerRetry == null ? null : Duration(seconds: headerRetry),
        cause: cause,
      );
    }
    final (:code, :message, :details) = body;
    final detailRetry = details['retry_after'];
    final seconds = detailRetry is num ? detailRetry.toInt() : headerRetry;
    final kind = switch ((status, code)) {
      (401, 'unauthenticated') => ApiFailureKind.unauthenticated,
      (421, _) => ApiFailureKind.wrongOrigin,
      (423, 'session_locked') => ApiFailureKind.sessionLocked,
      _ => ApiFailureKind.api,
    };
    return ApiException(
      kind,
      status: status,
      code: code,
      message: message,
      details: details,
      retryAfter: seconds == null ? null : Duration(seconds: seconds),
      cause: cause,
    );
  }

  final ApiFailureKind kind;

  /// HTTP 状态码；没有收到响应时为 null。
  final int? status;

  /// 服务端的错误码（`invalid_credentials`、`cursor_expired` 等）；不是约定的错误格式时为 null。
  final String? code;

  /// 只用于日志和调试，不直接显示给用户。
  final String message;
  final Map<String, Object?> details;

  /// 多久之后再试：错误详情里的 `retry_after`，没有时用响应头 `Retry-After`（所有 503 都带）。
  final Duration? retryAfter;
  final Object? cause;

  /// 421 时实例的规范地址。
  String? get canonicalOrigin => details['canonical_origin'] as String?;

  @override
  String toString() => 'ApiException(${kind.name}, status: $status, code: $code, message: $message)';
}

/// 服务端约定的错误体 `{ error: { code, message, details } }`；不是这种格式时返回 null。
({String code, String message, Map<String, Object?> details})? _errorBody(Object? data) {
  if (data is! Map || data['error'] is! Map) return null;
  final error = data['error'] as Map;
  final code = error['code'];
  if (code is! String) return null;
  final details = error['details'];
  return (
    code: code,
    message: error['message'] is String ? error['message'] as String : '',
    details: details is Map ? details.cast<String, Object?>() : const {},
  );
}

/// 一个实例的接口客户端。会话令牌、Access 服务令牌、地址都可以在用的过程中改：
/// 登录后设 [token]，收到 421 后改 [baseUrl]。
class ApiClient {
  ApiClient({
    required String baseUrl,
    this.token,
    Map<String, String> accessHeaders = const {},
    this.onUnauthenticated,
    HttpClientAdapter? adapter,
    Duration connectTimeout = const Duration(seconds: 10),
    Duration receiveTimeout = const Duration(seconds: 30),
  }) : accessHeaders = Map.of(accessHeaders) {
    dio = Dio(BaseOptions(baseUrl: baseUrl, connectTimeout: connectTimeout, receiveTimeout: receiveTimeout));
    if (adapter != null) dio.httpClientAdapter = adapter;
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          final token = this.token;
          if (token != null) options.headers['Authorization'] = 'Bearer $token';
          options.headers.addAll(this.accessHeaders);
          handler.next(options);
        },
        onError: (error, handler) {
          // 带着会话令牌的请求收到 401：会话失效了。登录接口本身的 401 是 invalid_credentials，不算
          final sentToken = error.requestOptions.headers.containsKey('Authorization');
          if (sentToken && error.response?.statusCode == 401) {
            final failure = ApiException.fromDio(error);
            if (failure.kind == ApiFailureKind.unauthenticated) onUnauthenticated?.call(failure);
          }
          handler.next(error);
        },
      ),
    );
    api = SecureNoteApi(dio);
  }

  late final Dio dio;
  late final SecureNoteApi api;

  /// 当前的会话令牌（`Authorization: Bearer`）。没登录时为 null。
  String? token;

  /// 实例启用了 Cloudflare Access 时的服务令牌（`CF-Access-Client-Id`、`CF-Access-Client-Secret`，
  /// docs/15-mobile-client.md 第 3.1 节）。
  final Map<String, String> accessHeaders;

  /// 带着会话令牌的请求收到 401 `unauthenticated` 时调用：App 据此标记「要重新登录」。
  void Function(ApiException failure)? onUnauthenticated;

  String get baseUrl => dio.options.baseUrl;
  set baseUrl(String value) => dio.options.baseUrl = value;

  /// 服务端要做很久的请求用的接收超时（普通请求是构造时给的 30 秒）。接收超时从请求体交给系统之后才开始算：
  /// - 附件上传的「完成」：服务端要在 R2 里合并全部分片，大文件分片多时可能超过 30 秒；
  /// - 传文件和分片：系统发送缓冲里还没发出去的最后一段，在慢网络上也要时间。
  static const slowReceiveTimeout = Duration(minutes: 5);

  /// 完成一次附件上传（`POST /attachments/{id}/complete`），接收超时是 [slowReceiveTimeout]。请求失败时抛 [ApiException]
  Future<Attachment> completeUpload(String id) => call(
    (api) => api.attachments.completeAttachmentUpload(
      id: id,
      options: Options(receiveTimeout: slowReceiveTimeout),
    ),
  );

  /// 发一个请求，请求失败时抛 [ApiException]（不会抛 dio 的异常）。响应解析出错这类程序错误照常抛出。
  Future<T> call<T>(Future<T> Function(SecureNoteApi api) request) async {
    try {
      return await request(api);
    } on DioException catch (error) {
      throw ApiException.fromDio(error);
    }
  }

  /// 推送变更（`POST /sync/push`），变更直接给 JSON。
  ///
  /// 不用生成的 [Mutation]：它的 toJson 把值为 null 的字段整个去掉，「移到根下」（`folder_id: null`、
  /// `parent_id: null`）就变成了「不改」。推送里「字段出现、值为 null」和「字段没出现」是两回事
  /// （docs/09-sync-protocol.md 第 5 节：更新时只改出现的字段）。请求失败时抛 [ApiException]。
  Future<SyncPush> pushMutations(SyncScope scope, List<Map<String, Object?>> mutations) => call((_) async {
    final response = await dio.post<Map<String, Object?>>(
      '/api/v1/sync/push',
      data: {'scope': scope.toJson(), 'mutations': mutations},
      options: Options(contentType: Headers.jsonContentType, responseType: ResponseType.json),
    );
    return SyncPush.fromJson(response.data!);
  });

  /// 上传文件的一段（`PUT`，边读边发，不整个读进内存）：附件的整个文件、分片、缩略图（docs/11-attachments.md 第 2 节）。
  /// 请求体是 [file] 从 [start] 起的 [length] 个字节，带 `Content-Length`（服务端要核对长度）；
  /// [onProgress] 报告这一段已经发出去的字节数。请求失败时抛 [ApiException]。
  Future<void> putFile(
    String path,
    File file, {
    int start = 0,
    required int length,
    String contentType = 'application/octet-stream',
    void Function(int sent)? onProgress,
    CancelToken? cancelToken,
  }) => putStream(
    path,
    file.openRead(start, start + length),
    length: length,
    contentType: contentType,
    onProgress: onProgress,
    cancelToken: cancelToken,
  );

  /// 同上，请求体是 [data]（正好 [length] 个字节，边产出边发）：缓存里加密存放的附件，边解密边传（M12 阶段 5）
  Future<void> putStream(
    String path,
    Stream<List<int>> data, {
    required int length,
    String contentType = 'application/octet-stream',
    void Function(int sent)? onProgress,
    CancelToken? cancelToken,
  }) => call((_) async {
    await dio.put<void>(
      path,
      data: data,
      options: Options(
        contentType: contentType,
        headers: {Headers.contentLengthHeader: length},
        responseType: ResponseType.plain,
        receiveTimeout: slowReceiveTimeout,
      ),
      onSendProgress: onProgress == null ? null : (sent, _) => onProgress(sent),
      cancelToken: cancelToken,
    );
  });

  /// 下载附件（`GET /files/{id}`，[thumb] 为真时是 `/files/{id}/thumb`）写进 [target]。
  /// 先写到旁边的 `.part` 文件，写完再改名：中途断了不会留下半个文件。请求失败时抛 [ApiException]。
  Future<void> downloadFile(
    String id,
    File target, {
    bool thumb = false,
    void Function(int received, int? total)? onProgress,
    CancelToken? cancelToken,
  }) => _downloadTo(
    _filePath(id, thumb: thumb),
    target,
    onProgress: onProgress,
    cancelToken: cancelToken,
  );

  /// 下载验证码器的一个图标包（`GET /otp/icons/{id}`，几 MB）写进 [target]，同样先写 `.part`。
  /// 不用生成的 getOtpIconPack：它把整个响应收成 `List<int>`，6.5 MB 要占几十 MB 内存。收到的超过 [maxBytes]
  /// （实例给的大小）就断开，抛 code 为 `too_large` 的 [ApiException]。请求失败时抛 [ApiException]
  Future<void> downloadOtpIconPack(String id, File target, {required int maxBytes, CancelToken? cancelToken}) =>
      _downloadTo('/api/v1/otp/icons/${Uri.encodeComponent(id)}', target, maxBytes: maxBytes, cancelToken: cancelToken);

  Future<void> _downloadTo(
    String path,
    File target, {
    void Function(int received, int? total)? onProgress,
    int? maxBytes,
    CancelToken? cancelToken,
  }) async {
    final response = await _openStream(path, cancelToken: cancelToken);
    final total = int.tryParse(response.headers.value(Headers.contentLengthHeader) ?? '');
    final partial = File('${target.path}.part');
    final sink = partial.openWrite();
    var received = 0;
    try {
      await for (final chunk in response.data!.stream) {
        received += chunk.length;
        if (maxBytes != null && received > maxBytes) {
          throw ApiException(ApiFailureKind.unexpected, code: 'too_large', message: 'more than $maxBytes bytes');
        }
        sink.add(chunk);
        onProgress?.call(received, total);
      }
      await sink.close();
    } catch (error) {
      await sink.close().catchError((_) {});
      await partial.delete().catchError((_) => partial);
      throw _streamFailure(error);
    }
    await partial.rename(target.path);
  }

  /// 打开附件的内容，[range] 原样转发（`bytes=a-b`）：视频、音频边下边播时，回环服务把 WebView 要的那一段转给实例；
  /// 下载进缓存时边下边加密（[thumb] 为真时是缩略图）。返回 200 或 206 的响应，内容是流。请求失败时抛 [ApiException]；
  /// 读流的途中断了，流里报 [ApiException]。
  Future<Response<ResponseBody>> openFile(
    String id, {
    bool thumb = false,
    String? range,
    CancelToken? cancelToken,
  }) async => _guarded(
    await _openStream(
      _filePath(id, thumb: thumb),
      range: range,
      cancelToken: cancelToken,
    ),
  );

  /// 打开实例代取的一张外部图片（`GET /external-images`，D50），内容是流，边收边给。不用生成的 getExternalImage：它把整张图
  /// 收成 `List<int>`。请求失败时抛 [ApiException]；读流的途中断了，流里报 [ApiException]
  Future<Response<ResponseBody>> openExternalImage(String url, {CancelToken? cancelToken}) async =>
      _guarded(await _openStream('/api/v1/external-images', query: {'url': url}, cancelToken: cancelToken));

  /// 把流里的错误换成 [ApiException]
  Response<ResponseBody> _guarded(Response<ResponseBody> response) {
    final body = response.data!;
    final stream = body.stream.handleError((Object error) => throw _streamFailure(error));
    response.data = ResponseBody(stream, body.statusCode, headers: body.headers, statusMessage: body.statusMessage);
    return response;
  }

  String _filePath(String id, {bool thumb = false}) =>
      '/api/v1/files/${Uri.encodeComponent(id)}${thumb ? '/thumb' : ''}';

  /// 发一个响应是流的 GET。出错的响应（不是 200、206）读出响应体、按约定的错误格式换成 [ApiException]
  Future<Response<ResponseBody>> _openStream(
    String path, {
    Map<String, Object?>? query,
    String? range,
    CancelToken? cancelToken,
  }) async {
    final Response<ResponseBody> response;
    try {
      response = await dio.get<ResponseBody>(
        path,
        queryParameters: query,
        options: Options(
          responseType: ResponseType.stream,
          headers: {HttpHeaders.rangeHeader: ?range},
          validateStatus: (_) => true,
        ),
        cancelToken: cancelToken,
      );
    } on DioException catch (error) {
      throw ApiException.fromDio(error);
    }
    final status = response.statusCode;
    if (status == 200 || status == 206) return response;
    Object? data;
    try {
      final bytes = await response.data!.stream.fold<List<int>>([], (all, chunk) => all..addAll(chunk));
      data = jsonDecode(utf8.decode(bytes));
    } catch (_) {
      data = null;
    }
    final failure = ApiException.fromResponse(status, response.headers, data);
    // 拦截器只在 dio 报错时看 401，这里的错误响应不经过它
    if (failure.kind == ApiFailureKind.unauthenticated && token != null) onUnauthenticated?.call(failure);
    throw failure;
  }

  ApiException _streamFailure(Object error) => switch (error) {
    final ApiException failure => failure,
    final DioException failure => ApiException.fromDio(failure),
    _ => ApiException(ApiFailureKind.network, message: '$error', cause: error),
  };

  void close() => dio.close(force: true);
}
