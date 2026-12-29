// 人机验证的小进程：读标准输入里的请求，开一个窗口装实例的 /app/turnstile（实例前面有 Access 时装请求里给的页面），把结果写到标准输出就退出。
// 页面和消息的约定见 apps/web/app/features/auth/core/useAppTurnstilePage.ts。
import AppKit
import WebKit

struct Request: Decodable {
    let url: URL
    let html: String?
    let title, intro, slow, loadFailed, oldServer, retry, cancel: String
}

guard let request = try? JSONDecoder().decode(Request.self, from: FileHandle.standardInput.readDataToEndOfFile()) else {
    exit(2)
}

// 主程序退了，这个窗口也不留
let parent = DispatchSource.makeProcessSource(identifier: getppid(), eventMask: .exit)
parent.setEventHandler { exit(0) }
parent.resume()

@MainActor
final class Controller: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate,
    WKScriptMessageHandler
{
    private static let channel = "SecureNoteTurnstile"
    /// 等这么久还没通过就给一句提示，页面留着接着等
    private static let slowAfter: TimeInterval = 15

    private let request: Request
    private var window: NSWindow!
    private var webView: WKWebView!
    private var note: NSTextField!
    private var retryButton: NSButton!
    private var spinner: NSProgressIndicator!
    private var slowTimer: Timer?
    private var urlObservation: NSKeyValueObservation?

    init(_ request: Request) {
        self.request = request
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildWindow()
        load()
        NSApp.activate()
        window.makeKeyAndOrderFront(nil)
    }

    private func buildWindow() {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.userContentController.add(self, name: Self.channel)
        // 页面按 App 的写法找 window.SecureNoteTurnstile.postMessage(字符串)；只放进页面本身，不放进小部件的 iframe
        configuration.userContentController.addUserScript(
            WKUserScript(
                source: "window.\(Self.channel) = window.webkit.messageHandlers.\(Self.channel);",
                injectionTime: .atDocumentStart, forMainFrameOnly: true))
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.underPageBackgroundColor = .windowBackgroundColor
        urlObservation = webView.observe(\.url) { [weak self] _, _ in
            MainActor.assumeIsolated { self?.checkPath() }
        }

        note = NSTextField(wrappingLabelWithString: request.intro)
        note.alignment = .center
        note.textColor = .secondaryLabelColor
        note.isSelectable = false
        spinner = NSProgressIndicator()
        spinner.style = .spinning
        spinner.isDisplayedWhenStopped = false
        retryButton = NSButton(title: request.retry, target: self, action: #selector(load))
        retryButton.isHidden = true
        let cancel = NSButton(title: request.cancel, target: self, action: #selector(cancelled))
        cancel.keyEquivalent = "\u{1b}"
        let buttons = NSStackView(views: [cancel, retryButton])

        let stack = NSStackView(views: [note, webView, buttons])
        stack.orientation = .vertical
        stack.spacing = 16
        stack.edgeInsets = NSEdgeInsets(top: 20, left: 20, bottom: 20, right: 20)
        let content = NSView()
        for view in [stack, spinner!] {
            view.translatesAutoresizingMaskIntoConstraints = false
            content.addSubview(view)
        }
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: content.topAnchor),
            stack.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            stack.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            webView.widthAnchor.constraint(equalToConstant: 360),
            webView.heightAnchor.constraint(equalToConstant: 140),
            note.widthAnchor.constraint(equalToConstant: 360),
            spinner.centerXAnchor.constraint(equalTo: webView.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: webView.centerYAnchor),
        ])
        window = NSWindow(
            contentRect: .zero, styleMask: [.titled, .closable], backing: .buffered, defer: false)
        window.title = request.title
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.contentView = content
        window.setContentSize(content.fittingSize)
        window.level = .floating
        window.center()
    }

    @objc private func load() {
        note.stringValue = request.intro
        retryButton.isHidden = true
        webView.isHidden = false
        spinner.startAnimation(nil)
        slowTimer?.invalidate()
        slowTimer = .scheduledTimer(withTimeInterval: Self.slowAfter, repeats: false) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, self.retryButton.isHidden else { return }
                self.note.stringValue = self.request.slow
            }
        }
        if let html = request.html {
            webView.loadHTMLString(html, baseURL: request.url)
            return
        }
        webView.load(URLRequest(url: request.url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20))
    }

    private func fail(_ text: String) {
        slowTimer?.invalidate()
        spinner.stopAnimation(nil)
        note.stringValue = text
        webView.isHidden = true
        retryButton.isHidden = false
    }

    /// 以前的版本不认识这个地址，单页应用会自己回到首页
    private func checkPath() {
        guard let url = webView.url, url.path() != request.url.path() else { return }
        fail(request.oldServer)
    }

    @objc private func cancelled() { finish(nil) }

    func windowWillClose(_ notification: Notification) { finish(nil) }

    private func finish(_ reply: [String: String]?) {
        if let reply, let data = try? JSONEncoder().encode(reply) {
            try? FileHandle.standardOutput.write(contentsOf: data)
        }
        exit(0)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        // 只认实例自己的页面发来的
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == request.url.host(),
            let text = message.body as? String,
            let body = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any]
        else { return }
        switch body["type"] as? String {
        case "token":
            if let token = body["token"] as? String { finish(["type": "token", "token": token]) }
        case "disabled": finish(["type": "disabled"])
        // 小部件报错之后自己会重试，接着等
        case "error" where body["reason"] as? String != "widget": fail(request.loadFailed)
        default: break
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { spinner.stopAnimation(nil) }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        fail(request.loadFailed)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        fail(request.loadFailed)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { fail(request.loadFailed) }

    /// 页面本身不许跳走；小部件的 iframe 随它
    func webView(
        _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
        decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
    ) {
        let isPage = action.targetFrame?.isMainFrame == true
        decisionHandler(!isPage || action.request.url?.path() == request.url.path() ? .allow : .cancel)
    }

    /// 小部件里的「隐私」「帮助」：交给浏览器
    func webView(
        _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = action.request.url, url.scheme == "https" { NSWorkspace.shared.open(url) }
        return nil
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let controller = Controller(request)
app.delegate = controller
app.run()
