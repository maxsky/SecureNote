// 实例前面有 Cloudflare Access 时用的人机验证页面（docs/15-mobile-client.md 第 3.3 节）。
//
// WebView 只能给第一个请求带上服务令牌的请求头，页面自己随后发的请求（脚本、/api/v1/meta）带不上，会被 Access 拦下，
// 所以不去实例那里取小页面：App 自己给出同样内容的 HTML，以实例的地址作为来源（loadHtmlString 的 baseUrl）。
// 小部件看到的主机名还是实例的，服务端的核对照样过；整个过程不向实例发请求，服务令牌也不交给 WebView。
import 'dart:convert';

/// 发给 App 的消息、小部件的选项和 Web 的小页面一致（apps/web 的 useAppTurnstilePage.ts、turnstile.ts）。
/// [background] 是 CSS 颜色，[channel] 是注入的 JavaScript 通道的名字
String turnstileLocalPage({
  required String siteKey,
  required bool dark,
  required String language,
  required String background,
  required String channel,
}) {
  // 站点密钥来自服务端：编成 JSON 再放进脚本，并转义 <，不会提前结束 script
  String js(Object value) => jsonEncode(value).replaceAll('<', r'\u003c');
  final options = js({
    'sitekey': siteKey,
    'action': 'login',
    'theme': dark ? 'dark' : 'light',
    'language': language == 'zh' ? 'zh-cn' : 'en',
  });
  return '''
<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html, body { height: 100%; margin: 0; background: $background; }
body { display: flex; align-items: center; justify-content: center; }
</style>
</head>
<body>
<div id="widget"></div>
<script>
const post = (message) => window[${js(channel)}].postMessage(JSON.stringify(message));
const script = document.createElement('script');
script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
script.onerror = () => post({ type: 'error', reason: 'script' });
script.onload = () => {
  if (!window.turnstile) return post({ type: 'error', reason: 'script' });
  window.turnstile.render('#widget', {
    ...$options,
    callback: (token) => post({ type: 'token', token }),
    'error-callback': (code) => post({ type: 'error', reason: 'widget', code: String(code) }),
  });
};
document.head.append(script);
</script>
</body>
</html>
''';
}
