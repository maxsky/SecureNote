import AppKit

extension NSAttributedString.Key {
    /// 行内代码、高亮的底色：按字的高度画圆角，不是整行高（ReaderLayoutManager）
    static let inlineFill = NSAttributedString.Key("sn.inlineFill")
    /// 列表符号，值是复制成纯文本时的写法
    static let marker = NSAttributedString.Key("sn.marker")
    /// 复制成纯文本时代替附件（公式、图片）的文字
    static let plainText = NSAttributedString.Key("sn.plainText")
    /// 所在的代码块，值是 CodeRegion
    static let codeRegion = NSAttributedString.Key("sn.codeRegion")
}

/// 一个代码块：悬停时显示语言名和「复制」
final class CodeRegion: NSObject {
    let text: String
    let label: String
    let block: NSTextBlock

    init(text: String, label: String, block: NSTextBlock) {
        self.text = text
        self.label = label
        self.block = block
    }
}

struct InlineFill {
    let color: NSColor
    let radius: CGFloat
    let padding: CGFloat
}

/// 占满一行的一个框。单独的 NSTextBlock 在 TextKit 里不生效，所以是只有一格的表格
class FrameBlock: NSTextTableBlock {
    init() {
        let table = NSTextTable()
        table.numberOfColumns = 1
        super.init(table: table, startingRow: 0, rowSpan: 1, startingColumn: 0, columnSpan: 1)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }
}

/// 表格：列宽按内容，放不下时宽的几列分着让。系统自己的算法总是撑满整行
final class ReaderTable: NSTextTable {
    /// 每列不换行要多宽（内容，不含内边距和边框）
    var natural: [CGFloat] = []
    /// 弱引用：单元格持有表格，反过来再持有就都释放不掉了
    private let cells = NSHashTable<NSTextTableBlock>.weakObjects()
    /// 一格左右的内边距和边框
    static let chrome: CGFloat = 21
    private var fitted: CGFloat = -1

    override func rect(
        for block: NSTextTableBlock, layoutAt point: NSPoint, in rect: NSRect, textContainer: NSTextContainer,
        characterRange: NSRange
    ) -> NSRect {
        fit(rect.width)
        return super.rect(
            for: block, layoutAt: point, in: rect, textContainer: textContainer, characterRange: characterRange)
    }

    func add(_ cell: NSTextTableBlock) { cells.add(cell) }

    private func fit(_ available: CGFloat) {
        guard available != fitted else { return }
        fitted = available
        let widths = Self.columns(natural, fitting: available - CGFloat(natural.count) * Self.chrome)
        for cell in cells.allObjects {
            let columns = widths[cell.startingColumn..<cell.startingColumn + cell.columnSpan]
            let width = columns.reduce(0, +) + CGFloat(cell.columnSpan - 1) * Self.chrome
            cell.setContentWidth(width, type: .absoluteValueType)
        }
    }

    /// 放得下就按内容；放不下时窄的几列照旧，剩下的平分
    static func columns(_ natural: [CGFloat], fitting available: CGFloat) -> [CGFloat] {
        var left = max(available, CGFloat(natural.count) * 24)
        guard natural.reduce(0, +) > left else { return natural }
        var widths = natural
        let order = natural.indices.sorted { natural[$0] < natural[$1] }
        for (position, column) in order.enumerated() {
            widths[column] = min(natural[column], (left / CGFloat(order.count - position)).rounded(.down))
            left -= widths[column]
        }
        return widths
    }
}

/// 圆角的底色，用在代码块上
final class RoundedBlock: FrameBlock {
    let fill: NSColor

    init(fill: NSColor) {
        self.fill = fill
        super.init()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override func drawBackground(
        withFrame frame: NSRect, in controlView: NSView?, characterRange: NSRange, layoutManager: NSLayoutManager
    ) {
        fill.setFill()
        // frame 含外边距，底色只画到边框为止
        let bounds = NSRect(
            x: frame.minX + width(for: .margin, edge: .minX), y: frame.minY + width(for: .margin, edge: .minY),
            width: frame.width - width(for: .margin, edge: .minX) - width(for: .margin, edge: .maxX),
            height: frame.height - width(for: .margin, edge: .minY) - width(for: .margin, edge: .maxY))
        NSBezierPath(roundedRect: bounds, xRadius: 6, yRadius: 6).fill()
    }
}

/// 行内底色按字的高度画。系统的 backgroundColor 会把行距也涂上
final class ReaderLayoutManager: NSLayoutManager {
    override func drawBackground(forGlyphRange glyphs: NSRange, at origin: NSPoint) {
        super.drawBackground(forGlyphRange: glyphs, at: origin)
        guard let storage = textStorage else { return }
        let characters = characterRange(forGlyphRange: glyphs, actualGlyphRange: nil)
        storage.enumerateAttribute(.inlineFill, in: characters) { value, range, _ in
            guard let fill = value as? InlineFill,
                let font = storage.attribute(.font, at: range.location, effectiveRange: nil) as? NSFont
            else { return }
            fill.color.setFill()
            let run = glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            enumerateLineFragments(forGlyphRange: run) { line, _, container, lineGlyphs, _ in
                let part = NSIntersectionRange(lineGlyphs, run)
                guard part.length > 0 else { return }
                let box = self.boundingRect(forGlyphRange: part, in: container)
                let baseline = line.minY + self.location(forGlyphAt: part.location).y
                let rect = NSRect(
                    x: box.minX - fill.padding, y: baseline - font.ascender - 1, width: box.width + 2 * fill.padding,
                    height: font.ascender - font.descender + 2
                ).offsetBy(dx: origin.x, dy: origin.y)
                NSBezierPath(roundedRect: rect, xRadius: fill.radius, yRadius: fill.radius).fill()
            }
        }
    }
}
