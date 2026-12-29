import AppKit
import SecureNoteKit
import SwiftMath

/// 公式。按矢量画，明暗换了重排一次颜色
final class MathCell: NSTextAttachmentCell, SpokenCell {
    private let latex: String
    private let isBlock: Bool
    private let size: CGFloat
    /// 排版的回调没有标明在主线程，实际都在
    private nonisolated(unsafe) var picture: NSImage
    private var isDark = false
    private let descent: CGFloat

    var spoken: Spoken { Spoken(label: latex) }

    /// KaTeX 那边也是这么长（packages/editor/src/viewer/lazy.ts）
    private static let maxLength = 10_000
    /// 排版是递归的：套得太深的不画，免得把栈撑爆
    private static let maxDepth = 60

    /// 画不出来（不认识的命令、太长）时为空
    init?(latex: String, isBlock: Bool, size: CGFloat) {
        guard !latex.isEmpty, latex.utf16.count <= Self.maxLength, Self.depth(latex) <= Self.maxDepth,
            !Self.hasDoubleScript(latex), let (image, descent) = Self.render(latex, isBlock, size, isDark: false)
        else { return nil }
        self.latex = latex
        self.isBlock = isBlock
        self.size = size
        self.picture = image
        self.descent = descent
        super.init()
    }

    @available(*, unavailable)
    required init(coder: NSCoder) { fatalError() }

    private static func render(
        _ latex: String, _ isBlock: Bool, _ size: CGFloat, isDark: Bool
    ) -> (NSImage, CGFloat)? {
        var color = NSColor.black
        NSAppearance(named: isDark ? .darkAqua : .aqua)?.performAsCurrentDrawingAppearance {
            color = Theme.text.usingColorSpace(.sRGB) ?? .black
        }
        // KaTeX 的字号是正文的 1.21 倍
        var math = MathImage(
            latex: latex, fontSize: size * 1.21, textColor: color, labelMode: isBlock ? .display : .text)
        guard case (nil, let image?, let layout?) = math.asImage() else { return nil }
        return (image, layout.descent)
    }

    /// 花括号、\left、\begin 套了几层
    static func depth(_ latex: String) -> Int {
        var depth = 0
        var deepest = 0
        for part in latex.matches(of: /\\left|\\right|\\begin|\\end|\\.|[{}]/) {
            switch part.output {
            case "{", "\\left", "\\begin": depth += 1
            case "}", "\\right", "\\end": depth -= 1
            default: break
            }
            deepest = max(deepest, depth)
        }
        return deepest
    }

    /// 同一个字上连着两个上标或下标（`x^2^3`）是错的。SwiftMath 会悄悄并成一个，看着像 23 次方，
    /// 所以交给 KaTeX 去报错
    static func hasDoubleScript(_ latex: String) -> Bool {
        struct Level {
            var used: Set<Substring> = []
            var isArgument = false
        }
        var levels = [Level()]
        for part in latex.matches(of: /\\[A-Za-z]+|\\.|\S/) {
            let token = part.output
            switch token {
            case "^", "_":
                guard levels[levels.count - 1].used.insert(token).inserted else { return true }
                levels[levels.count - 1].isArgument = true
            case "{": levels.append(Level())
            case "'": break
            default:
                if token == "}", levels.count > 1 { levels.removeLast() }
                // 刚写完的是上下标的内容，还在同一个字上；不然就是换了一个字
                if levels[levels.count - 1].isArgument {
                    levels[levels.count - 1].isArgument = false
                } else {
                    levels[levels.count - 1].used = []
                }
            }
        }
        return false
    }

    override func cellSize() -> NSSize { picture.size }

    override func cellBaselineOffset() -> NSPoint { NSPoint(x: 0, y: -descent.rounded(.up)) }

    override func cellFrame(
        for container: NSTextContainer, proposedLineFragment line: NSRect, glyphPosition: NSPoint, characterIndex: Int
    ) -> NSRect {
        // 比一行还宽的缩到一行里：阅读视图不横向滚动
        let scale = min(1, max(line.width, 40) / max(picture.size.width, 1))
        return NSRect(
            x: 0, y: cellBaselineOffset().y * scale, width: picture.size.width * scale,
            height: picture.size.height * scale)
    }

    override func draw(withFrame frame: NSRect, in view: NSView?) {
        let dark = NSAppearance.currentDrawing().isDark
        if dark != isDark, let (next, _) = Self.render(latex, isBlock, size, isDark: dark) {
            picture = next
            isDark = dark
        }
        picture.draw(in: frame, from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
    }
}

/// 分隔线：和一行一样宽
final class RuleCell: NSTextAttachmentCell {
    override func cellFrame(
        for container: NSTextContainer, proposedLineFragment line: NSRect, glyphPosition: NSPoint, characterIndex: Int
    ) -> NSRect {
        NSRect(x: 0, y: 4, width: max(line.width - glyphPosition.x, 1), height: 1)
    }

    override func draw(withFrame frame: NSRect, in view: NSView?) {
        Theme.border.setFill()
        frame.fill()
    }
}

/// 任务项的勾选框，只看不能点
final class CheckboxCell: NSTextAttachmentCell, SpokenCell {
    private let isChecked: Bool

    init(isChecked: Bool) {
        self.isChecked = isChecked
        super.init()
    }

    var spoken: Spoken { Spoken(role: .checkBox, label: "", value: isChecked ? 1 : 0) }

    @available(*, unavailable)
    required init(coder: NSCoder) { fatalError() }

    override func cellSize() -> NSSize { NSSize(width: 15, height: 15) }

    override func cellBaselineOffset() -> NSPoint { NSPoint(x: 0, y: -2.5) }

    override func draw(withFrame frame: NSRect, in view: NSView?) {
        let color = isChecked ? Theme.accent : Theme.muted
        let configuration = NSImage.SymbolConfiguration(pointSize: 14, weight: .regular)
            .applying(.init(paletteColors: isChecked ? [.white, color] : [color]))
        NSImage(systemSymbolName: isChecked ? "checkmark.square.fill" : "square", accessibilityDescription: nil)?
            .withSymbolConfiguration(configuration)?
            .draw(in: frame, from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
    }
}
