import CryptoKit
import Foundation

/// 看过的图片附件加密存在本机，断网也能看。密钥由本地库的密钥派生，和本地库一起删。
/// 每个文件单独加密，附件的 id 是附加数据：文件互相换了名字就解不开。
struct AttachmentCache: Sendable {
    let directory: URL
    private let key: SymmetricKey
    /// 一共最多占多少，超过了先删最久没看的
    private let limit: Int

    init(directory: URL, storeKey: Data, limit: Int = 256 << 20) {
        self.directory = directory
        self.limit = limit
        key = HKDF<SHA256>.deriveKey(
            inputKeyMaterial: SymmetricKey(data: storeKey), info: Data("securenote-desktop/attachments".utf8),
            outputByteCount: 32)
    }

    /// id 由编辑器包核对过，只有字母、数字、- 和 _，拼不出别的路径
    private func file(_ id: String) -> URL { directory.appending(path: id) }

    func load(_ id: String) -> Data? {
        let file = file(id)
        guard let sealed = try? Data(contentsOf: file), let box = try? AES.GCM.SealedBox(combined: sealed),
            let data = try? AES.GCM.open(box, using: key, authenticating: Data(id.utf8))
        else { return nil }
        // 修改时间当作最近看过的时间
        try? FileManager.default.setAttributes(
            [.modificationDate: Date()], ofItemAtPath: file.path(percentEncoded: false))
        return data
    }

    func save(_ data: Data, for id: String) throws {
        guard data.count <= limit / 4 else { return }
        try FileManager.default.createDirectory(
            at: directory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        guard let sealed = try AES.GCM.seal(data, using: key, authenticating: Data(id.utf8)).combined else { return }
        try sealed.write(to: file(id), options: .atomic)
        try trim()
    }

    private func trim() throws {
        let keys: Set<URLResourceKey> = [.fileSizeKey, .contentModificationDateKey]
        let files = try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: Array(keys))
            .map { url in (url: url, values: try url.resourceValues(forKeys: keys)) }
        var total = files.reduce(0) { $0 + ($1.values.fileSize ?? 0) }
        guard total > limit else { return }
        let byAge = files.sorted {
            $0.values.contentModificationDate ?? .distantPast < $1.values.contentModificationDate ?? .distantPast
        }
        for file in byAge where total > limit {
            try FileManager.default.removeItem(at: file.url)
            total -= file.values.fileSize ?? 0
        }
    }
}
