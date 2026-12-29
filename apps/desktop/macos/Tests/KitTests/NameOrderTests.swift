import Testing

@testable import SecureNoteKit

@Suite("名称的顺序，和网页的 compareNames 一样")
struct NameOrderTests {
    private func sorted(_ names: [String]) -> [String] {
        names.sorted { NameKey($0).compare(NameKey($1)) == .orderedAscending }
    }

    @Test("数字、英文在中文前面，中文按拼音，数字按数值")
    func order() {
        #expect(
            sorted(["生活", "Projects", "第 10 章", "2026 年", "apple", "工作", "第 2 章", "菜谱"])
                == ["2026 年", "apple", "Projects", "菜谱", "第 2 章", "第 10 章", "工作", "生活"])
    }

    @Test("不分大小写和重音；空的在最前")
    func same() {
        #expect(NameKey("ABC").compare(NameKey("abc")) == .orderedSame)
        #expect(NameKey("Café").compare(NameKey("cafe")) == .orderedSame)
        #expect(NameKey("").compare(NameKey("a")) == .orderedAscending)
        #expect(NameKey("").compare(NameKey("")) == .orderedSame)
    }
}
