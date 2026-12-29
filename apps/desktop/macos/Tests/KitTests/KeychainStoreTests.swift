import Foundation
import Security
import Testing

@testable import SecureNoteKit

/// 用临时建的钥匙串，不碰登录钥匙串
@Suite("钥匙串")
struct KeychainStoreTests {
    @available(macOS, deprecated: 10.10, message: "文件钥匙串只有旧接口能建")
    @Test func roundTrip() throws {
        let path = FileManager.default.temporaryDirectory.appending(path: "sn-\(UUID()).keychain").path()
        var created: SecKeychain?
        #expect(SecKeychainCreate(path, 4, "test", false, nil, &created) == errSecSuccess)
        let keychain = try #require(created)
        defer { SecKeychainDelete(keychain) }

        let store = KeychainStore(service: "sn-test", keychain: keychain)
        #expect(try store.load("a") == nil)
        try store.delete("a")
        var secrets = Secrets(sessionToken: "t", deviceToken: nil, storeKey: Secrets.newStoreKey())
        try store.save(secrets, for: "a")
        #expect(try store.load("a") == secrets)
        secrets.sessionToken = nil
        secrets.accessClientId = "id"
        try store.save(secrets, for: "a")
        #expect(try store.load("a") == secrets)
        #expect(try store.load("b") == nil)
        try store.delete("a")
        #expect(try store.load("a") == nil)
    }
}
