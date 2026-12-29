import Foundation
import SecureNoteCore

/// 人机验证：在单独的小进程里开 WebView，拿到令牌它就退出，主程序不加载 WebKit。
///
/// 约定（和 Sources/HumanCheck/main.swift 两边一致）：请求是标准输入里的一段 JSON，结果是标准输出里的一段 JSON。
/// 实例前面有 Access 时带上 html：小进程直接装这份页面，不向实例发请求，也用不着服务令牌（LocalCheckPage）。
public enum HumanCheck {
    public enum Outcome: Equatable, Sendable {
        case token(String)
        /// 主人刚关掉了：不带令牌登录
        case disabled
        case cancelled
    }

    struct Request: Encodable {
        let url: String
        let html: String?
        let title, intro, slow, loadFailed, oldServer, retry, cancel: String
    }

    private struct Reply: Decodable {
        let type: String
        let token: String?
    }

    public static func run(
        origin: String, siteKey: String, behindAccess: Bool, dark: Bool, texts: Texts
    ) async throws -> Outcome {
        let html =
            behindAccess ? try LocalCheckPage.html(siteKey: siteKey, dark: dark, language: texts.language) : nil
        let request = Request(
            url: "\(origin)/app/turnstile?theme=\(dark ? "dark" : "light")&lang=\(texts.language)", html: html,
            title: texts.humanCheckTitle, intro: texts.humanCheckIntro, slow: texts.humanCheckSlow,
            loadFailed: texts.humanCheckLoadFailed, oldServer: texts.humanCheckOldServer, retry: texts.retry,
            cancel: texts.cancel)
        let helper = Bundle.main.bundleURL.appending(path: "Contents/Helpers/HumanCheck.app/Contents/MacOS/HumanCheck")
        let output = try await launch(helper, input: JSONEncoder().encode(request))
        return outcome(output)
    }

    /// 窗口被关掉、进程崩了时没有输出，都算取消。令牌只认合理的长度
    static func outcome(_ output: Data) -> Outcome {
        guard let reply = try? JSONDecoder().decode(Reply.self, from: output) else { return .cancelled }
        switch (reply.type, reply.token) {
        case ("token", let token?) where (1...2048).contains(token.utf8.count): return .token(token)
        case ("disabled", _): return .disabled
        default: return .cancelled
        }
    }

    private static func launch(_ executable: URL, input: Data) async throws -> Data {
        let process = Process()
        let stdin = Pipe()
        let stdout = Pipe()
        process.executableURL = executable
        process.standardInput = stdin
        process.standardOutput = stdout
        try process.run()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                DispatchQueue.global(qos: .userInitiated).async {
                    continuation.resume(
                        with: Result {
                            try stdin.fileHandleForWriting.write(contentsOf: input)
                            try stdin.fileHandleForWriting.close()
                            let output = try stdout.fileHandleForReading.readToEnd() ?? Data()
                            process.waitUntilExit()
                            return output
                        })
                }
            }
        } onCancel: {
            process.terminate()
        }
    }
}
