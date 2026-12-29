// 本地回环服务：编辑页和附件都从这里提供（docs/15-mobile-client.md 第 5.4 节）。
// - 只监听 127.0.0.1 的随机端口；路径的第一段是每次启动随机生成的令牌（32 字节），不对的一律 404。
// - 只接受 GET 和 HEAD；Host 必须是 127.0.0.1:<端口>，挡住借浏览器发过来的请求（DNS 重绑定之类）。
// - 编辑页带内容安全策略（清单里的那份），用响应头下发。
// - 附件在 /<令牌>/a/<id>，缩略图（视频的封面）在 /<令牌>/t/<id>。支持单段 Range；响应一律 Cache-Control: no-store，
//   WebView 不把它们写进自己的磁盘缓存（第 5.4 节）。附件从哪里来由外面给（[AttachmentResolver]：缓存、下载、转发；
//   私密附件按请求的范围现解密，见 domain/attachments/vault_attachments.dart）。
// - 普通笔记里「安全加载」的外部图片在 /<令牌>/x/?url=<编码后的原地址>（D50）：由外面带会话向实例要（[ExternalImageResolver]，
//   domain/attachments/external_images.dart），边收边给；给不出来的一律 404。地址里可能带着令牌，不写进日志。
// - stop()：关掉监听和所有连接，旧地址立刻连不上，令牌作废。私密笔记本上锁时停掉再起一次（换端口和令牌）。
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

typedef AssetLoader = Future<Uint8List?> Function(String path);

/// 一个附件的明文
abstract class AttachmentSource {
  int get size;
  String get mime;

  /// 明文的 [start, end)，分段产出
  Stream<Uint8List> read(int start, int end);
}

/// 附件 [id] 的内容（[thumb] 为真时是缩略图）。没有、取不到时返回 null（404）
typedef AttachmentResolver = Future<AttachmentSource?> Function(String id, {bool thumb});

/// 实例代取的一张外部图片。[size] 不一定知道。[stream] 被取消时（WebView 放弃了）由它关掉到实例的连接
class ExternalImage {
  const ExternalImage({required this.mime, required this.stream, this.size});

  final String mime;
  final int? size;
  final Stream<Uint8List> stream;
}

/// 地址是 [url] 的外部图片。不给、取不到时返回 null（404）
typedef ExternalImageResolver = Future<ExternalImage?> Function(String url);

/// 代取来的图片带的内容安全策略，和实例的一样：直接打开时，SVG 里的脚本跑不起来
const externalImageCsp = "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'";

/// 磁盘上的普通附件（缓存里的明文文件）
class FileAttachment implements AttachmentSource {
  FileAttachment(this.file, this.mime) : size = file.lengthSync();

  final File file;
  @override
  final String mime;
  @override
  final int size;

  @override
  Stream<Uint8List> read(int start, int end) async* {
    final raf = await file.open();
    try {
      await raf.setPosition(start);
      var left = end - start;
      while (left > 0) {
        final bytes = await raf.read(min(left, 256 * 1024));
        if (bytes.isEmpty) break;
        left -= bytes.length;
        yield bytes;
      }
    } finally {
      await raf.close();
    }
  }
}

/// 内存里的一小段内容（私密附件解密后的缩略图）
class MemoryAttachment implements AttachmentSource {
  MemoryAttachment(this.bytes, this.mime);

  final Uint8List bytes;
  @override
  final String mime;
  @override
  int get size => bytes.length;

  @override
  Stream<Uint8List> read(int start, int end) async* {
    yield Uint8List.sublistView(bytes, start, end);
  }
}

const _mimeByExtension = {
  'html': 'text/html; charset=utf-8',
  'js': 'text/javascript; charset=utf-8',
  'css': 'text/css; charset=utf-8',
  'json': 'application/json',
  'woff2': 'font/woff2',
  'svg': 'image/svg+xml',
  'png': 'image/png',
};

class LoopbackServer {
  LoopbackServer({required this.assets, required this.csp, this.attachments, this.externalImages, this.onRequest});

  /// 读离线包里的文件（`assets/editor/` 下的相对路径）
  final AssetLoader assets;

  /// 编辑页的内容安全策略（清单 sn-editor.json 里的）
  final String csp;
  AttachmentResolver? attachments;
  ExternalImageResolver? externalImages;

  /// 每个请求一行（令牌已经换成 `<token>`，只有路径、没有参数），调试和测试用
  final void Function(String line)? onRequest;

  final _assetCache = <String, Uint8List>{};
  HttpServer? _server;
  String _token = '';
  int _port = 0;

  bool get running => _server != null;
  int get port => _port;
  String get origin => 'http://127.0.0.1:$_port';
  String get base => '$origin/$_token';

  /// 编辑页的地址。语言和主题写在地址里：编辑器在模块加载时读一次 `<html lang>`
  Uri appUri({required String lang, required String theme}) =>
      Uri.parse('$base/app/index.html?lang=${Uri.encodeQueryComponent(lang)}&theme=$theme');

  /// 这个地址是不是本次会话的编辑页
  bool isAppUrl(String url) => running && url.startsWith('$base/app/');

  Future<void> start() async {
    if (running) return;
    final random = Random.secure();
    _token = base64Url.encode(List<int>.generate(32, (_) => random.nextInt(256))).replaceAll('=', '');
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.autoCompress = false;
    server.idleTimeout = const Duration(seconds: 30);
    server.defaultResponseHeaders.clear();
    _port = server.port;
    _server = server;
    server.listen((request) => unawaited(_handle(request)), onError: (_) {});
  }

  /// 关掉监听和所有连接（包括播放器还开着的长连接）
  Future<void> stop() async {
    final server = _server;
    _server = null;
    _token = '';
    _assetCache.clear();
    await server?.close(force: true);
  }

  static bool _sameToken(String a, String b) {
    if (a.isEmpty || a.length != b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) {
      diff |= a.codeUnitAt(i) ^ b.codeUnitAt(i);
    }
    return diff == 0;
  }

  String _redact(String path) => _token.isEmpty ? path : path.replaceAll(_token, '<token>');

  void _log(HttpRequest request, String result) =>
      onRequest?.call('${request.method} ${_redact(request.uri.path)} -> $result');

  Future<void> _status(HttpRequest request, int code) async {
    _log(request, '$code');
    request.response.statusCode = code;
    request.response.contentLength = 0;
    await request.response.close();
  }

  Future<void> _handle(HttpRequest request) async {
    try {
      if (request.headers.value(HttpHeaders.hostHeader) != '127.0.0.1:$_port') {
        return await _status(request, HttpStatus.misdirectedRequest);
      }
      if (request.method != 'GET' && request.method != 'HEAD') {
        return await _status(request, HttpStatus.methodNotAllowed);
      }
      final segments = request.uri.pathSegments;
      if (segments.length < 2 || !_sameToken(segments[0], _token)) return await _status(request, HttpStatus.notFound);
      final rest = segments.sublist(2);
      // Dart 解析地址时已经去掉了 . 和 ..（含 %2e%2e 的写法）；%2F 解码后会留在一段里，一并拒绝
      if (rest.any((s) => s == '.' || s == '..' || s.contains('/') || s.contains('\\'))) {
        return await _status(request, HttpStatus.notFound);
      }
      if (segments[1] == 'app') {
        return await _serveAsset(request, rest.isEmpty || rest.last.isEmpty ? 'index.html' : rest.join('/'));
      }
      if (segments[1] == 'a' && rest.length == 1) return await _serveAttachment(request, rest.single);
      if (segments[1] == 't' && rest.length == 1) return await _serveAttachment(request, rest.single, thumb: true);
      // 末尾的斜杠解析成一个空段
      if (segments[1] == 'x' && rest.join().isEmpty && rest.length <= 1) return await _serveExternalImage(request);
      return await _status(request, HttpStatus.notFound);
    } catch (_) {
      try {
        request.response.statusCode = HttpStatus.internalServerError;
        await request.response.close();
      } catch (_) {}
    }
  }

  Future<void> _serveAsset(HttpRequest request, String path) async {
    final extension = path.split('.').last;
    if (!_mimeByExtension.containsKey(extension)) return _status(request, HttpStatus.notFound);
    final bytes = _assetCache[path] ??= await assets(path) ?? Uint8List(0);
    if (bytes.isEmpty) return _status(request, HttpStatus.notFound);
    final response = request.response;
    final page = path == 'index.html';
    response.statusCode = HttpStatus.ok;
    response.headers
      ..set(HttpHeaders.contentTypeHeader, _mimeByExtension[extension]!)
      ..set('x-content-type-options', 'nosniff')
      // 其余文件的名字带哈希，内容不会变；端口和令牌每次启动都换，WebView 的缓存反正也命中不了下次的
      ..set(HttpHeaders.cacheControlHeader, page ? 'no-store' : 'max-age=31536000, immutable');
    if (page) {
      response.headers
        ..set('content-security-policy', csp)
        ..set('referrer-policy', 'no-referrer');
    }
    response.contentLength = bytes.length;
    _log(request, '200 ${bytes.length}');
    if (request.method == 'GET') response.add(bytes);
    await response.close();
  }

  Future<void> _serveAttachment(HttpRequest request, String id, {bool thumb = false}) async {
    final source = await attachments?.call(id, thumb: thumb);
    if (source == null) return _status(request, HttpStatus.notFound);
    final size = source.size;
    var start = 0;
    var end = size;
    var partial = false;
    final range = request.headers.value(HttpHeaders.rangeHeader);
    // 只认单段的 bytes=a-b、bytes=a-、bytes=-n；别的写法（含多段）按没有 Range 处理，返回整个文件
    final match = range == null ? null : RegExp(r'^bytes=(\d*)-(\d*)$').firstMatch(range.trim());
    if (match != null && (match[1]!.isNotEmpty || match[2]!.isNotEmpty)) {
      if (match[1]!.isEmpty) {
        start = max(0, size - int.parse(match[2]!));
      } else {
        start = int.parse(match[1]!);
        if (match[2]!.isNotEmpty) end = min(int.parse(match[2]!) + 1, size);
      }
      if (start >= size || start >= end) {
        _log(request, '416');
        request.response.statusCode = HttpStatus.requestedRangeNotSatisfiable;
        request.response.headers.set(HttpHeaders.contentRangeHeader, 'bytes */$size');
        request.response.contentLength = 0;
        return request.response.close();
      }
      partial = true;
    }
    final response = request.response;
    response.statusCode = partial ? HttpStatus.partialContent : HttpStatus.ok;
    response.headers
      ..set(HttpHeaders.contentTypeHeader, source.mime)
      ..set(HttpHeaders.acceptRangesHeader, 'bytes')
      ..set('x-content-type-options', 'nosniff')
      ..set(HttpHeaders.cacheControlHeader, 'no-store');
    if (partial) response.headers.set(HttpHeaders.contentRangeHeader, 'bytes $start-${end - 1}/$size');
    response.contentLength = end - start;
    _log(request, '${response.statusCode} $start-${end - 1}/$size');
    if (request.method == 'HEAD') return response.close();
    try {
      await response.addStream(source.read(start, end));
      await response.close();
    } catch (_) {
      // 客户端中途断开：拖动进度条时播放器会放弃旧的请求
    }
  }

  Future<void> _serveExternalImage(HttpRequest request) async {
    // 只给 <img> 用：HEAD 也要实例去取一趟，不接
    if (request.method != 'GET') return _status(request, HttpStatus.methodNotAllowed);
    final url = request.uri.queryParameters['url'] ?? '';
    final image = url.isEmpty ? null : await externalImages?.call(url);
    if (image == null) return _status(request, HttpStatus.notFound);
    final response = request.response;
    response.statusCode = HttpStatus.ok;
    response.headers
      ..set(HttpHeaders.contentTypeHeader, image.mime)
      ..set('x-content-type-options', 'nosniff')
      ..set('content-security-policy', externalImageCsp)
      ..set(HttpHeaders.cacheControlHeader, 'no-store');
    // 不知道多大时是 -1：分块传
    response.contentLength = image.size ?? -1;
    _log(request, '200 ${image.size ?? '?'}');
    try {
      await response.addStream(image.stream);
      await response.close();
    } catch (_) {
      // WebView 放弃了（滚走、换了一篇），或者实例那边断了：连接随之断开，WebView 不会把半张图当成完整的
    }
  }
}
