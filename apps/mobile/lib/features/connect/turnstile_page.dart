// 人机验证（docs/15-mobile-client.md 第 3 节，D37）：实例开了 Turnstile 时，登录前在一个临时的 WebView 里
// 打开实例域名下的小页面 /app/turnstile，令牌经 JavaScript 通道交回来，然后关掉 WebView。
// 服务端要求令牌来自实例自己的域名，所以不能在编辑器的回环页面里做。
// 实例前面有 Cloudflare Access 时不去实例取页面，用 App 自己的一份（turnstile_local_page.dart）。
//
// WebView 按 Cloudflare 对移动端的说明设置：开 JavaScript 和 DOM 存储（webview_flutter 默认开），
// 接受第三方 Cookie（小部件在 challenges.cloudflare.com 的 iframe 里），不改 UA。
// 模拟器上实测（2026-11-30）：Android 17、14 无感通过；Android 8 的 WebView 58 过不了，小部件不出现也不报错。
// 最低系统提到 Android 10 之后，系统 WebView 没更新过的手机照样可能这样，所以等了一会儿还没通过时给出提示，
// WebView 留着（需要点一下的挑战还能接着做）。
import 'dart:async';
import 'dart:convert';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

import '../../core/platform/webview_info.dart';
import '../../l10n/app_localizations.dart';
import 'turnstile_local_page.dart';

/// 小页面的路径（apps/web 的 features/auth/ui/AppTurnstilePage.vue）
const turnstilePath = '/app/turnstile';

/// 页面注入的 JavaScript 通道（和小页面的 APP_TURNSTILE_CHANNEL 一致）
const turnstileChannel = 'SecureNoteTurnstile';

/// 等这么久还没通过，就提示可能的原因
const turnstileSlowAfter = Duration(seconds: 15);

/// 小页面的背景色，和 AppTurnstilePage.vue 里的一致，WebView 加载前后看不出接缝
const _pageLight = Color(0xFFFFFFFF);
const _pageDark = Color(0xFF1C1C1E);

sealed class TurnstileResult {
  const TurnstileResult();
}

/// 通过了，带着令牌去登录
final class TurnstilePassed extends TurnstileResult {
  const TurnstilePassed(this.token);
  final String token;
}

/// 主人刚刚关掉了人机验证：不带令牌登录
final class TurnstileNotNeeded extends TurnstileResult {
  const TurnstileNotNeeded();
}

/// 用户取消了
final class TurnstileCancelled extends TurnstileResult {
  const TurnstileCancelled();
}

/// 打开人机验证的页面，等它给出结果。实例前面有 Access（填了服务令牌）时 [behindAccess] 为真。
Future<TurnstileResult> runTurnstile(
  BuildContext context, {
  required String origin,
  required String siteKey,
  bool behindAccess = false,
}) async {
  final result = await Navigator.of(context).push<TurnstileResult>(
    CupertinoPageRoute(
      fullscreenDialog: true,
      builder: (_) => TurnstilePage(origin: origin, siteKey: siteKey, behindAccess: behindAccess),
    ),
  );
  return result ?? const TurnstileCancelled();
}

/// 小页面发来的消息。认不出的返回 null
TurnstileResult? parseTurnstileMessage(String message, void Function(String reason, String? code) onError) {
  final Object? json;
  try {
    json = jsonDecode(message);
  } on FormatException {
    return null;
  }
  if (json is! Map<String, Object?>) return null;
  switch (json['type']) {
    case 'token':
      final token = json['token'];
      // 服务端只认 1 到 2048 个字符的令牌
      if (token is String && token.isNotEmpty && token.length <= 2048) return TurnstilePassed(token);
    case 'disabled':
      return const TurnstileNotNeeded();
    case 'error':
      onError(json['reason'] as String? ?? '', json['code'] as String?);
  }
  return null;
}

enum _Problem {
  /// 小页面读不到 meta、Cloudflare 的脚本加载不了、页面本身打不开
  loadFailed,

  /// 实例上没有这个小页面（实例的版本早于 M10）
  oldServer,
}

class TurnstilePage extends StatefulWidget {
  const TurnstilePage({super.key, required this.origin, required this.siteKey, this.behindAccess = false});

  final String origin;
  final String siteKey;
  final bool behindAccess;

  @override
  State<TurnstilePage> createState() => _TurnstilePageState();
}

class _TurnstilePageState extends State<TurnstilePage> {
  WebViewController? _controller;
  Timer? _slowTimer;
  bool _slow = false;

  /// 小页面还没加载完：WebView 上面盖一个转圈，不留一大片空白
  bool _loading = true;
  _Problem? _problem;
  String? _webViewVersion;
  bool _done = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _controller ??= _createController();
  }

  @override
  void dispose() {
    _slowTimer?.cancel();
    super.dispose();
  }

  Uri get _pageUri {
    final dark = CupertinoTheme.brightnessOf(context) == Brightness.dark;
    final lang = Localizations.localeOf(context).languageCode == 'zh' ? 'zh' : 'en';
    return Uri.parse('${widget.origin}$turnstilePath')
        .replace(queryParameters: {'theme': dark ? 'dark' : 'light', 'lang': lang});
  }

  WebViewController _createController() {
    final dark = CupertinoTheme.brightnessOf(context) == Brightness.dark;
    final page = _pageUri;
    final controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(dark ? _pageDark : _pageLight)
      ..addJavaScriptChannel(turnstileChannel, onMessageReceived: (message) => _onMessage(message.message))
      ..setNavigationDelegate(
        NavigationDelegate(
          onNavigationRequest: (request) {
            // 小部件自己的 iframe 照常加载；页面本身不许跳走。小部件里的「隐私」「帮助」交给系统浏览器
            if (!request.isMainFrame) return NavigationDecision.navigate;
            final target = Uri.tryParse(request.url);
            if (target != null && _isPage(target, page)) return NavigationDecision.navigate;
            if (target != null && (target.scheme == 'https' || target.scheme == 'http')) {
              launchUrl(target, mode: LaunchMode.externalApplication);
            }
            return NavigationDecision.prevent;
          },
          // 单页应用不认识这个路径时会改地址回到首页（实例还是 M10 之前的版本），这时不会有导航请求，只能看地址变了
          onUrlChange: (change) {
            final url = Uri.tryParse(change.url ?? '');
            if (url != null && url.path != turnstilePath && url.scheme != 'about') _fail(_Problem.oldServer);
          },
          onPageFinished: (_) {
            if (mounted && _loading) setState(() => _loading = false);
          },
          onWebResourceError: (error) {
            if (error.isForMainFrame ?? false) _fail(_Problem.loadFailed);
          },
          onHttpError: (error) {
            final uri = error.request?.uri;
            if (uri != null && _isPage(uri, page)) _fail(_Problem.loadFailed);
          },
        ),
      );
    final platform = controller.platform;
    if (platform is AndroidWebViewController) {
      AndroidWebViewCookieManager(const PlatformWebViewCookieManagerCreationParams())
          .setAcceptThirdPartyCookies(platform, true);
    }
    _load(controller);
    readWebViewInfo().then((info) {
      if (mounted && info != null && !info.supported) setState(() => _webViewVersion = info.versionName);
    }, onError: (_) {});
    return controller;
  }

  bool _isPage(Uri uri, Uri page) =>
      uri.scheme == page.scheme && uri.host == page.host && uri.port == page.port && uri.path == page.path;

  void _load(WebViewController controller) {
    _slowTimer?.cancel();
    _slowTimer = Timer(turnstileSlowAfter, () {
      if (mounted) setState(() => _slow = true);
    });
    if (!widget.behindAccess) {
      controller.loadRequest(_pageUri);
      return;
    }
    final dark = CupertinoTheme.brightnessOf(context) == Brightness.dark;
    controller.loadHtmlString(
      turnstileLocalPage(
        siteKey: widget.siteKey,
        dark: dark,
        language: Localizations.localeOf(context).languageCode,
        background: dark ? '#1c1c1e' : '#ffffff',
        channel: turnstileChannel,
      ),
      baseUrl: _pageUri.toString(),
    );
  }

  void _onMessage(String message) {
    final result = parseTurnstileMessage(message, (reason, code) {
      // 小部件报的错它自己会重试，接着等；页面读不到 meta、脚本加载不了就不会好了
      if (reason == 'meta' || reason == 'script') _fail(_Problem.loadFailed);
    });
    if (result != null) _finish(result);
  }

  void _fail(_Problem problem) {
    if (_done || !mounted || _problem != null) return;
    _slowTimer?.cancel();
    setState(() => _problem = problem);
  }

  void _finish(TurnstileResult result) {
    if (_done || !mounted) return;
    _done = true;
    _slowTimer?.cancel();
    Navigator.of(context).pop(result);
  }

  void _retry() {
    final controller = _controller;
    if (controller == null) return;
    setState(() {
      _problem = null;
      _slow = false;
      _loading = true;
    });
    _load(controller);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final dark = CupertinoTheme.brightnessOf(context) == Brightness.dark;
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final problem = _problem;
    return CupertinoPageScaffold(
      key: const Key('turnstile-page'),
      backgroundColor: dark ? _pageDark : _pageLight,
      navigationBar: CupertinoNavigationBar(
        middle: Text(l10n.turnstileTitle),
        leading: CupertinoButton(
          padding: EdgeInsets.zero,
          onPressed: () => _finish(const TurnstileCancelled()),
          child: Text(l10n.cancel),
        ),
      ),
      child: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 0),
              child: Text(l10n.turnstileIntro, style: TextStyle(fontSize: 15, height: 1.45, color: secondary)),
            ),
            Expanded(
              child: problem == null
                  ? Stack(
                      children: [
                        WebViewWidget(controller: _controller!),
                        if (_loading) const Center(child: CupertinoActivityIndicator(radius: 14)),
                      ],
                    )
                  : _ProblemView(
                      text: switch (problem) {
                        _Problem.loadFailed => l10n.turnstileLoadFailed,
                        _Problem.oldServer => l10n.turnstileOldServer,
                      },
                      onRetry: problem == _Problem.loadFailed ? _retry : null,
                    ),
            ),
            if (_slow && problem == null)
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
                child: Semantics(
                  liveRegion: true,
                  child: Text(
                    _webViewVersion == null ? l10n.turnstileSlow : l10n.turnstileSlowOldWebView(_webViewVersion!),
                    style: TextStyle(fontSize: 14, height: 1.45, color: secondary),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _ProblemView extends StatelessWidget {
  const _ProblemView({required this.text, this.onRetry});

  final String text;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(LucideIcons.shieldAlert, size: 40, color: CupertinoColors.systemOrange.resolveFrom(context)),
            const SizedBox(height: 16),
            Semantics(
              liveRegion: true,
              child: Text(text, textAlign: TextAlign.center, style: const TextStyle(fontSize: 15, height: 1.45)),
            ),
            if (onRetry != null) ...[
              const SizedBox(height: 20),
              CupertinoButton.filled(onPressed: onRetry, child: Text(l10n.turnstileRetry)),
            ],
          ],
        ),
      ),
    );
  }
}
