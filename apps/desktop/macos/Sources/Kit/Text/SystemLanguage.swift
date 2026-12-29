import Foundation

/// 查找栏、右键菜单、「预览」这些系统自带的文字也跟实例的语言走，不和界面混着两种。系统在程序启动时读它，改了下次打开生效
public enum SystemLanguage {
    private static let key = "AppleLanguages"

    /// 没有实例时撤掉，跟系统
    public static func follow(_ language: String?, domain: String, in defaults: UserDefaults = .standard) {
        var values = defaults.persistentDomain(forName: domain) ?? [:]
        let wanted = language.map { [$0.hasPrefix("zh") ? "zh-Hans" : "en"] }
        guard values[key] as? [String] != wanted else { return }
        values[key] = wanted
        defaults.setPersistentDomain(values, forName: domain)
    }
}
