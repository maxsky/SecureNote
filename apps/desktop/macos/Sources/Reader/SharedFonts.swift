import AppKit

/// 中文走的是后备字体，系统每换一段就新建一个对象，每个各带约 340 KB 的字宽缓存，一篇长笔记能攒出几十 MB。
/// 所以交给文字视图之前自己先换好，同一种只留一个对象
@MainActor
enum SharedFonts {
    private struct Key: Hashable {
        let name: String
        let size: CGFloat
        /// 斜体靠它（中文没有斜体字形）
        let matrix: [CGFloat]
    }

    private static var fonts: [Key: NSFont] = [:]

    static func settle(_ text: NSMutableAttributedString) {
        // 在草稿上看哪一段会换成什么。不能在原文上换：系统认为相等的字体就不再替换，多出来的对象去不掉
        for (range, font) in substitutes(text) { text.addAttribute(.font, value: font, range: range) }
    }

    private static func substitutes(_ text: NSAttributedString) -> [(NSRange, NSFont)] {
        let whole = NSRange(location: 0, length: text.length)
        let draft = NSMutableAttributedString(string: text.string)
        text.enumerateAttribute(.font, in: whole) { value, range, _ in
            if let value { draft.addAttribute(.font, value: value, range: range) }
        }
        let before = NSAttributedString(attributedString: draft)
        draft.fixFontAttribute(in: whole)
        var found: [(NSRange, NSFont)] = []
        draft.enumerateAttribute(.font, in: whole) { value, range, _ in
            guard let font = value as? NSFont,
                font != before.attribute(.font, at: range.location, effectiveRange: nil) as? NSFont
            else { return }
            let key = Key(
                name: font.fontName, size: font.pointSize,
                matrix: Array(UnsafeBufferPointer(start: font.matrix, count: 6)))
            let shared = fonts[key] ?? font
            fonts[key] = shared
            found.append((range, shared))
        }
        return found
    }
}
