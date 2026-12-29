import Foundation

/// 名称的顺序，规则和网页的 `compareNames` 一样：数字和英文在中文前面，中文按拼音，数字按数值，不分大小写。
/// 先切成「一段汉字」「一段别的」，再逐段比较
struct NameKey {
    private let runs: [(isHan: Bool, text: String)]

    init(_ name: String) {
        var runs: [(isHan: Bool, text: String)] = []
        for character in name {
            let isHan = character.unicodeScalars.first.map(Self.isHan) ?? false
            if let last = runs.indices.last, runs[last].isHan == isHan {
                runs[last].text.append(character)
            } else {
                runs.append((isHan, String(character)))
            }
        }
        self.runs = runs
    }

    private static let locale = Locale(identifier: "zh-Hans-CN")

    func compare(_ other: NameKey) -> ComparisonResult {
        for (mine, theirs) in zip(runs, other.runs) {
            if mine.isHan != theirs.isHan { return mine.isHan ? .orderedDescending : .orderedAscending }
            let order = mine.text.compare(
                theirs.text, options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive, .numeric],
                range: nil, locale: Self.locale)
            if order != .orderedSame { return order }
        }
        if runs.count == other.runs.count { return .orderedSame }
        return runs.count < other.runs.count ? .orderedAscending : .orderedDescending
    }

    /// 汉字：基本区、扩展区、兼容区、部首和「々〇」
    private static func isHan(_ scalar: Unicode.Scalar) -> Bool {
        switch scalar.value {
        case 0x4E00...0x9FFF, 0x3400...0x4DBF, 0x20000...0x323AF, 0xF900...0xFAFF, 0x2E80...0x2FD5, 0x3005, 0x3007,
            0x3021...0x3029, 0x3038...0x303B:
            true
        default: false
        }
    }
}
