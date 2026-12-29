// 画图的小进程：Mermaid 图表和 SwiftMath 画不了的公式，用 WebKit 画好存成 PDF。
//
// 约定（和 Sources/Kit/Drawing/DrawingProcess.swift 两边一致）：标准输入一行一个请求（JSON），标准输出一行一个结果，
// 一次只有一个在画；标准输入关了就退出。页面是编辑器包的 packages/editor/drawing，语言是唯一的命令行参数。
import AppKit
import WebKit

struct Request: Decodable {
    let kind, source: String
    let dark: Bool
    let fontSize: Double
}

struct Reply: Encodable {
    var error: String?
    var detail: String?
    var pdf: Data?
    var width = 0.0
    var height = 0.0
    var baseline = 0.0
}

/// 只提供应用包里那几个文件。别的地址页面的内容安全策略就不让请求
final class PageFiles: NSObject, WKURLSchemeHandler {
    static let scheme = "sn-drawing"
    private let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "woff2": "font/woff2"]

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url, let type = types[url.pathExtension],
            let file = Bundle.main.resourceURL?.appending(path: "page/\(url.lastPathComponent)"),
            let data = try? Data(contentsOf: file),
            let response = HTTPURLResponse(
                url: url, statusCode: 200, httpVersion: nil,
                headerFields: ["Content-Type": type, "Access-Control-Allow-Origin": "*"])
        else { return task.didFailWithError(URLError(.fileDoesNotExist)) }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}
}

@MainActor
final class Drawer: NSObject, WKNavigationDelegate {
    /// 画得再大也没法看，PDF 却会很大
    private static let maxSide = 20_000.0
    private let webView: WKWebView
    private var loaded: CheckedContinuation<Void, Never>?

    init(language: String) {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.setURLSchemeHandler(PageFiles(), forURLScheme: PageFiles.scheme)
        configuration.userContentController.addUserScript(
            WKUserScript(
                source: "document.documentElement.lang = '\(language)'", injectionTime: .atDocumentStart,
                forMainFrameOnly: true))
        webView = WKWebView(frame: NSRect(x: 0, y: 0, width: 1200, height: 900), configuration: configuration)
        super.init()
        webView.navigationDelegate = self
    }

    func load() async {
        await withCheckedContinuation { continuation in
            loaded = continuation
            webView.load(URLRequest(url: URL(string: "\(PageFiles.scheme)://page/index.html")!))
        }
    }

    func draw(_ request: Request) async throws -> Reply {
        let arguments: [String: Any] = [
            "kind": request.kind, "source": request.source, "dark": request.dark, "fontSize": request.fontSize,
        ]
        let value = try await webView.callAsyncJavaScript(
            "return await snDraw({ kind, source, dark, fontSize })", arguments: arguments, contentWorld: .page)
        guard let drawn = value as? [String: Any] else { throw URLError(.cannotParseResponse) }
        if let error = drawn["error"] as? String { return Reply(error: error, detail: drawn["detail"] as? String) }
        let number = { (key: String) in (drawn[key] as? NSNumber)?.doubleValue ?? 0 }
        let rect = CGRect(x: number("x"), y: number("y"), width: number("width"), height: number("height"))
        guard rect.width > 0, rect.height > 0, max(rect.width, rect.height) <= Self.maxSide else {
            throw URLError(.dataLengthExceedsMaximum)
        }
        let configuration = WKPDFConfiguration()
        configuration.rect = rect
        configuration.allowTransparentBackground = true
        let pdf = try await webView.pdf(configuration: configuration)
        return Reply(pdf: pdf, width: rect.width, height: rect.height, baseline: number("baseline"))
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded?.resume()
        loaded = nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { exit(1) }

    /// 只有第一次打开页面，之后哪也不去
    func webView(
        _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
        decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
    ) {
        decisionHandler(
            action.request.url?.absoluteString == "\(PageFiles.scheme)://page/index.html" ? .allow : .cancel)
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let drawer = Drawer(language: CommandLine.arguments.dropFirst().first == "en" ? "en" : "zh-CN")
let requests = AsyncStream<Request?> { stream in
    Thread.detachNewThread {
        while let line = readLine() {
            stream.yield(try? JSONDecoder().decode(Request.self, from: Data(line.utf8)))
        }
        exit(0)
    }
}
Task { @MainActor in
    await drawer.load()
    for await request in requests {
        var reply = Reply(error: "")
        if let request, let drawn = try? await drawer.draw(request) { reply = drawn }
        guard let data = try? JSONEncoder().encode(reply) else { exit(1) }
        FileHandle.standardOutput.write(data + Data("\n".utf8))
    }
}
app.run()
