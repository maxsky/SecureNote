import os

/// 出了错也能接着用的地方（比如列表重查失败，留着上一次的）：写进系统日志再返回空，不悄悄吞掉
@discardableResult
public func logged<T>(_ what: StaticString, _ work: () throws -> T) -> T? {
    do {
        return try work()
    } catch {
        // 错误里只有错误码和数据库的说明，没有笔记内容和令牌
        Logger(subsystem: "cc.maxsky.securenote.desktop", category: "app")
            .error("\(what, privacy: .public): \(String(describing: error), privacy: .public)")
        return nil
    }
}
