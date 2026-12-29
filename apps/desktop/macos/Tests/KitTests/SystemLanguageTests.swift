import Foundation
import Testing

@testable import SecureNoteKit

@Suite("系统自带文字的语言")
struct SystemLanguageTests {
    @Test func followsTheInstanceAndKeepsOtherSettings() throws {
        let domain = "securenote-test-\(UUID().uuidString)"
        let defaults = UserDefaults.standard
        defer { defaults.removePersistentDomain(forName: domain) }
        defaults.setPersistentDomain(["other": 1], forName: domain)
        func languages() -> [String]? { defaults.persistentDomain(forName: domain)?["AppleLanguages"] as? [String] }

        SystemLanguage.follow("zh-CN", domain: domain)
        #expect(languages() == ["zh-Hans"])
        SystemLanguage.follow("en", domain: domain)
        #expect(languages() == ["en"])
        SystemLanguage.follow(nil, domain: domain)
        #expect(languages() == nil)
        #expect(defaults.persistentDomain(forName: domain)?["other"] as? Int == 1)
    }
}
