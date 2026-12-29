import Foundation
import Testing

@testable import SecureNoteKit

@Suite("文案和时间")
struct TextTests {
    /// 2026-12-24 12:00 UTC
    private let now = Date(timeIntervalSince1970: 1_798_113_600)

    @Test func times() {
        let time = TimeFormat(utc: true)
        func milliseconds(_ offset: Double) -> Int64 { Int64((now.timeIntervalSince1970 + offset) * 1000) }
        #expect(time.list(milliseconds(-3600), now: now) == "11:00")
        #expect(time.list(milliseconds(-86400), now: now) == "12-23")
        #expect(time.list(milliseconds(-365 * 86400), now: now) == "2025-12-24")
        #expect(time.full(milliseconds(0)) == "2026-12-24 12:00 UTC")
        #expect(!TimeFormat(utc: false).full(milliseconds(0)).contains("UTC"))
    }

    @Test func waits() {
        #expect(Texts.zh.wait(nil) == "1 分钟")
        #expect(Texts.zh.wait(0) == "1 分钟")
        #expect(Texts.zh.wait(61) == "2 分钟")
        #expect(Texts.zh.wait(7200) == "2 小时")
        #expect(Texts.en.wait(60) == "1 minute")
        #expect(Texts.en.wait(.max).hasSuffix("hours"))
    }

    @Test func languages() {
        #expect(Texts.forLanguage("zh-CN").language == "zh")
        #expect(Texts.forLanguage("en").language == "en")
        #expect(Texts.forLanguage("fr").language == "en")
        #expect(Texts.zh.accessHelpPage.path().hasPrefix("/zh/help/"))
        #expect(Texts.en.accessHelpPage.path().hasPrefix("/help/"))
    }

    @Test("人机验证的小进程给的结果")
    func humanCheck() {
        func outcome(_ text: String) -> HumanCheck.Outcome { HumanCheck.outcome(Data(text.utf8)) }
        #expect(outcome(#"{"type":"token","token":"abc"}"#) == .token("abc"))
        #expect(outcome(#"{"type":"disabled"}"#) == .disabled)
        for bad in ["", "{", #"{"type":"token"}"#, #"{"type":"token","token":""}"#, #"{"type":"other"}"#] {
            #expect(outcome(bad) == .cancelled)
        }
        #expect(outcome(#"{"type":"token","token":"\#(String(repeating: "a", count: 2049))"}"#) == .cancelled)
    }

    @Test("实例前面有 Access 时的人机验证页：选项和 Web 一致，不请求实例，站点密钥跑不出脚本")
    func localCheckPage() throws {
        let page = try LocalCheckPage.html(siteKey: "0x4site", dark: false, language: "zh")
        #expect(page.contains(#"{"action":"login","language":"zh-cn","sitekey":"0x4site","theme":"light"}"#))
        #expect(page.components(separatedBy: "https://").count == 2)
        #expect(!page.contains("fetch("))
        let evil = try LocalCheckPage.html(siteKey: "</script><img>", dark: true, language: "en")
        #expect(!evil.contains("<img>"))
    }
}
