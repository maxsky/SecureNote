import Foundation
import SecureNoteCore

/// 核心的网络：用系统的 URLSession，代理和证书跟系统走。阻塞到收完为止，只能在后台线程里调。
///
/// 不跟随重定向（请求带着会话令牌）、不存 cookie、不写缓存。
public final class URLSessionTransport: NSObject, HttpTransport, URLSessionDataDelegate, @unchecked Sendable {
    /// 一个响应最多这么大。服务端一页正文只有几 MB，超过的是出错了，不往内存里收
    public static let maxResponse = 64 << 20

    private let limit: Int
    private let lock = NSLock()
    private var running: [Int: Exchange] = [:]
    private var closed = false
    private var session: URLSession!

    public init(maxResponse: Int = URLSessionTransport.maxResponse) {
        limit = maxResponse
        super.init()
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.urlCredentialStorage = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        // 单个请求的超时只管多久没有动静，这个管总共多久
        configuration.timeoutIntervalForResource = 300
        session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    }

    public func send(request: HttpRequest) throws -> HttpResponse {
        // 一次同步在同一个线程里发很多请求：每次的临时对象当场释放，不攒到最后
        try autoreleasepool { try exchange(request) }
    }

    private func exchange(_ request: HttpRequest) throws -> HttpResponse {
        guard let url = URL(string: request.url) else { throw TransportError.Unreachable(reason: "bad url") }
        var urlRequest = URLRequest(url: url, timeoutInterval: Double(request.timeoutMs) / 1000)
        urlRequest.httpMethod = request.isPost ? "POST" : "GET"
        urlRequest.httpBody = request.body
        for header in request.headers { urlRequest.setValue(header.value, forHTTPHeaderField: header.name) }

        let exchange = Exchange()
        // 关掉之后再建任务，系统会抛接不住的异常：查和建在同一把锁里
        let task = try lock.withLock {
            guard !closed else { throw TransportError.Cancelled }
            let task = session.dataTask(with: urlRequest)
            exchange.task = task
            running[task.taskIdentifier] = exchange
            return task
        }
        task.resume()
        exchange.done.wait()
        return try exchange.result.get()
    }

    /// 停掉在途的请求，以后的也不再发：登出、换地址、退出时
    public func close() {
        let tasks = lock.withLock {
            closed = true
            session.finishTasksAndInvalidate()
            return Array(running.values)
        }
        tasks.forEach { $0.task?.cancel() }
    }

    public func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard let exchange = lock.withLock({ running[dataTask.taskIdentifier] }), !exchange.isTooLarge else { return }
        if exchange.body.count + data.count > limit {
            exchange.isTooLarge = true
            exchange.body = Data()
            dataTask.cancel()
        } else {
            exchange.body.append(data)
        }
    }

    public func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let exchange = lock.withLock({ running.removeValue(forKey: task.taskIdentifier) }) else { return }
        exchange.result =
            exchange.isTooLarge
            ? .failure(TransportError.Unreachable(reason: "response too large"))
            : Self.result(data: exchange.body, response: task.response, error: error)
        exchange.body = Data()
        exchange.done.signal()
    }

    public func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }

    private static func result(data: Data, response: URLResponse?, error: Error?) -> Result<HttpResponse, Error> {
        if let error = error as? URLError, error.code == .cancelled { return .failure(TransportError.Cancelled) }
        guard error == nil, let response = response as? HTTPURLResponse else {
            // 只留错误码：系统的错误说明里带着完整的地址
            let code = (error as NSError?)?.code ?? 0
            return .failure(TransportError.Unreachable(reason: "URLSession \(code)"))
        }
        let headers = response.allHeaderFields.compactMap { key, value -> Header? in
            guard let name = key as? String else { return nil }
            return Header(name: name, value: "\(value)")
        }
        return .success(
            HttpResponse(status: UInt16(clamping: response.statusCode), headers: headers, body: data))
    }

    /// 一次请求。收数据都在 session 的那一个队列上，`done` 之后才由发起的线程读
    private final class Exchange: @unchecked Sendable {
        var task: URLSessionTask?
        var body = Data()
        var isTooLarge = false
        let done = DispatchSemaphore(value: 0)
        var result: Result<HttpResponse, Error> = .failure(TransportError.Cancelled)
    }
}
