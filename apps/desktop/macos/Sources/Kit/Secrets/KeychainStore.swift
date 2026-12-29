import Foundation
import Security

public struct KeychainError: Error, Equatable {
    public let status: OSStatus
}

/// 存在登录钥匙串里，不同步到 iCloud。
///
/// 用的是按签名认程序的那一种钥匙串：数据保护钥匙串要开发者账号发的权限，自签的程序用不了。
/// 所以签名变了（重新临时签名）之后第一次读，系统会问用户。
public struct KeychainStore: SecretStore {
    private let service: String
    /// 为空时用登录钥匙串；测试里是临时建的一个
    private nonisolated(unsafe) let keychain: SecKeychain?

    public init(service: String = "cc.maxsky.securenote.desktop", keychain: SecKeychain? = nil) {
        self.service = service
        self.keychain = keychain
    }

    public func load(_ instanceId: String) throws -> Secrets? {
        var query = item(instanceId)
        query[kSecReturnData] = true
        query[kSecMatchLimit] = kSecMatchLimitOne
        var found: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &found)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = found as? Data else { throw KeychainError(status: status) }
        return try JSONDecoder().decode(Secrets.self, from: data)
    }

    public func save(_ secrets: Secrets, for instanceId: String) throws {
        let data = try JSONEncoder().encode(secrets)
        var status = SecItemUpdate(item(instanceId) as CFDictionary, [kSecValueData: data] as CFDictionary)
        if status == errSecItemNotFound {
            var new = item(instanceId)
            new[kSecMatchSearchList] = nil
            new[kSecUseKeychain] = keychain
            new[kSecValueData] = data
            new[kSecAttrLabel] = "SecureNote"
            status = SecItemAdd(new as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw KeychainError(status: status) }
    }

    public func delete(_ instanceId: String) throws {
        let status = SecItemDelete(item(instanceId) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw KeychainError(status: status) }
    }

    private func item(_ instanceId: String) -> [CFString: Any] {
        var item: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: instanceId,
        ]
        if let keychain { item[kSecMatchSearchList] = [keychain] }
        return item
    }
}
