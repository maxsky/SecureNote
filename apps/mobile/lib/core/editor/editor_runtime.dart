// 预先建好、一直复用的编辑页 WebView（docs/15-mobile-client.md 第 5 节）：回环服务、WebView、桥一起创建，
// 页面在后台加载好，打开笔记时只发 setDocument。编辑和阅读共用这一个。
//
// 同一个 WebView 同一时刻只能显示在一个页面上：页面先 [EditorRuntime.hold] 占住，再放 [EditorRuntime.buildView]；
// 前一个页面看到被别人占了就换成占位（它正在退场，或者被盖住了）。
//
// 私密笔记本里的笔记（M11 阶段 6）也用这一个：占住时说明是私密的（[EditorRuntime.hold] 的 vault），回环服务就只给私密附件
// （两边各管各的，和 Web 一样），也不向实例代取外部图片（D50）。显示过私密笔记的，上锁时（第 5.4、6.2 节）先 [EditorRuntime.scrub]：换空白页、清 WebView 的
// 缓存和网页存储、回环服务停掉再起（换端口和令牌，旧地址都作废），再 [EditorRuntime.reload] 编辑页。
//
// 测试里没有 WebView：[EditorRuntime] 是个接口，部件测试换成假的。
import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

import '../editor_bundle.dart';
import 'editor_bridge.dart';
import 'loopback_server.dart';

/// 编辑页要的附件（[id] 的内容，[thumb] 为真时是缩略图）。[vault] 为真时是私密笔记本里的笔记在要：只给私密附件；
/// 为假时只给普通附件。没有、取不到时返回 null（404）
typedef NoteAttachmentResolver = Future<AttachmentSource?> Function(String id, {bool thumb, bool vault});

/// 编辑页要的外部图片（「安全加载」，D50）。[vault] 为真时是私密笔记本里的笔记在要：一律不给，也不发请求
typedef NoteExternalImageResolver = Future<ExternalImage?> Function(String url, {bool vault});

abstract class EditorRuntime {
  EditorManifest get manifest;

  /// 网页发来的通知（dirty、selection、externalMedia……）
  Stream<BridgeEvent> get events;

  Future<Object?> request(
    String type, [
    Map<String, Object?> payload = const {},
    Duration timeout = const Duration(seconds: 20),
  ]);

  /// 显示 WebView 的部件。同一时刻只能放在一个地方（先 [hold]）
  Widget buildView();

  /// 主题（`light` / `dark`）、外部媒体的加载策略（`always` / `click` / `proxy` / `never`）、实例是否启用了附件、
  /// 编辑区底部留白（[endSpace]：占可见高度的百分比，0 是关掉，D46）。只发有变化的
  Future<void> configure({String? theme, String? externalMedia, bool? attachments, int? endSpace});

  /// 正在显示 WebView 的页面
  final holder = ValueNotifier<Object?>(null);

  /// 占着的是私密笔记本里的笔记
  bool get showingVault => _showingVault;
  bool _showingVault = false;

  /// 上次清理之后显示过私密笔记：上锁时要 [scrub]
  bool vaultShown = false;

  /// 占住 WebView。[vault]：这一页是私密笔记本里的笔记
  void hold(Object owner, {bool vault = false}) {
    _showingVault = vault;
    if (vault) vaultShown = true;
    holder.value = owner;
  }

  void release(Object owner) {
    if (holder.value == owner) holder.value = null;
  }

  /// 私密笔记本上锁时：换空白页，清 WebView 的缓存和网页存储，回环服务停掉再起（换端口和令牌）。之后要 [reload]
  Future<void> scrub();

  /// 重新加载编辑页（[scrub] 之后），加载好、初始化完才返回
  Future<void> reload();

  Future<void> dispose();
}

/// 打开链接：交给系统浏览器（或邮件 App）。只认 http、https、mailto（和编辑器包的规则一样）
Future<void> openExternalLink(String href) async {
  final uri = Uri.tryParse(href.trim());
  if (uri == null || !const {'http', 'https', 'mailto'}.contains(uri.scheme.toLowerCase())) return;
  try {
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  } catch (_) {}
}

Future<Uint8List?> _loadAsset(String path) async {
  try {
    final data = await rootBundle.load('assets/editor/$path');
    return data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes);
  } catch (_) {
    return null;
  }
}

class WebEditorRuntime extends EditorRuntime {
  WebEditorRuntime._(this.manifest, this.server, this.controller, this._lang, this._theme)
    : bridge = EditorBridge(controller.runJavaScript);

  @override
  final EditorManifest manifest;
  final LoopbackServer server;
  final WebViewController controller;
  final EditorBridge bridge;
  final String _lang;
  String _theme;
  String _externalMedia = 'click';
  bool _attachments = true;

  /// 编辑区底部留白的百分比（0 是关掉）。笔记页打开时按偏好设
  int _endSpace = 0;
  StreamSubscription<BridgeEvent>? _logs;

  /// ready 里的信息：桥协议版本、schema 版本、userAgent、有没有 EditContext、加载耗时
  Map<String, Object?> readyInfo = const {};

  /// 建好并加载编辑页。[lang] 是界面语言（zh-CN / en），[theme] 是 light / dark
  /// [attachments]：笔记里的附件从哪里取（缓存、下载、转发给实例，私密的现解密），回环服务的 /a/、/t/ 用它
  /// [externalImages]：「安全加载」的外部图片从哪里取（实例代取），回环服务的 /x/ 用它
  static Future<WebEditorRuntime> create({
    NoteAttachmentResolver? attachments,
    NoteExternalImageResolver? externalImages,
    required EditorManifest manifest,
    required String lang,
    required String theme,
  }) async {
    final server = LoopbackServer(assets: _loadAsset, csp: manifest.csp);
    await server.start();
    final runtime = WebEditorRuntime._(manifest, server, WebViewController(), lang, theme);
    if (attachments != null) {
      // 按占着 WebView 的页面属于哪一边取
      server.attachments = (id, {thumb = false}) => attachments(id, thumb: thumb, vault: runtime.showingVault);
    }
    if (externalImages != null) {
      server.externalImages = (url) => externalImages(url, vault: runtime.showingVault);
    }
    try {
      await runtime._setUp();
      await runtime._load();
    } catch (_) {
      await runtime.dispose();
      rethrow;
    }
    return runtime;
  }

  void _log(String message) {
    if (kDebugMode) debugPrint('[editor] $message');
  }

  Future<void> _setUp() async {
    await controller.setJavaScriptMode(JavaScriptMode.unrestricted);
    await controller.setBackgroundColor(_theme == 'dark' ? const Color(0xFF0D1117) : const Color(0xFFFFFFFF));
    await controller.setNavigationDelegate(
      NavigationDelegate(
        // 只允许本次会话的编辑页和空白页（第 5.5 节）。链接由编辑器经 openLink 交给 App
        onNavigationRequest: (request) {
          final url = request.url;
          if (server.isAppUrl(url) || url == 'about:blank') return NavigationDecision.navigate;
          _log('blocked navigation ${url.length > 80 ? url.substring(0, 80) : url}');
          return NavigationDecision.prevent;
        },
        onWebResourceError: (error) => _log('resource error ${error.errorCode} ${error.description}'),
        onHttpError: (error) => _log('http error ${error.response?.statusCode} ${error.request?.uri.path ?? ''}'),
      ),
    );
    await controller.addJavaScriptChannel('SnBridge', onMessageReceived: (message) => bridge.receive(message.message));
    final platform = controller.platform;
    if (platform is AndroidWebViewController) {
      await AndroidWebViewController.enableDebugging(kDebugMode);
      await platform.setMediaPlaybackRequiresUserGesture(false);
      await platform.setOnPlatformPermissionRequest((request) => request.deny());
      await platform.setAllowFileAccess(false);
      await platform.setAllowContentAccess(false);
      await platform.setGeolocationEnabled(false);
      await platform.setOnConsoleMessage((message) => _log('console ${message.level.name}: ${message.message}'));
    }
    // App 启动时清一次 WebView 的缓存和网页存储：上次可能在私密笔记开着时被系统结束，来不及清（第 5.4 节）
    await controller.clearCache();
    await controller.clearLocalStorage();
    _logs = bridge.events.listen((event) {
      switch (event.type) {
        case 'openLink':
          unawaited(openExternalLink(event.map['href'] as String? ?? ''));
        case 'jsError' || 'cspViolation' || 'fatal' || 'error':
          _log('${event.type} ${event.payload}');
      }
    });
  }

  Future<void> _load() async {
    bridge.reset();
    await controller.loadRequest(server.appUri(lang: _lang, theme: _theme));
    readyInfo = await bridge.ready.timeout(const Duration(seconds: 30));
    await bridge.request('init', {
      'theme': _theme,
      'attachments': _attachments,
      'externalMedia': _externalMedia,
      'endSpace': _endSpace / 100,
    });
  }

  @override
  Stream<BridgeEvent> get events => bridge.events;

  @override
  Future<Object?> request(
    String type, [
    Map<String, Object?> payload = const {},
    Duration timeout = const Duration(seconds: 20),
  ]) => bridge.request(type, payload, timeout);

  @override
  Widget buildView() => WebViewWidget(controller: controller);

  @override
  Future<void> configure({String? theme, String? externalMedia, bool? attachments, int? endSpace}) async {
    final changes = <String, Object?>{
      if (theme != null && theme != _theme) 'theme': theme,
      if (externalMedia != null && externalMedia != _externalMedia) 'externalMedia': externalMedia,
      if (attachments != null && attachments != _attachments) 'attachments': attachments,
      // 编辑页要的是 0 到 1 之间的比例（--sn-end-space），0 是不留
      if (endSpace != null && endSpace != _endSpace) 'endSpace': endSpace / 100,
    };
    if (changes.isEmpty) return;
    _theme = theme ?? _theme;
    _externalMedia = externalMedia ?? _externalMedia;
    _attachments = attachments ?? _attachments;
    _endSpace = endSpace ?? _endSpace;
    if (changes.containsKey('theme')) {
      await controller.setBackgroundColor(_theme == 'dark' ? const Color(0xFF0D1117) : const Color(0xFFFFFFFF));
    }
    await bridge.request('init', changes);
  }

  @override
  Future<void> scrub() async {
    bridge.reset();
    try {
      await controller.loadRequest(Uri.parse('about:blank'));
    } catch (_) {}
    await controller.clearCache();
    await controller.clearLocalStorage();
    await server.stop();
    await server.start();
    vaultShown = false;
  }

  @override
  Future<void> reload() => _load();

  @override
  Future<void> dispose() async {
    await _logs?.cancel();
    bridge.dispose();
    try {
      await controller.loadRequest(Uri.parse('about:blank'));
      await controller.clearCache();
    } catch (_) {}
    await server.stop();
  }
}
