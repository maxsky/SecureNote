import CryptoKit
import Foundation
import SecureNoteCore

/// 笔记里的图片和文件从哪来：附件从实例下载，外部图片按偏好直连或者让实例代取。
/// 界面只管要，不碰令牌
public final class MediaStore: Sendable {
    public enum Failure: Error {
        /// 本机不知道这个附件，或者会话失效了、又没有存过
        case unavailable
        /// 内容和记下的哈希不一样
        case corrupted
    }

    /// 偏好 `external_media_normal`（docs/13-editor-spec.md 第 4.4.1 节）
    public enum ExternalPolicy: String, Sendable {
        case always, click, proxy, never
    }

    struct Session: Sendable {
        let origin: String
        let token: String
        let access: AccessToken?
    }

    private let library: Library
    private let cache: AttachmentCache
    private let session: Session?
    private let instance = Downloader(followsRedirects: false)
    private let outside = Downloader(followsRedirects: true)

    private static let imageLimit: Int64 = 64 << 20
    /// 和服务端代取的上限一样
    private static let externalLimit: Int64 = 20 << 20

    init(library: Library, cache: AttachmentCache, session: Session?) {
        self.library = library
        self.cache = cache
        self.session = session
    }

    func close() {
        instance.close()
        outside.close()
    }

    public func attachment(_ id: String) -> Attachment? {
        logged("attachment") { try library.attachment(id: id) } ?? nil
    }

    /// 图片附件的内容：先看本机存过的
    public func image(_ id: String) async throws -> Data {
        guard let item = attachment(id) else { throw Failure.unavailable }
        if let data = cache.load(id) { return data }
        let data = try await instance.download(try request("/files/\(id)"), limit: Self.imageLimit)
        if let sha256 = item.sha256, sha256 != Self.base64URL(SHA256.hash(data: data)) { throw Failure.corrupted }
        logged("cache attachment") { try cache.save(data, for: id) }
        return data
    }

    /// 外部图片。`viaInstance` 时请求发给实例，图床看不到这台电脑
    public func externalImage(_ url: URL, viaInstance: Bool) async throws -> Data {
        if viaInstance {
            // 只留字母和数字：+ 不转义的话，那边会当成空格
            let address = url.absoluteString.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""
            let request = try request("/external-images?url=\(address)")
            return try await instance.download(request, limit: Self.externalLimit)
        }
        return try await outside.download(URLRequest(url: url), limit: Self.externalLimit)
    }

    /// 画好的图存到临时目录，交给系统打开
    public static func openable(_ data: Data, name: String) throws -> URL {
        let file = try openDirectory(for: name)
        try data.write(to: file)
        return file
    }

    private static func openDirectory(for name: String) throws -> URL {
        let directory = openDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        try FileManager.default.createDirectory(
            at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        return directory.appending(path: safeName(name))
    }

    /// 下载到临时目录，交给系统打开。返回文件的位置
    public func download(_ id: String) async throws -> URL {
        guard let item = attachment(id) else { throw Failure.unavailable }
        let request = try request("/files/\(id)")
        let file = try Self.openDirectory(for: item.name)
        do {
            _ = try await instance.download(request, to: .file(file), limit: item.size)
            try Self.verify(file, item)
        } catch {
            logged("remove partial download") {
                try FileManager.default.removeItem(at: file.deletingLastPathComponent())
            }
            throw error
        }
        return file
    }

    /// 交给系统打开之前核对内容；没有记哈希的核对大小
    static func verify(_ file: URL, _ item: Attachment) throws {
        let handle = try FileHandle(forReadingFrom: file)
        defer { try? handle.close() }
        var hash = SHA256()
        var size: Int64 = 0
        while let part = try handle.read(upToCount: 1 << 20), !part.isEmpty {
            hash.update(data: part)
            size += Int64(part.count)
        }
        guard size == item.size, item.sha256.map({ $0 == base64URL(hash.finalize()) }) ?? true else {
            throw Failure.corrupted
        }
    }

    /// 是网络不通，不是内容或权限的问题：重新连上后值得再试
    public static func isNetworkFailure(_ error: Error) -> Bool {
        if case Downloader.Failure.network = error { true } else { false }
    }

    // MARK: 交给系统打开的文件

    private static let openDirectory = FileManager.default.temporaryDirectory
        .appending(path: "cc.maxsky.securenote.desktop", directoryHint: .isDirectory)
        .appending(path: "open", directoryHint: .isDirectory)

    /// 打开过的文件是明文的副本：启动、退出、登出时删
    public static func removeOpened() {
        guard FileManager.default.fileExists(atPath: openDirectory.path(percentEncoded: false)) else { return }
        logged("remove opened files") { try FileManager.default.removeItem(at: openDirectory) }
    }

    /// 文件名来自笔记：去掉能拼出别的路径、藏起来的写法，太长的截断但留着扩展名
    static func safeName(_ name: String) -> String {
        let bad = CharacterSet(charactersIn: "/:\\").union(.controlCharacters).union(.newlines)
        let clean = name.components(separatedBy: bad).joined(separator: "_")
            .trimmingCharacters(in: CharacterSet(charactersIn: ". "))
        guard !clean.isEmpty else { return "attachment" }
        let path = clean as NSString
        let ext = String(path.pathExtension.prefix(16))
        var stem = path.deletingPathExtension
        // 一个文件名最多 255 字节
        while stem.utf8.count > 200 { stem.removeLast() }
        return ext.isEmpty ? stem : "\(stem).\(ext)"
    }

    // MARK: -

    private func request(_ path: String) throws -> URLRequest {
        guard let session, let url = URL(string: "\(session.origin)/api/v1\(path)") else { throw Failure.unavailable }
        var request = URLRequest(url: url)
        request.setValue("Bearer \(session.token)", forHTTPHeaderField: "Authorization")
        if let access = session.access {
            request.setValue(access.clientId, forHTTPHeaderField: "CF-Access-Client-Id")
            request.setValue(access.clientSecret, forHTTPHeaderField: "CF-Access-Client-Secret")
        }
        return request
    }

    private static func base64URL(_ digest: SHA256.Digest) -> String {
        Data(digest).base64EncodedString().replacing("+", with: "-").replacing("/", with: "_").replacing("=", with: "")
    }
}
