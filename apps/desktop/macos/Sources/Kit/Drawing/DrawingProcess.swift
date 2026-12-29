import Foundation

/// 要画的一张：图表，或者 SwiftMath 画不了的公式
public struct Drawing: Hashable, Sendable {
    public enum Kind: String, Encodable, Sendable {
        case diagram, math
        case blockMath = "block-math"
    }

    public let kind: Kind
    public let source: String
    public let isDark: Bool
    /// 正文的字号，公式用
    public let fontSize: Double

    public init(kind: Kind, source: String, isDark: Bool, fontSize: Double) {
        self.kind = kind
        self.source = source
        self.isDark = isDark
        self.fontSize = fontSize
    }
}

public struct DrawnPicture: Sendable {
    public let pdf: Data
    public let width: Double
    public let height: Double
    /// 公式的基线离上边多远
    public let baseline: Double
}

/// 画图的小进程（Sources/Drawing）。主程序不加载 WebKit：加载过就再也还不回去。
/// 要画的时候才起，闲下来几秒就让它退出；一张太久没画好就结束掉，后面的换一个新的接着画。
public final class DrawingProcess: @unchecked Sendable {
    public enum Failure: Error, Equatable {
        /// 源码有错：一句短话，和悬停时看的引擎原文
        case source(String, detail: String?)
        /// 超时、小进程崩了、结果不对
        case broken
        case cancelled
    }

    private struct Request: Encodable {
        let kind: Drawing.Kind
        let source: String
        let dark: Bool
        let fontSize: Double
    }

    private struct Reply: Decodable {
        let error: String?
        let detail: String?
        let pdf: Data?
        let width, height, baseline: Double
    }

    private struct Running {
        let process: Process
        let input: FileHandle
        let output: FileHandle
        let language: String
    }

    private let executable: URL
    private let timeout: TimeInterval
    private let idle: TimeInterval
    private static let maxReply = 48 << 20
    private let queue = DispatchQueue(label: "cc.maxsky.securenote.drawing", qos: .userInitiated)
    /// 下面两个只在 queue 里碰
    private var running: Running?
    private var release: DispatchWorkItem?
    private let lock = NSLock()
    private var current = 0
    /// 正在画的那个进程
    private var drawing: Process?
    /// 换了一篇之后，正在画的那张再等这么久
    private static let grace: TimeInterval = 1

    /// 第一张要连小进程起来、载入 Mermaid 的时间一起算
    public init(executable: URL, timeout: TimeInterval = 15, idle: TimeInterval = 5) {
        self.executable = executable
        self.timeout = timeout
        self.idle = idle
    }

    deinit { try? running?.input.close() }

    /// 换了一篇：还没开始画的都不画了，正在画的很快没画完就结束掉，不占着后面的
    public func cancel() {
        let busy = lock.withLock {
            current += 1
            return drawing
        }
        guard let busy else { return }
        DispatchQueue.global().asyncAfter(deadline: .now() + Self.grace) { [weak self] in
            self?.lock.withLock {
                if self?.drawing === busy { kill(busy.processIdentifier, SIGKILL) }
            }
        }
    }

    public func draw(_ drawing: Drawing, language: String) async throws -> DrawnPicture {
        let ticket = lock.withLock { current }
        return try await withCheckedThrowingContinuation { continuation in
            queue.async { [self] in
                guard lock.withLock({ ticket == current }) else {
                    return continuation.resume(throwing: Failure.cancelled)
                }
                release?.cancel()
                continuation.resume(with: Result { try exchange(drawing, language, ticket) })
                let item = DispatchWorkItem { [weak self] in self?.stop() }
                release = item
                queue.asyncAfter(deadline: .now() + idle, execute: item)
            }
        }
    }

    private func exchange(_ drawing: Drawing, _ language: String, _ ticket: Int) throws -> DrawnPicture {
        let started = Date()
        let isReused = running != nil
        do {
            return try ask(try start(language), drawing)
        } catch Failure.broken where isReused && Date().timeIntervalSince(started) < timeout {
            guard lock.withLock({ ticket == current }) else { throw Failure.cancelled }
            // 留着的那个可能早就退了，和这一张没关系：换新的再试一次
            return try ask(try start(language), drawing)
        }
    }

    private func ask(_ running: Running, _ drawing: Drawing) throws -> DrawnPicture {
        // 恶意的图表能让页面一直算下去
        let watchdog = DispatchWorkItem { kill(running.process.processIdentifier, SIGKILL) }
        DispatchQueue.global().asyncAfter(deadline: .now() + timeout, execute: watchdog)
        lock.withLock { self.drawing = running.process }
        defer {
            watchdog.cancel()
            lock.withLock { self.drawing = nil }
        }
        do {
            let request = Request(
                kind: drawing.kind, source: drawing.source, dark: drawing.isDark, fontSize: drawing.fontSize)
            try running.input.write(contentsOf: try JSONEncoder().encode(request) + Data("\n".utf8))
            let reply = try JSONDecoder().decode(Reply.self, from: try line(from: running.output))
            if let error = reply.error {
                throw error.isEmpty ? Failure.broken : Failure.source(error, detail: reply.detail)
            }
            guard let pdf = reply.pdf, reply.width > 0, reply.height > 0 else { throw Failure.broken }
            return DrawnPicture(pdf: pdf, width: reply.width, height: reply.height, baseline: reply.baseline)
        } catch let failure as Failure {
            if failure == .broken { stop() }
            throw failure
        } catch {
            stop()
            throw Failure.broken
        }
    }

    private func line(from output: FileHandle) throws -> Data {
        var data = Data()
        while data.last != UInt8(ascii: "\n") {
            let part = output.availableData
            guard !part.isEmpty, data.count + part.count <= Self.maxReply else { throw Failure.broken }
            data.append(part)
        }
        return data
    }

    private func start(_ language: String) throws -> Running {
        if let running, running.process.isRunning, running.language == language { return running }
        stop()
        let process = Process()
        let input = Pipe()
        let output = Pipe()
        process.executableURL = executable
        process.arguments = [language]
        process.standardInput = input
        // 小进程先退了的时候，写要得到一个错误，不是整个程序被信号结束
        _ = fcntl(input.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
        process.standardOutput = output
        do { try process.run() } catch { throw Failure.broken }
        let next = Running(
            process: process, input: input.fileHandleForWriting, output: output.fileHandleForReading,
            language: language)
        running = next
        return next
    }

    /// 关了标准输入它自己退出；卡住了退不了的直接结束
    private func stop() {
        guard let running else { return }
        self.running = nil
        try? running.input.close()
        let process = running.process
        DispatchQueue.global().asyncAfter(deadline: .now() + 1) {
            if process.isRunning { kill(process.processIdentifier, SIGKILL) }
        }
    }
}
