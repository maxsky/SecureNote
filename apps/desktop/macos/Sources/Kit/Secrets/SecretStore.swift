import Foundation
import SecureNoteCore

/// 一个实例的机密。整份存成钥匙串里的一项：系统要问用户时只问一次
public struct Secrets: Codable, Equatable, Sendable {
    /// 会话失效、登出之后没有
    public var sessionToken: String?
    /// 重新登录时带上，服务端不当成新设备
    public var deviceToken: String?
    /// 本地库的密钥，32 字节
    public var storeKey: Data
    public var accessClientId: String?
    public var accessClientSecret: String?

    public init(
        sessionToken: String?, deviceToken: String?, storeKey: Data, accessClientId: String? = nil,
        accessClientSecret: String? = nil
    ) {
        self.sessionToken = sessionToken
        self.deviceToken = deviceToken
        self.storeKey = storeKey
        self.accessClientId = accessClientId
        self.accessClientSecret = accessClientSecret
    }

    public var access: AccessToken? {
        guard let accessClientId, let accessClientSecret else { return nil }
        return AccessToken(clientId: accessClientId, clientSecret: accessClientSecret)
    }

    /// 32 字节的随机密钥
    public static func newStoreKey() -> Data {
        var generator = SystemRandomNumberGenerator()
        return Data((0..<32).map { _ in UInt8.random(in: .min ... .max, using: &generator) })
    }
}

public protocol SecretStore: Sendable {
    func load(_ instanceId: String) throws -> Secrets?
    func save(_ secrets: Secrets, for instanceId: String) throws
    func delete(_ instanceId: String) throws
}
