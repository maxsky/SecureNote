// 连接实例和登录（docs/15-mobile-client.md 第 3 节）：
// 1. 用户输入地址，读 /api/v1/meta，检查已认领、版本兼容、编辑器的 schema 版本不高于 App 内置的；
// 2. 输入主密码，本地做 Argon2id 和 HKDF，提交认证值（client: app），拿到会话令牌和设备令牌。
// 人机验证的令牌由界面先拿好（features/connect/turnstile_page.dart），这里只负责带上。
// 只做网络和判断，不碰本地存储：存什么由 instances_controller.dart 决定。
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_store/sn_store.dart' show SyncStatus;

import '../../data/instances/instance_store.dart';
import '../auth/master_password_digest.dart';
import 'compatibility.dart';

/// 本地做密钥派生：主密码、盐（Base64URL）、KDF 参数 → 登录用的认证值（Base64URL）
typedef LoginAuthDeriver = Future<String> Function(String password, String salt, sc.KdfParams kdf);

/// 连不上实例、或者它不能用的原因
enum ProbeFailure {
  /// 地址写得不对
  invalidAddress,

  /// 不是 https（只有本机调试的 localhost、127.0.0.1 可以用 http）
  insecure,

  /// 连不上：断网、域名不对、证书不对、超时
  unreachable,

  /// 有响应，但不是 SecureNote
  notSecureNote,

  /// 前面有 Cloudflare Access，要在「高级」里填服务令牌
  accessRequired,

  /// 填了服务令牌，Access 还是不放行
  accessRejected,

  /// 实例还没有认领：先在浏览器里认领
  unclaimed,

  /// 实例暂时出错（503）
  unavailable,

  /// 实例要求更新的 App：App 的版本低于 min_client_version，或者编辑器的 schema 比 App 内置的新
  appTooOld,

  /// 实例的版本低于 App 要求的最低版本（app_info.dart 的 minServerVersion）：先更新实例
  serverTooOld,

  /// 这个实例已经登记过了
  alreadyAdded,

  /// 地址背后换成了另一个实例（instance_id 对不上）
  instanceChanged,
}

sealed class ProbeOutcome {
  const ProbeOutcome();
}

final class ProbeOk extends ProbeOutcome {
  const ProbeOk(this.origin, this.meta);

  /// 实例的规范地址（输入的地址不是规范地址时已经换过来了）
  final String origin;
  final Meta meta;

  String get instanceId => meta.instanceId!;
}

final class ProbeFailed extends ProbeOutcome {
  const ProbeFailed(this.failure, {this.instanceId});

  final ProbeFailure failure;

  /// [ProbeFailure.alreadyAdded] 时是那个实例的 id
  final String? instanceId;
}

enum LoginFailure {
  wrongPassword,

  /// 实例开着人机验证，没带令牌（主人刚开启）
  turnstileRequired,

  /// 令牌没通过（过期、用过了、域名对不上）
  turnstileFailed,

  /// 服务端问不到 Cloudflare
  turnstileUnavailable,

  /// 失败次数太多，暂时锁定（[LoginFailed.retryAfter]）
  lockedOut,

  /// 今天的密码登录已暂停（匿名写入预算用完，[LoginFailed.retryAfter]）
  loginDisabled,
  rateLimited,

  /// 服务器下发的 KDF 参数低于安全下限，或者 App 不支持
  badKdf,

  /// 登录之后读到的 instance_id 和登记时的不一样
  instanceChanged,

  /// 实例没有登录的接口（unknown_endpoint）：版本比 App 旧。读 meta 时一般已经拦下了
  serverTooOld,
  unclaimed,
  unreachable,
  unavailable,
  unexpected,
}

/// 接口的偏好里和列表有关的几项
LibraryPreferences libraryPreferencesOf(Preferences preferences) => LibraryPreferences(
  folderSort: preferences.folderSort.toJson(),
  noteSort: preferences.noteSort.toJson(),
  defaultNoteFormat: preferences.defaultNoteFormat.toJson(),
  externalMedia: preferences.externalMediaNormal.toJson(),
  externalMediaVault: preferences.externalMediaVault.toJson(),
  // 旧的实例没有这一项：按本地时间
  timeDisplay: preferences.timeDisplay?.toJson() == 'utc' ? 'utc' : 'local',
  // 编辑区底部留白（D46），旧的实例没有：开着、50%
  endSpaceEnabled: preferences.editorEndSpaceEnabled ?? true,
  endSpace: normalizeEndSpace(preferences.editorEndSpace),
);

sealed class LoginOutcome {
  const LoginOutcome();
}

final class LoginOk extends LoginOutcome {
  const LoginOk({
    required this.origin,
    required this.meta,
    required this.sessionToken,
    required this.deviceToken,
    required this.kdf,
    required this.language,
    required this.passwordDigest,
    this.preferences = const LibraryPreferences(),
  });

  final String origin;

  /// 登录之后读的 meta：带着会话，标题是主人自定义的
  final Meta meta;
  final String sessionToken;
  final String? deviceToken;

  /// 这次用的 KDF 参数（JSON）
  final String kdf;

  /// 服务器上的界面语言偏好；读不到时为 null
  final String? language;

  /// 服务器上的排序方式、默认笔记类型；读不到时是默认的
  final LibraryPreferences preferences;

  /// 主密码的摘要，只留在内存里：二级密码不能和它相同（docs/06-crypto-spec.md 第 6 节）
  final MasterPasswordDigest passwordDigest;
}

final class LoginFailed extends LoginOutcome {
  const LoginFailed(this.failure, {this.retryAfter});

  final LoginFailure failure;
  final Duration? retryAfter;
}

/// 把用户输入的地址整理成「协议://主机[:端口]」。没写协议时补 https。整理不了时抛出 [FormatException]，
/// 不是 https 时抛出 [InsecureOriginException]。
String normalizeOrigin(String input) {
  var text = input.trim();
  if (text.isEmpty) throw const FormatException('empty address');
  if (!text.contains('://')) text = 'https://$text';
  final uri = Uri.tryParse(text);
  if (uri == null || uri.host.isEmpty || uri.userInfo.isNotEmpty) throw FormatException('bad address', input);
  final scheme = uri.scheme.toLowerCase();
  final host = uri.host.toLowerCase();
  if (scheme == 'http' && (host == 'localhost' || host == '127.0.0.1')) {
    // 本机调试：adb reverse 把手机上的端口转到电脑上的本地实例
  } else if (scheme != 'https') {
    throw InsecureOriginException(input);
  }
  return Uri(scheme: scheme, host: host, port: uri.hasPort ? uri.port : null).toString();
}

/// 服务端给的规范地址能不能换过去（连接时跟着它走、同步时收到 421 换地址）：要整理得了，而且不能从 https 换成 http。
/// http 只给本机调试的 localhost，原来就是 http 的才能换。不然拿到主密码、改了规范源的人能让 App 把会话令牌
/// 发给手机上监听那个端口的 App（2026-12-08 安全自查）。不能换时返回 null
String? acceptableCanonical(String current, String canonical) {
  final String target;
  try {
    target = normalizeOrigin(canonical);
  } on Exception {
    return null;
  }
  if (target.startsWith('http://') && !current.startsWith('http://')) return null;
  return target;
}

class InsecureOriginException implements Exception {
  const InsecureOriginException(this.input);

  final String input;
}

class ConnectService {
  ConnectService({required this.deriveLoginAuth, required this.bundledEditorSchema, this.adapter});

  final LoginAuthDeriver deriveLoginAuth;

  /// App 内置的编辑器 schema 版本（编辑器离线包的 sn-editor.json）
  final int bundledEditorSchema;

  /// 测试里换成假的
  final HttpClientAdapter? adapter;

  ApiClient _client(String origin, AccessToken? access, {String? token}) =>
      ApiClient(baseUrl: origin, token: token, accessHeaders: access?.headers ?? const {}, adapter: adapter);

  /// 读实例的 meta 并检查能不能用。
  /// [registered] 是已经登记过的实例 id：添加新实例时不能重复；重新登录时传 [expectedId]，对不上就拒绝。
  Future<ProbeOutcome> probe(
    String input, {
    AccessToken? access,
    Set<String> registered = const {},
    String? expectedId,
  }) async {
    final String origin;
    try {
      origin = normalizeOrigin(input);
    } on InsecureOriginException {
      return const ProbeFailed(ProbeFailure.insecure);
    } on FormatException {
      return const ProbeFailed(ProbeFailure.invalidAddress);
    }
    return _probe(origin, access, registered, expectedId, followCanonical: true);
  }

  Future<ProbeOutcome> _probe(
    String origin,
    AccessToken? access,
    Set<String> registered,
    String? expectedId, {
    required bool followCanonical,
  }) async {
    final client = _client(origin, access);
    final Response<String> response;
    try {
      response = await client.dio.get<String>(
        '/api/v1/meta',
        options: Options(
          followRedirects: false,
          validateStatus: (_) => true,
          responseType: ResponseType.plain,
          headers: {'Accept': 'application/json'},
        ),
      );
    } on DioException {
      return const ProbeFailed(ProbeFailure.unreachable);
    } finally {
      client.close();
    }

    final status = response.statusCode ?? 0;
    final body = _decodeJson(response.data);
    if (status >= 300 && status < 400 || ((status == 401 || status == 403) && !_isApiError(body))) {
      final location = response.headers.value('location') ?? '';
      final toAccess =
          status == 401 ||
          status == 403 ||
          location.contains('cloudflareaccess.com') ||
          location.contains('/cdn-cgi/access/');
      if (!toAccess) return const ProbeFailed(ProbeFailure.notSecureNote);
      return ProbeFailed(access == null ? ProbeFailure.accessRequired : ProbeFailure.accessRejected);
    }
    if (status == 503 && _isApiError(body)) return const ProbeFailed(ProbeFailure.unavailable);
    if (status != 200 || body is! Map<String, Object?>) return const ProbeFailed(ProbeFailure.notSecureNote);

    final Meta meta;
    try {
      meta = Meta.fromJson(body);
    } on Object {
      return const ProbeFailed(ProbeFailure.notSecureNote);
    }
    if (!meta.claimed) return const ProbeFailed(ProbeFailure.unclaimed);
    final id = meta.instanceId;
    if (id == null || !instanceIdPattern.hasMatch(id)) return const ProbeFailed(ProbeFailure.notSecureNote);

    // 输入的不是规范地址（比如用 workers.dev 的地址打开了绑了自定义域名的实例）：以后都用规范地址，
    // 服务端对别的地址上的接口请求返回 421。换过去再读一次，确认是同一个实例
    final canonical = meta.canonicalOrigin;
    if (canonical != null && canonical != origin && followCanonical) {
      final target = acceptableCanonical(origin, canonical);
      if (target == null) return const ProbeFailed(ProbeFailure.notSecureNote);
      if (target != origin) {
        final again = await _probe(target, access, registered, expectedId ?? id, followCanonical: false);
        if (again is ProbeFailed && again.failure == ProbeFailure.instanceChanged) {
          return const ProbeFailed(ProbeFailure.notSecureNote);
        }
        return again;
      }
    }

    if (expectedId != null && id != expectedId) return const ProbeFailed(ProbeFailure.instanceChanged);
    if (expectedId == null && registered.contains(id)) {
      return ProbeFailed(ProbeFailure.alreadyAdded, instanceId: id);
    }
    switch (compatibilityOf(meta, bundledEditorSchema: bundledEditorSchema)) {
      case SyncStatus.serverTooOld:
        return const ProbeFailed(ProbeFailure.serverTooOld);
      case SyncStatus.appTooOld:
        return const ProbeFailed(ProbeFailure.appTooOld);
      default:
        break;
    }
    return ProbeOk(origin, meta);
  }

  /// 用主密码登录。[expectedId] 是这个实例的 id：登录之后再读一次 meta 核对
  Future<LoginOutcome> login({
    required String origin,
    required String expectedId,
    required String password,
    required String deviceName,
    AccessToken? access,
    String? deviceToken,
    String? turnstileToken,
  }) async {
    final client = _client(origin, access);
    try {
      final params = await client.call((api) => api.auth.getAuthParams());
      final kdf = sc.KdfParams.fromJson(params.kdf.toJson());
      try {
        kdf.check();
      } on sc.KdfError {
        return const LoginFailed(LoginFailure.badKdf);
      }
      final loginAuth = await deriveLoginAuth(password, params.salt, kdf);
      final grant = await client.call(
        (api) => api.auth.login(
          body: LoginRequest(
            loginAuth: loginAuth,
            deviceName: deviceName,
            client: ClientKind.app,
            turnstileToken: turnstileToken,
            deviceToken: deviceToken,
          ),
        ),
      );
      final token = grant.token;
      if (token == null) return const LoginFailed(LoginFailure.unexpected);
      client.token = token;
      final meta = await client.call((api) => api.instance.getMeta());
      if (meta.instanceId != expectedId) {
        // 登录的已经不是登记的那个实例：刚建的会话不要留在那边
        await _logout(client);
        return const LoginFailed(LoginFailure.instanceChanged);
      }
      String? language;
      var library = const LibraryPreferences();
      try {
        final preferences = await client.call((api) => api.instance.getPreferences());
        language = preferences.language.toJson();
        library = libraryPreferencesOf(preferences);
      } catch (_) {
        // 读不到偏好不影响登录：界面先跟系统的语言，排序用默认的，同步时再读
      }
      return LoginOk(
        origin: origin,
        meta: meta,
        sessionToken: token,
        deviceToken: grant.deviceToken ?? deviceToken,
        kdf: jsonEncode(params.kdf.toJson()),
        language: language,
        preferences: library,
        passwordDigest: MasterPasswordDigest.of(loginAuth: loginAuth, salt: params.salt, kdf: kdf),
      );
    } on ApiException catch (error) {
      return LoginFailed(_loginFailure(error), retryAfter: error.retryAfter);
    } on sc.KdfError {
      return const LoginFailed(LoginFailure.badKdf);
    } on ArgumentError {
      // 下面三种是响应的格式不对（生成的模型解析失败）：当作登录失败，不把异常抛到界面上
      return const LoginFailed(LoginFailure.unexpected);
    } on TypeError {
      return const LoginFailed(LoginFailure.unexpected);
    } on FormatException {
      return const LoginFailed(LoginFailure.unexpected);
    } finally {
      client.close();
    }
  }

  /// 在服务端吊销这台设备的会话（移除实例时）。返回是否成功；会话本来就失效了也算成功
  Future<bool> logout({required String origin, required String token, AccessToken? access}) async {
    final client = _client(origin, access, token: token);
    try {
      return await _logout(client);
    } finally {
      client.close();
    }
  }

  Future<bool> _logout(ApiClient client) async {
    try {
      await client.call((api) => api.auth.logout());
      return true;
    } on ApiException catch (error) {
      return error.kind == ApiFailureKind.unauthenticated;
    }
  }
}

LoginFailure _loginFailure(ApiException error) => switch ((error.kind, error.code)) {
  (ApiFailureKind.network, _) => LoginFailure.unreachable,
  (_, 'invalid_credentials') => LoginFailure.wrongPassword,
  (_, 'turnstile_failed') =>
    error.details['reason'] == 'missing' ? LoginFailure.turnstileRequired : LoginFailure.turnstileFailed,
  (_, 'turnstile_unavailable') => LoginFailure.turnstileUnavailable,
  (_, 'locked_out') => LoginFailure.lockedOut,
  (_, 'login_disabled') => LoginFailure.loginDisabled,
  (_, 'rate_limited') => LoginFailure.rateLimited,
  (_, 'not_found') => LoginFailure.unclaimed,
  (_, 'unknown_endpoint') => LoginFailure.serverTooOld,
  (_, _) when error.status == 503 => LoginFailure.unavailable,
  _ => LoginFailure.unexpected,
};

Object? _decodeJson(String? text) {
  if (text == null || text.isEmpty) return null;
  try {
    return jsonDecode(text);
  } on FormatException {
    return null;
  }
}

bool _isApiError(Object? body) => body is Map && body['error'] is Map && (body['error'] as Map)['code'] is String;
