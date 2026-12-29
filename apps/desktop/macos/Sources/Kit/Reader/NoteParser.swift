import Foundation
import JavaScriptCore
import SecureNoteCore

/// 正文 → 节点。用编辑器包的解析代码（`reader.js`），跑在系统的 JavaScriptCore 里，和网页的结果一样。
///
/// 引擎要十几 MB，只在用的时候留着：停下来几秒就放掉，下次再建约 30 毫秒。
public final class NoteParser: @unchecked Sendable {
    private let script: URL
    private let queue = DispatchQueue(label: "cc.maxsky.securenote.reader", qos: .userInitiated)
    /// 下面两个只在 queue 里碰
    private var context: JSContext?
    private var release: DispatchWorkItem?
    private let lock = NSLock()
    private var current = 0

    private static let idle: TimeInterval = 3
    /// 第一批只要盖住一屏，后面的一批多一些
    private static let firstBatch = 3000
    private static let batch = 20_000

    struct Failure: Error, CustomStringConvertible {
        let description: String
    }

    /// `script` 是 build.sh 构建出来的 reader.js
    public init(script: URL) {
        self.script = script
    }

    /// 一批一批地给，最后一批的 `isLast` 是真。开始解析下一篇、调了 `cancel` 之后，前面那篇剩下的不再给
    public func parse(
        _ body: NoteBody, onBatch: @escaping @MainActor @Sendable (Result<[ReaderNode], Error>, _ isLast: Bool) -> Void
    ) {
        let ticket = lock.withLock {
            current += 1
            return current
        }
        queue.async { [self] in
            release?.cancel()
            let deliver = { @Sendable (result: Result<[ReaderNode], Error>, isLast: Bool) in
                DispatchQueue.main.async { [self] in
                    guard isCurrent(ticket) else { return }
                    MainActor.assumeIsolated { onBatch(result, isLast) }
                }
            }
            do {
                try autoreleasepool { try run(body, ticket, deliver) }
            } catch {
                // 引擎可能停在一半，换新的
                context = nil
                deliver(.failure(error), true)
            }
            scheduleRelease()
        }
    }

    public func cancel() { lock.withLock { current += 1 } }

    private func isCurrent(_ ticket: Int) -> Bool { lock.withLock { ticket == current } }

    private func run(
        _ body: NoteBody, _ ticket: Int, _ deliver: (Result<[ReaderNode], Error>, Bool) -> Void
    ) throws {
        guard isCurrent(ticket) else { return }
        let context = try engine()
        try call(context, "snOpen", [body.isMarkdown ? "markdown" : "rich", body.text])
        var size = Self.firstBatch
        while isCurrent(ticket) {
            let isDone = try autoreleasepool {
                let json = try call(context, "snNext", [size])?.toString() ?? ""
                deliver(.success(json.isEmpty ? [] : try ReaderNode.list(json: json)), json.isEmpty)
                return json.isEmpty
            }
            if isDone { return }
            size = Self.batch
        }
    }

    private func engine() throws -> JSContext {
        if let context { return context }
        guard let context = JSContext() else { throw Failure(description: "no JavaScript context") }
        context.evaluateScript(try String(contentsOf: script, encoding: .utf8))
        try check(context)
        self.context = context
        return context
    }

    @discardableResult
    private func call(_ context: JSContext, _ name: String, _ arguments: [Any]) throws -> JSValue? {
        let value = context.objectForKeyedSubscript(name)?.call(withArguments: arguments)
        try check(context)
        return value
    }

    private func check(_ context: JSContext) throws {
        guard let exception = context.exception else { return }
        context.exception = nil
        // 说明里可能带着正文的片段，日志里只留种类和位置
        let part = { (key: String) in exception.forProperty(key)?.toString() ?? "?" }
        throw Failure(description: "\(part("name")) at \(part("line")):\(part("column"))")
    }

    private func scheduleRelease() {
        let item = DispatchWorkItem { [weak self] in self?.context = nil }
        release = item
        queue.asyncAfter(deadline: .now() + Self.idle, execute: item)
    }
}
