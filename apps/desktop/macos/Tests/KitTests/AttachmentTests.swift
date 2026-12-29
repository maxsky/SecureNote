import Foundation
import Network
import SecureNoteCore
import Testing

@testable import SecureNoteKit

@Suite("图片附件的本机缓存")
struct AttachmentCacheTests {
    private let directory = URL.temporaryDirectory.appending(path: "sn-cache-\(UUID())")
    private let key = Data(repeating: 7, count: 32)

    private func cleanUp() { try? FileManager.default.removeItem(at: directory) }

    @Test func storesEncrypted() throws {
        defer { cleanUp() }
        let cache = AttachmentCache(directory: directory, storeKey: key)
        let data = Data("看得见的内容".utf8)
        try cache.save(data, for: "a")
        #expect(cache.load("a") == data)
        #expect(cache.load("b") == nil)
        #expect(try Data(contentsOf: directory.appending(path: "a")).range(of: data) == nil)
        #expect(AttachmentCache(directory: directory, storeKey: Data(repeating: 8, count: 32)).load("a") == nil)
    }

    /// 文件互相换了名字：不能把甲的图当成乙的
    @Test func swappedFilesAreRejected() throws {
        defer { cleanUp() }
        let cache = AttachmentCache(directory: directory, storeKey: key)
        try cache.save(Data("甲".utf8), for: "a")
        try FileManager.default.moveItem(at: directory.appending(path: "a"), to: directory.appending(path: "b"))
        #expect(cache.load("b") == nil)
    }

    @Test func dropsTheOldestWhenFull() throws {
        defer { cleanUp() }
        let cache = AttachmentCache(directory: directory, storeKey: key, limit: 1000)
        for (index, id) in ["a", "b", "c", "d"].enumerated() {
            try cache.save(Data(count: 250), for: id)
            try FileManager.default.setAttributes(
                [.modificationDate: Date(timeIntervalSince1970: Double(index))],
                ofItemAtPath: directory.appending(path: id).path(percentEncoded: false))
        }
        #expect(cache.load("a") == nil)
        #expect(cache.load("b") != nil && cache.load("d") != nil)
        // 比上限的四分之一还大的不存
        try cache.save(Data(count: 251), for: "big")
        #expect(cache.load("big") == nil)
    }
}

@Suite("交给系统打开的文件名")
struct SafeNameTests {
    @Test(arguments: [
        ("报价.pdf", "报价.pdf"), ("../../a.sh", "_.._a.sh"), ("a/b:c\\d.txt", "a_b_c_d.txt"), (".hidden", "hidden"),
        ("", "attachment"), ("..", "attachment"), ("a\nb\u{0}.md", "a_b_.md"),
    ])
    func cleans(_ name: String, _ expected: String) { #expect(MediaStore.safeName(name) == expected) }

    @Test func shortensButKeepsTheExtension() {
        let name = MediaStore.safeName(String(repeating: "长", count: 300) + ".pdf")
        #expect(name.utf8.count <= 255 && name.hasSuffix(".pdf"))
    }
}

@Suite("下载", .serialized)
struct DownloaderTests {
    /// 每个连接回同一段内容，然后关掉
    private func serve(_ reply: String) async throws -> (NWListener, URL) {
        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
        let listener = try NWListener(using: parameters)
        listener.newConnectionHandler = { connection in
            connection.start(queue: .global())
            connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { _, _, _, _ in
                connection.send(
                    content: Data(reply.utf8), contentContext: .finalMessage, completion: .contentProcessed { _ in })
            }
        }
        let port = await withCheckedContinuation { continuation in
            listener.stateUpdateHandler = { state in
                if case .ready = state { continuation.resume(returning: listener.port?.rawValue ?? 0) }
            }
            listener.start(queue: .global())
        }
        return (listener, try #require(URL(string: "http://127.0.0.1:\(port)/")))
    }

    private func download(_ reply: String, follows: Bool = true) async throws -> Data {
        let (listener, url) = try await serve(reply)
        let downloader = Downloader(followsRedirects: follows)
        defer {
            listener.cancel()
            downloader.close()
        }
        return try await downloader.download(URLRequest(url: url), limit: 10)
    }

    /// 关掉之后再用只报错：在失效的会话上建任务，系统会抛接不住的异常
    @Test func closedOnesRefuseWork() async throws {
        let downloader = Downloader(followsRedirects: false)
        downloader.close()
        let url = try #require(URL(string: "http://127.0.0.1:1/"))
        await #expect(throws: CancellationError.self) {
            try await downloader.download(URLRequest(url: url), limit: 1)
        }
        let transport = URLSessionTransport()
        transport.close()
        #expect(throws: TransportError.self) {
            try transport.send(
                request: .init(isPost: false, url: "http://127.0.0.1:1/", headers: [], body: nil, timeoutMs: 1000))
        }
    }

    /// 接口的响应也有上限：刚好的收下，超过的断开、不留在内存里
    @Test(arguments: [("0123456789", true), ("01234567890", false)])
    func apiResponsesAreLimited(_ body: String, _ fits: Bool) async throws {
        let (listener, url) = try await serve("HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n\(body)")
        let transport = URLSessionTransport(maxResponse: 10)
        defer {
            listener.cancel()
            transport.close()
        }
        // 会堵住线程等结果，不能占着测试的线程
        let result = await withCheckedContinuation { continuation in
            DispatchQueue.global().async {
                continuation.resume(
                    returning: Result {
                        try transport.send(
                            request: .init(
                                isPost: false, url: url.absoluteString, headers: [], body: nil, timeoutMs: 5000))
                    })
            }
        }
        switch result {
        case .success(let response): #expect(fits && response.body == Data(body.utf8) && response.status == 200)
        case .failure(let error): #expect(!fits && "\(error)".contains("too large"))
        }
    }

    @Test func takesWhatFits() async throws {
        let data = try await download("HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\n0123456789")
        #expect(data == Data("0123456789".utf8))
    }

    /// 声明的、没声明的都不能超过上限
    @Test(arguments: [
        "HTTP/1.1 200 OK\r\nContent-Length: 11\r\n\r\n01234567890",
        "HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n01234567890",
    ])
    func stopsAtTheLimit(_ reply: String) async {
        await #expect { try await download(reply) } throws: {
            if case Downloader.Failure.tooLarge = $0 { true } else { false }
        }
    }

    /// 带令牌的不跟着跳；外部图片也不跳到 http
    @Test(arguments: [(false, "https://a.example/"), (true, "http://127.0.0.1:1/")])
    func refusesRedirects(_ follows: Bool, _ location: String) async {
        let reply = "HTTP/1.1 302 Found\r\nLocation: \(location)\r\nContent-Length: 0\r\n\r\n"
        await #expect { try await download(reply, follows: follows) } throws: {
            if case Downloader.Failure.status(302) = $0 { true } else { false }
        }
    }
}
