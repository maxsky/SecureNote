import Foundation
import SecureNoteCore
import Testing

@testable import SecureNoteKit

/// 对着本机的测试实例跑（apps/mobile/tool/test-instance.ts），给了 SN_BASE_URL 才跑
@Suite("登录、会话失效、登出", .enabled(if: ProcessInfo.processInfo.environment["SN_BASE_URL"] != nil), .serialized)
@MainActor
struct AccountTests {
    private final class MemorySecrets: SecretStore, @unchecked Sendable {
        var saved: [String: Secrets] = [:]
        func load(_ id: String) -> Secrets? { saved[id] }
        func save(_ secrets: Secrets, for id: String) { saved[id] = secrets }
        func delete(_ id: String) { saved[id] = nil }
    }

    private final class Clock: @unchecked Sendable {
        var now = Date()
    }

    private let url = ProcessInfo.processInfo.environment["SN_BASE_URL"] ?? ""
    private let password = "correct horse battery staple 中文口令"
    private let secrets = MemorySecrets()
    private let clock = Clock()
    private let directory = DataDirectory(url: .temporaryDirectory.appending(path: "sn-\(UUID())"))

    private func controller() -> AccountController {
        AccountController(directory: directory, secrets: secrets, now: { [clock] in clock.now })
    }

    private func signIn(_ accounts: AccountController) async throws {
        let found = try await accounts.probe(address: url, access: nil)
        try await accounts.login(found, access: nil, password: password, turnstileToken: nil)
    }

    private func sync(_ sync: SyncController) async throws {
        sync.syncNow()
        while sync.isRunning { try await Task.sleep(for: .milliseconds(20)) }
    }

    @Test func wrongPasswordAndAddress() async throws {
        let accounts = controller()
        let found = try await accounts.probe(address: url, access: nil)
        await #expect(throws: LoginError.WrongPassword) {
            try await accounts.login(found, access: nil, password: "no", turnstileToken: nil)
        }
        await #expect(throws: ProbeError.Unreachable) {
            try await accounts.probe(address: "http://localhost:1", access: nil)
        }
        #expect(accounts.record == nil && secrets.saved.isEmpty)
    }

    @Test func lapseThenSignInAgain() async throws {
        defer { try? FileManager.default.removeItem(at: directory.url) }
        let accounts = controller()
        let syncer = SyncController(accounts: accounts)
        try await signIn(accounts)
        try await sync(syncer)
        #expect(syncer.problem == nil)
        let count = try #require(try accounts.account?.library.recentRids().count)
        #expect(count > 0)

        // 在别处吊销了会话
        let id = try #require(accounts.record?.id)
        let device = secrets.saved[id]?.deviceToken
        #expect(device != nil)
        let token = try #require(secrets.saved[id]?.sessionToken)
        let revoked = logout(transport: URLSessionTransport(), origin: url, access: nil, sessionToken: token)
        #expect(revoked)
        try await sync(syncer)
        #expect(accounts.record?.needsLogin == true && secrets.saved[id]?.sessionToken == nil)
        #expect(try accounts.account?.library.recentRids().count == count)

        // 重新打开还看得到，登录之后接着用原来的库
        let reopened = controller()
        #expect(try reopened.restore())
        let key = secrets.saved[id]?.storeKey
        try await signIn(reopened)
        #expect(secrets.saved[id]?.storeKey == key && reopened.record?.needsLogin == false)
        #expect(try reopened.account?.library.recentRids().count == count)

        // 再失效，满 7 天清掉
        try reopened.sessionLapsed()
        clock.now += InstanceRecord.lapsedKeep - 1
        try reopened.purgeLapsed()
        #expect(reopened.account != nil)
        clock.now += 1
        try reopened.purgeLapsed()
        #expect(reopened.account == nil && reopened.record?.origin == accounts.record?.origin)
        #expect(try !controller().restore())
        #expect(secrets.saved[id]?.storeKey != key)
    }

    @Test func logoutKeepsOnlyTheAddress() async throws {
        defer { try? FileManager.default.removeItem(at: directory.url) }
        let accounts = controller()
        try await signIn(accounts)
        let id = try #require(accounts.record?.id)
        let path = try directory.storePath(id)
        #expect(try await accounts.logout())
        #expect(accounts.account == nil && !FileManager.default.fileExists(atPath: path))
        #expect(secrets.saved[id]?.sessionToken == nil && secrets.saved[id]?.deviceToken != nil)
        #expect(try !controller().restore())
    }
}
