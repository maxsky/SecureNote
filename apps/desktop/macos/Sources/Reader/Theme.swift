import AppKit
import SecureNoteKit

/// 颜色和字号，和网页一样（packages/editor/src/styles/editor.css）。颜色都跟着明暗变
enum Theme {
    static let fontSize: CGFloat = 15
    /// 行高 1.7 倍，代码 1.55 倍
    static let lineHeight: CGFloat = 1.7
    static let codeLineHeight: CGFloat = 1.55
    /// 块与块之间
    static let gap: CGFloat = 11
    /// 列表项、单元格里的块之间
    static let tightGap: CGFloat = 5
    static let indent: CGFloat = 24
    static let headingScale: [CGFloat] = [1.7, 1.4, 1.2, 1.05]

    static let text = dynamic(0x1f2328, 0xe6edf3)
    static let muted = dynamic(0x656d76, 0x9198a1)
    static let border = dynamic(0xd0d7de, 0x3d444d)
    static let surface = dynamic(0xf6f8fa, 0x262a30)
    static let accent = dynamic(0x2563eb, 0x6ea8fe)
    static let danger = dynamic(0xc62828, 0xff7b72)
    static let codeBackground = dynamic(0xf3f4f6, 0x2a2d32)

    private static let tokens: [String: NSColor] = [
        "keyword": dynamic(0xa626a4, 0xc678dd), "string": dynamic(0x2f7d32, 0x98c379),
        "comment": dynamic(0x656d76, 0x8b949e), "number": dynamic(0xa65c00, 0xd19a66),
        "title": dynamic(0x2f5fd0, 0x61afef), "type": dynamic(0x7d6600, 0xe5c07b),
        "attr": dynamic(0xc8402c, 0xe06c75), "builtin": dynamic(0x0b72a8, 0x56b6c2),
        "meta": dynamic(0x57606a, 0x9198a1),
    ]
    private static let textPresets: [String: NSColor] = [
        "red": dynamic(0xcf222e, 0xff7b72), "orange": dynamic(0xbc4c00, 0xffa657),
        "yellow": dynamic(0x9a6700, 0xe3b341), "green": dynamic(0x1a7f37, 0x7ee787),
        "blue": dynamic(0x0969da, 0x79c0ff), "purple": dynamic(0x8250df, 0xd2a8ff),
        "gray": dynamic(0x6e7781, 0x9198a1),
    ]
    private static let highlightPresets: [String: NSColor] = [
        "yellow": dynamic(0xfff1a8, 0x6b5a12), "red": dynamic(0xffd8d3, 0x5c2522),
        "orange": dynamic(0xffe2c2, 0x5a3618), "green": dynamic(0xd3f5dc, 0x1f4a2c),
        "blue": dynamic(0xd6e8ff, 0x1d3a5f), "purple": dynamic(0xeadcff, 0x3d2a5c),
        "gray": dynamic(0xe6e8eb, 0x3a3f47),
    ]

    static func token(_ name: String) -> NSColor { tokens[name] ?? text }

    static func textColor(_ color: NoteColor) -> NSColor? { resolve(color, textPresets) }

    static func highlight(_ color: NoteColor) -> NSColor? { resolve(color, highlightPresets) }

    private static func resolve(_ color: NoteColor, _ presets: [String: NSColor]) -> NSColor? {
        switch color {
        case .preset(let name): return presets[name]
        case .custom(let light, let dark):
            guard let light = UInt32(light.dropFirst(), radix: 16), let dark = UInt32(dark.dropFirst(), radix: 16)
            else { return nil }
            return dynamic(light, dark)
        }
    }

    private static func dynamic(_ light: UInt32, _ dark: UInt32) -> NSColor {
        NSColor(name: nil) { $0.isDark ? NSColor(rgb: dark) : NSColor(rgb: light) }
    }
}

extension NSAppearance {
    var isDark: Bool { bestMatch(from: [.aqua, .darkAqua]) == .darkAqua }
}

extension NSColor {
    fileprivate convenience init(rgb: UInt32) {
        let channel = { (shift: UInt32) in CGFloat((rgb >> shift) & 0xff) / 255 }
        self.init(srgbRed: channel(16), green: channel(8), blue: channel(0), alpha: 1)
    }
}

/// 一段文字的字体：粗、斜、等宽可以叠加
struct FontSpec: Hashable {
    var size: CGFloat
    var isBold = false
    var isItalic = false
    var isCode = false

    var font: NSFont {
        let weight: NSFont.Weight = isBold ? .semibold : .regular
        let base =
            isCode
            ? NSFont.monospacedSystemFont(ofSize: size * 0.9, weight: weight)
            : NSFont.systemFont(ofSize: size, weight: weight)
        guard isItalic else { return base }
        return NSFont(
            descriptor: base.fontDescriptor.withSymbolicTraits(base.fontDescriptor.symbolicTraits.union(.italic)),
            size: base.pointSize) ?? base
    }
}
