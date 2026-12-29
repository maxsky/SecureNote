import Foundation

/// 登录过的实例。不是机密，存在程序自己的目录里
public struct InstanceRecord: Codable, Equatable, Sendable {
    public var id: String
    public var origin: String
    public var title: String
    /// 实例偏好里的界面语言
    public var language: String
    public var needsLogin = false
    /// 会话自己失效的时间。登出的、已经清掉本机笔记的为空
    public var lapsedAt: Date?

    /// 会话失效后本机的笔记最多留多久（D46，和网页、App 一样）
    public static let lapsedKeep: TimeInterval = 7 * 24 * 60 * 60

    public init(id: String, origin: String, title: String, language: String) {
        self.id = id
        self.origin = origin
        self.title = title
        self.language = language
    }

    /// 本机的笔记留到什么时候。不用清、已经清掉的为空
    public var keptUntil: Date? {
        needsLogin ? lapsedAt?.addingTimeInterval(Self.lapsedKeep) : nil
    }
}

/// 程序的数据目录：`instance.json` 和每个实例的本地库
public struct DataDirectory: Sendable {
    public let url: URL

    public init(url: URL) {
        self.url = url
    }

    public static func standard() throws -> DataDirectory {
        let support = try FileManager.default.url(
            for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        return DataDirectory(url: support.appending(path: "SecureNote", directoryHint: .isDirectory))
    }

    private var recordFile: URL { url.appending(path: "instance.json") }

    /// 文件不在或者坏了都当作没登录过，不让程序打不开
    public func loadRecord() -> InstanceRecord? {
        guard let data = try? Data(contentsOf: recordFile) else { return nil }
        return try? JSONDecoder().decode(InstanceRecord.self, from: data)
    }

    public func save(_ record: InstanceRecord) throws {
        try makeDirectory(url)
        try JSONEncoder().encode(record).write(to: recordFile, options: .atomic)
    }

    /// 本地库的路径，目录建好。实例 id 由核心核对过格式，拼不出别的路径
    public func storePath(_ instanceId: String) throws -> String {
        let directory = instanceDirectory(instanceId)
        try makeDirectory(directory)
        return directory.appending(path: "store.db").path(percentEncoded: false)
    }

    /// 看过的图片附件，加密的。和本地库在一起，一起删
    public func attachmentsDirectory(_ instanceId: String) throws -> URL {
        let directory = instanceDirectory(instanceId)
        try makeDirectory(directory)
        return directory.appending(path: "attachments", directoryHint: .isDirectory)
    }

    /// 本地库和存着的附件一起删
    public func deleteStore(_ instanceId: String) throws {
        let directory = instanceDirectory(instanceId)
        guard FileManager.default.fileExists(atPath: directory.path(percentEncoded: false)) else { return }
        try FileManager.default.removeItem(at: directory)
    }

    private func instanceDirectory(_ id: String) -> URL {
        url.appending(path: "instances", directoryHint: .isDirectory).appending(path: id, directoryHint: .isDirectory)
    }

    private func makeDirectory(_ directory: URL) throws {
        try FileManager.default.createDirectory(
            at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    }
}
