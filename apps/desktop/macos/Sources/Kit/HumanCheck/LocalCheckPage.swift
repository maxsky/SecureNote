import Foundation

/// 实例前面有 Cloudflare Access 时用的人机验证页面，和 App 的 turnstile_local_page.dart 一样：
/// WebView 只能给第一个请求带上服务令牌，页面随后发的请求会被 Access 拦下，所以不去实例取页面，
/// 用这份 HTML、以实例的地址作为来源。不向实例发请求。
enum LocalCheckPage {
    private struct Options: Encodable {
        let sitekey: String
        let action = "login"
        let theme, language: String
    }

    static func html(siteKey: String, dark: Bool, language: String) throws -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        let options = Options(
            sitekey: siteKey, theme: dark ? "dark" : "light", language: language == "zh" ? "zh-cn" : "en")
        // 站点密钥来自服务端：转义 <，不会提前结束 script
        let json = String(decoding: try encoder.encode(options), as: UTF8.self)
            .replacingOccurrences(of: "<", with: "\\u003c")
        return """
            <!doctype html>
            <html>
            <head>
            <meta charset="utf-8">
            <style>
            html, body { height: 100%; margin: 0; background: \(dark ? "#1c1c1e" : "#ffffff"); }
            body { display: flex; align-items: center; justify-content: center; }
            </style>
            </head>
            <body>
            <div id="widget"></div>
            <script>
            const post = (message) => window.SecureNoteTurnstile.postMessage(JSON.stringify(message));
            const script = document.createElement('script');
            script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
            script.onerror = () => post({ type: 'error', reason: 'script' });
            script.onload = () => {
              if (!window.turnstile) return post({ type: 'error', reason: 'script' });
              window.turnstile.render('#widget', {
                ...\(json),
                callback: (token) => post({ type: 'token', token }),
                'error-callback': (code) => post({ type: 'error', reason: 'widget', code: String(code) }),
              });
            };
            document.head.append(script);
            </script>
            </body>
            </html>
            """
    }
}
