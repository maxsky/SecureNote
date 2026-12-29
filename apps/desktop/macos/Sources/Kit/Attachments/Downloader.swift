import Foundation

/// 下载图片和文件。边收边数，超过上限就停，不让对方撑爆内存或磁盘；不存 cookie、不写缓存
final class Downloader: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    enum Failure: Error {
        case status(Int), tooLarge, network
    }

    /// 收到的内容放哪
    enum Target {
        case memory
        case file(URL)
    }

    private final class Job {
        let target: FileHandle?
        let limit: Int64
        let continuation: CheckedContinuation<Data, Error>
        var data = Data()
        var received: Int64 = 0
        var failure: Failure?

        init(target: FileHandle?, limit: Int64, continuation: CheckedContinuation<Data, Error>) {
            self.target = target
            self.limit = limit
            self.continuation = continuation
        }
    }

    /// 带着会话令牌的不跟随重定向；外部图片的可以，但只能到 https
    private let followsRedirects: Bool
    private let lock = NSLock()
    private var jobs: [Int: Job] = [:]
    private var closed = false
    private var session: URLSession!

    init(followsRedirects: Bool) {
        self.followsRedirects = followsRedirects
        super.init()
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.urlCredentialStorage = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.timeoutIntervalForRequest = 30
        configuration.httpMaximumConnectionsPerHost = 4
        session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    }

    func close() {
        lock.withLock {
            closed = true
            session.invalidateAndCancel()
        }
    }

    /// 放进内存的返回内容，写进文件的返回空
    func download(_ request: URLRequest, to target: Target = .memory, limit: Int64) async throws -> Data {
        var handle: FileHandle?
        if case .file(let url) = target {
            FileManager.default.createFile(
                atPath: url.path(percentEncoded: false), contents: nil, attributes: [.posixPermissions: 0o600])
            handle = try FileHandle(forWritingTo: url)
        }
        defer { try? handle?.close() }
        // 关掉之后再建任务，系统会抛接不住的异常：查和建在同一把锁里
        let task = try lock.withLock {
            guard !closed else { throw CancellationError() }
            return session.dataTask(with: request)
        }
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                let job = Job(target: handle, limit: limit, continuation: continuation)
                lock.withLock { jobs[task.taskIdentifier] = job }
                task.resume()
            }
        } onCancel: {
            task.cancel()
        }
    }

    private func job(_ task: URLSessionTask) -> Job? { lock.withLock { jobs[task.taskIdentifier] } }

    func urlSession(
        _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        guard let job = job(dataTask) else { return completionHandler(.cancel) }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status != 200 {
            job.failure = .status(status)
        } else if response.expectedContentLength > job.limit {
            job.failure = .tooLarge
        }
        completionHandler(job.failure == nil ? .allow : .cancel)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard let job = job(dataTask), job.failure == nil else { return }
        job.received += Int64(data.count)
        if job.received > job.limit {
            job.failure = .tooLarge
        } else if let target = job.target {
            do { try target.write(contentsOf: data) } catch { job.failure = .network }
        } else {
            job.data.append(data)
        }
        if job.failure != nil { dataTask.cancel() }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let job = lock.withLock({ jobs.removeValue(forKey: task.taskIdentifier) }) else { return }
        if let failure = job.failure {
            job.continuation.resume(throwing: failure)
        } else if let error {
            let isCancelled = (error as? URLError)?.code == .cancelled
            job.continuation.resume(throwing: isCancelled ? CancellationError() : Failure.network)
        } else {
            job.continuation.resume(returning: job.data)
        }
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(followsRedirects && request.url?.scheme == "https" ? request : nil)
    }
}
