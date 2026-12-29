import Foundation
import SecureNoteCore

/// 登录着的（或者要重新登录、但本机还有笔记的）实例
public struct OpenAccount: Sendable {
    public let record: InstanceRecord
    public let library: Library
    public let media: MediaStore
    /// 会话失效了为空
    let connection: Connection?

    /// 马上下载一篇的正文，不等同步排到它。没登录时返回 false
    public func fetchBody(_ noteId: String) async throws -> Bool {
        guard let syncer = connection?.syncer else { return false }
        return try await withCheckedThrowingContinuation { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                continuation.resume(with: Result { try syncer.fetchContent(noteId: noteId) })
            }
        }
    }

    struct Connection: Sendable {
        let transport: URLSessionTransport
        let syncer: Syncer
    }
}

/// 连接、登录、登出，和本机数据的去留。界面只看 `account`
@MainActor
public final class AccountController {
    public private(set) var record: InstanceRecord?
    public private(set) var account: OpenAccount?
    /// `account` 换了：登录、会话失效、登出
    public var onAccountChange: (() -> Void)?
    /// 只是标题、语言变了，还是同一个账号
    public var onRecordChange: (() -> Void)?

    private let directory: DataDirectory
    private let secrets: SecretStore
    private let now: @Sendable () -> Date

    public init(directory: DataDirectory, secrets: SecretStore, now: @escaping @Sendable () -> Date = { Date() }) {
        self.directory = directory
        self.secrets = secrets
        self.now = now
        record = directory.loadRecord()
    }

    /// 启动时：打开上次登录的实例。没登录过、登出了的返回 false，显示连接页
    public func restore() throws -> Bool {
        try purgeLapsed()
        guard let record, !record.needsLogin || record.lapsedAt != nil else { return false }
        guard let saved = try secrets.load(record.id) else {
            try dropLocalData()
            return false
        }
        try open(record, saved)
        return account != nil
    }

    /// 会话失效满 7 天还没重新登录：删掉本机的笔记。启动、回到前台时查
    public func purgeLapsed() throws {
        guard let until = record?.keptUntil, now() >= until else { return }
        try dropLocalData()
    }

    /// 上次填的 Access 服务令牌，重新登录时先填好
    public func savedAccess() -> AccessToken? {
        guard let record else { return nil }
        return logged("saved access") { try secrets.load(record.id)?.access } ?? nil
    }

    public nonisolated func probe(address: String, access: AccessToken?) async throws -> Probe {
        try await background { transport in
            try SecureNoteCore.probe(transport: transport, address: address, access: access, expectedId: nil)
        }
    }

    /// 登录成功后打开本地库。登录的不是原来那个实例时，原来的本机数据清掉
    public func login(_ found: Probe, access: AccessToken?, password: String, turnstileToken: String?) async throws {
        let previous = try secrets.load(found.instanceId)
        let input = LoginInput(
            origin: found.origin, instanceId: found.instanceId, password: password, deviceName: Self.deviceName,
            deviceToken: previous?.deviceToken, turnstileToken: turnstileToken)
        let login = try await background { transport in
            try SecureNoteCore.login(transport: transport, access: access, input: input)
        }
        if let record, record.id != found.instanceId {
            close()
            try directory.deleteStore(record.id)
            try secrets.delete(record.id)
        }
        let saved = Secrets(
            sessionToken: login.sessionToken, deviceToken: login.deviceToken,
            storeKey: previous?.storeKey ?? Secrets.newStoreKey(), accessClientId: access?.clientId,
            accessClientSecret: access?.clientSecret)
        try secrets.save(saved, for: found.instanceId)
        let record = InstanceRecord(
            id: found.instanceId, origin: found.origin, title: login.title, language: login.preferences.language)
        try commit(record)
        try open(record, saved, preferences: login.preferences)
        onAccountChange?()
    }

    /// 登出：删掉本机的笔记，再吊销会话；留着地址、设备令牌和 Access 的服务令牌。返回服务端那边吊销成功没有。
    /// 先删再联网：等的时候退出程序，本机也已经清干净
    public func logout() async throws -> Bool {
        guard let record else { return true }
        let saved = try secrets.load(record.id)
        try dropLocalData()
        onAccountChange?()
        guard let token = saved?.sessionToken else { return true }
        return await backgroundValue { transport in
            SecureNoteCore.logout(
                transport: transport, origin: record.origin, access: saved?.access, sessionToken: token)
        }
    }

    /// 同步时服务端说会话失效了：本机的笔记留着，最多 7 天
    func sessionLapsed() throws {
        guard var record, !record.needsLogin, var saved = try secrets.load(record.id) else { return }
        saved.sessionToken = nil
        try secrets.save(saved, for: record.id)
        record.needsLogin = true
        record.lapsedAt = now()
        try commit(record)
        guard let account else { return }
        account.connection?.transport.close()
        account.media.close()
        let media = MediaStore(library: account.library, cache: try cache(record, saved), session: nil)
        self.account = OpenAccount(record: record, library: account.library, media: media, connection: nil)
        onAccountChange?()
    }

    /// 实例换了规范地址：以后都用新的
    func moved(to origin: String) throws {
        guard var record, let saved = try secrets.load(record.id) else { return }
        record.origin = origin
        try commit(record)
        try open(record, saved)
        onAccountChange?()
    }

    /// 同步读到了新的标题、语言
    func updated(title: String, language: String) throws {
        guard var record else { return }
        if !title.isEmpty { record.title = title }
        record.language = language
        guard record != self.record else { return }
        try commit(record)
        if let account {
            self.account = OpenAccount(
                record: record, library: account.library, media: account.media, connection: account.connection)
        }
        onRecordChange?()
    }

    // MARK: -

    private func open(_ record: InstanceRecord, _ saved: Secrets, preferences: Preferences? = nil) throws {
        close()
        let path = try directory.storePath(record.id)
        let library: Library
        do {
            library = try Library(storePath: path, storeKey: saved.storeKey)
        } catch LibraryError.WrongKey {
            // 文件坏了或者密钥对不上：本机的只是一份副本，删掉重新同步
            try directory.deleteStore(record.id)
            library = try Library(storePath: directory.storePath(record.id), storeKey: saved.storeKey)
        }
        if let preferences { try library.setPreferences(preferences: preferences) }
        var connection: OpenAccount.Connection?
        var session: MediaStore.Session?
        if let token = saved.sessionToken {
            let transport = URLSessionTransport()
            let syncer = try Syncer(
                transport: transport, storePath: path, storeKey: saved.storeKey, origin: record.origin,
                instanceId: record.id, access: saved.access, sessionToken: token)
            connection = .init(transport: transport, syncer: syncer)
            session = .init(origin: record.origin, token: token, access: saved.access)
        }
        let media = MediaStore(library: library, cache: try cache(record, saved), session: session)
        account = OpenAccount(record: record, library: library, media: media, connection: connection)
    }

    private func cache(_ record: InstanceRecord, _ saved: Secrets) throws -> AttachmentCache {
        AttachmentCache(directory: try directory.attachmentsDirectory(record.id), storeKey: saved.storeKey)
    }

    private func close() {
        account?.connection?.transport.close()
        account?.media.close()
        account = nil
    }

    /// 删掉本地库和会话令牌，留着地址、设备令牌和 Access 的服务令牌。库的密钥换新的
    private func dropLocalData() throws {
        guard var record else { return }
        close()
        MediaStore.removeOpened()
        try directory.deleteStore(record.id)
        if var saved = try secrets.load(record.id) {
            saved.sessionToken = nil
            saved.storeKey = Secrets.newStoreKey()
            try secrets.save(saved, for: record.id)
        }
        record.needsLogin = true
        record.lapsedAt = nil
        try commit(record)
    }

    private func commit(_ record: InstanceRecord) throws {
        try directory.save(record)
        self.record = record
    }

    private nonisolated func background<T: Sendable>(
        _ work: @escaping @Sendable (URLSessionTransport) throws -> T
    ) async throws -> T {
        try await withCheckedThrowingContinuation { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                let transport = URLSessionTransport()
                defer { transport.close() }
                continuation.resume(with: Result { try work(transport) })
            }
        }
    }

    private nonisolated func backgroundValue<T: Sendable>(
        _ work: @escaping @Sendable (URLSessionTransport) -> T
    ) async -> T {
        await withCheckedContinuation { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                let transport = URLSessionTransport()
                defer { transport.close() }
                continuation.resume(returning: work(transport))
            }
        }
    }

    /// 登录的设备列表里显示的名字。用型号，不用电脑名：电脑名里常带着人名
    private static var deviceName: String {
        var size = 0
        guard sysctlbyname("hw.model", nil, &size, nil, 0) == 0, size > 0 else { return "Mac" }
        var bytes = [UInt8](repeating: 0, count: size)
        guard sysctlbyname("hw.model", &bytes, &size, nil, 0) == 0 else { return "Mac" }
        return "Mac (\(String(decoding: bytes.prefix { $0 != 0 }, as: UTF8.self)))"
    }
}
