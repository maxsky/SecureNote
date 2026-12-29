import AppKit
import SecureNoteKit

/// 节点 → 排好样式的文字。间距、缩进照网页的样式（packages/editor/src/styles/editor.css）
@MainActor
struct Renderer {
    let texts: Texts
    /// 媒体怎么显示：直接加载，还是一个框
    let mediaCell: (Media) -> MediaCell
    /// 图表，和自己画不了的公式
    let drawingCell: (Drawing.Kind, _ source: String, _ fontSize: CGFloat) -> DrawingCell

    /// 一个块所在的位置：在哪些引用、单元格里，缩进多少，前面空多少
    private struct Context {
        var blocks: [NSTextBlock] = []
        var indent: CGFloat = 0
        var gap = Theme.gap
        var font = FontSpec(size: Theme.fontSize)
        var color = Theme.text
        var isStruck = false
        var alignment = NSTextAlignment.natural
        var bulletDepth = 0
        /// 接下来的第一段要带上的列表符号
        var marker: Marker?
    }

    private static let markerFont = NSFont.monospacedDigitSystemFont(ofSize: Theme.fontSize, weight: .regular)

    private struct Marker {
        let text: NSAttributedString
        let plain: String
    }

    func render(_ nodes: [ReaderNode], isFirst: Bool) -> NSAttributedString {
        let out = NSMutableAttributedString()
        var context = Context()
        blocks(nodes, &context, isFirst: isFirst, to: out)
        SharedFonts.settle(out)
        return out
    }

    // MARK: 块

    private func blocks(
        _ nodes: [ReaderNode], _ context: inout Context, isFirst: Bool, to out: NSMutableAttributedString
    ) {
        for (index, node) in nodes.enumerated() {
            block(node, &context, gap: isFirst && index == 0 ? 0 : context.gap, to: out)
        }
    }

    private func block(_ node: ReaderNode, _ context: inout Context, gap: CGFloat, to out: NSMutableAttributedString) {
        switch node {
        case .paragraph(let content):
            paragraph(inline(content, context), &context, gap: gap, to: out)
        case .heading(let level, let content):
            var inner = context
            inner.font.size = Theme.fontSize * Theme.headingScale[min(max(level, 1), 4) - 1]
            inner.font.isBold = true
            paragraph(
                inline(content, inner), &context, gap: gap + (gap > 0 ? inner.font.size * 0.4 : 0), lineHeight: 1.35,
                size: inner.font.size, to: out)
        case .quote(let content): quote(content, &context, gap: gap, to: out)
        case .bulletList(let items):
            let symbol = ["•", "◦", "▪"][min(context.bulletDepth, 2)]
            list(items, context, gap: gap, isBullet: true, to: out) { _ in symbol }
        case .orderedList(let start, let items):
            list(items, context, gap: gap, isBullet: false, to: out) { "\(start &+ $0)." }
        case .taskList(let items): list(items, context, gap: gap, isBullet: false, to: out) { _ in "" }
        case .listItem(let content), .taskItem(_, let content), .row(let content), .cell(_, let content):
            // 正常只出现在列表、表格里；单独出现时照样显示内容
            blocks(content, &context, isFirst: gap == 0, to: out)
        case .code(let code) where code.isDiagram && !code.text.isEmpty && DrawingCell.accepts(.diagram, code.text):
            var inner = context
            inner.alignment = .center
            let cell = drawingCell(.diagram, code.text, Theme.fontSize)
            let plain = "```mermaid\n\(code.text)\n```"
            paragraph(attachment(cell, plain: plain, context), &inner, gap: gap, lineHeight: 1, to: out)
            context.marker = nil
        case .code(let code): self.code(code, &context, gap: gap, to: out)
        case .table(let rows): table(rows, &context, gap: gap, to: out)
        case .rule:
            paragraph(attachment(RuleCell(), plain: "---", context), &context, gap: gap, to: out)
        case .math(let latex, isBlock: true):
            var inner = context
            inner.alignment = .center
            paragraph(math(latex, isBlock: true, context), &inner, gap: gap, lineHeight: 1, to: out)
        case .media(let media):
            let plain = media.name ?? ""
            let cell = mediaCell(media)
            paragraph(attachment(cell, plain: plain, context), &context, gap: gap, lineHeight: 1, to: out)
        case .text, .lineBreak, .math, .unknown:
            paragraph(inline([node], context), &context, gap: gap, to: out)
        }
    }

    private func paragraph(
        _ content: NSAttributedString, _ context: inout Context, gap: CGFloat, lineHeight: CGFloat = Theme.lineHeight,
        size: CGFloat = Theme.fontSize, to out: NSMutableAttributedString
    ) {
        let start = out.length
        let marker = context.marker
        context.marker = nil
        if let marker {
            let text = NSMutableAttributedString(string: "\t", attributes: base(context))
            text.append(marker.text)
            text.append(NSAttributedString(string: "\t", attributes: base(context)))
            let whole = NSRange(location: 0, length: text.length)
            text.addAttribute(.marker, value: marker.plain, range: whole)
            text.removeAttribute(.strikethroughStyle, range: whole)
            out.append(text)
        }
        out.append(content)
        out.append(NSAttributedString(string: "\n", attributes: base(context)))
        let style = style(context, gap: gap, lineHeight: lineHeight, size: size)
        if marker != nil {
            style.firstLineHeadIndent = 0
            style.tabStops = [
                NSTextTab(textAlignment: .right, location: context.indent - 7),
                NSTextTab(textAlignment: .left, location: context.indent),
            ]
        }
        out.addAttribute(.paragraphStyle, value: style, range: NSRange(location: start, length: out.length - start))
    }

    private func style(
        _ context: Context, gap: CGFloat, lineHeight: CGFloat, size: CGFloat
    ) -> NSMutableParagraphStyle {
        let style = NSMutableParagraphStyle()
        style.textBlocks = context.blocks
        style.paragraphSpacingBefore = gap
        style.firstLineHeadIndent = context.indent
        style.headIndent = context.indent
        // 系统字体自己的行高约 1.2 倍，差的补成行距
        style.lineSpacing = max(0, (size * (lineHeight - 1.2)).rounded())
        style.alignment = context.alignment
        style.defaultTabInterval = 28
        return style
    }

    private func quote(
        _ content: [ReaderNode], _ context: inout Context, gap: CGFloat, to out: NSMutableAttributedString
    ) {
        let block = FrameBlock()
        block.setWidth(3, type: .absoluteValueType, for: .border, edge: .minX)
        block.setBorderColor(Theme.border, for: .minX)
        block.setWidth(14, type: .absoluteValueType, for: .padding, edge: .minX)
        place(block, context, gap: gap)
        var inner = nested(context, in: block)
        inner.color = Theme.muted
        blocks(content.isEmpty ? [.paragraph([])] : content, &inner, isFirst: true, to: out)
        context.marker = nil
    }

    private func place(_ block: NSTextBlock, _ context: Context, gap: CGFloat) {
        block.setWidth(gap, type: .absoluteValueType, for: .margin, edge: .minY)
        block.setWidth(context.indent, type: .absoluteValueType, for: .margin, edge: .minX)
    }

    /// 进到一个块里面：缩进由块的外边距管，里面从头算
    private func nested(_ context: Context, in block: NSTextBlock) -> Context {
        var inner = context
        inner.blocks.append(block)
        inner.indent = 0
        return inner
    }

    private func list(
        _ items: [ReaderNode], _ context: Context, gap: CGFloat, isBullet: Bool, to out: NSMutableAttributedString,
        symbol: (Int) -> String
    ) {
        // 序号的位数多时多缩进一些
        let widest = (symbol(items.count - 1) as NSString).size(withAttributes: [.font: Self.markerFont]).width
        let indent = max(Theme.indent, (widest + 9).rounded(.up))
        for (index, item) in items.enumerated() {
            var inner = context
            inner.indent += indent
            inner.gap = Theme.tightGap
            if isBullet { inner.bulletDepth += 1 }
            let content: [ReaderNode]
            switch item {
            case .taskItem(let isChecked, let nodes):
                inner.marker = Marker(
                    text: attachment(CheckboxCell(isChecked: isChecked), plain: "", inner),
                    plain: isChecked ? "[x] " : "[ ] ")
                if isChecked {
                    inner.color = Theme.muted
                    inner.isStruck = true
                }
                content = nodes
            case .listItem(let nodes):
                let text = symbol(index)
                var attributes = base(inner)
                attributes[.font] = Self.markerFont
                inner.marker = Marker(
                    text: NSAttributedString(string: text, attributes: attributes),
                    plain: isBullet ? "- " : "\(text) ")
                content = nodes
            default: content = [item]
            }
            // 列表项里先是代码块、表格时，符号自己占一行
            if case .paragraph? = content.first {
            } else {
                paragraph(NSAttributedString(), &inner, gap: index == 0 ? gap : Theme.tightGap, to: out)
                blocks(content, &inner, isFirst: false, to: out)
                continue
            }
            for (position, node) in content.enumerated() {
                block(node, &inner, gap: index + position == 0 ? gap : inner.gap, to: out)
            }
        }
    }

    private func code(_ code: CodeBlock, _ context: inout Context, gap: CGFloat, to out: NSMutableAttributedString) {
        let block = RoundedBlock(fill: Theme.codeBackground)
        for edge in [NSRectEdge.minX, .maxX] {
            block.setWidth(14, type: .absoluteValueType, for: .padding, edge: edge)
        }
        for edge in [NSRectEdge.minY, .maxY] {
            block.setWidth(12, type: .absoluteValueType, for: .padding, edge: edge)
        }
        place(block, context, gap: gap)
        var inner = nested(context, in: block)
        inner.font = FontSpec(size: Theme.fontSize, isCode: true)
        inner.color = Theme.text
        inner.isStruck = false
        inner.alignment = .left
        let content = NSMutableAttributedString()
        for run in code.runs ?? [.init(token: "text", text: code.text)] {
            var attributes = base(inner)
            var font = inner.font
            font.isItalic = run.isItalic
            font.isBold = run.isBold
            attributes[.font] = font.font
            attributes[.foregroundColor] = Theme.token(run.token)
            content.append(NSAttributedString(string: run.text, attributes: attributes))
        }
        content.append(NSAttributedString(string: "\n", attributes: base(inner)))
        let style = style(inner, gap: 0, lineHeight: Theme.codeLineHeight, size: Theme.fontSize * 0.9)
        let whole = NSRange(location: 0, length: content.length)
        content.addAttribute(.paragraphStyle, value: style, range: whole)
        content.addAttribute(
            .codeRegion, value: CodeRegion(text: code.text, label: code.label, block: block), range: whole)
        out.append(content)
        context.marker = nil
    }

    private func table(_ rows: [ReaderNode], _ context: inout Context, gap: CGFloat, to out: NSMutableAttributedString)
    {
        let grid = TableGrid(rows)
        guard grid.columns > 0 else { return }
        let table = ReaderTable()
        table.numberOfColumns = grid.columns
        table.natural = Array(repeating: 24, count: grid.columns)
        table.layoutAlgorithm = .fixedLayoutAlgorithm
        table.collapsesBorders = true
        place(table, context, gap: gap)
        for placed in grid.cells {
            let block = NSTextTableBlock(
                table: table, startingRow: placed.row, rowSpan: placed.rowSpan, startingColumn: placed.column,
                columnSpan: placed.columnSpan)
            block.setBorderColor(Theme.border)
            block.setWidth(1, type: .absoluteValueType, for: .border)
            for edge in [NSRectEdge.minX, .maxX] {
                block.setWidth(10, type: .absoluteValueType, for: .padding, edge: edge)
            }
            block.setWidth(6, type: .absoluteValueType, for: .padding, edge: .minY)
            // 行距加在每行下面，底下少留一点才居中
            block.setWidth(2, type: .absoluteValueType, for: .padding, edge: .maxY)
            block.verticalAlignment = .topAlignment
            if placed.cell.isHeader { block.backgroundColor = Theme.surface }
            var inner = nested(context, in: block)
            inner.gap = Theme.tightGap
            if placed.cell.isHeader { inner.font.isBold = true }
            inner.alignment =
                switch placed.cell.align {
                case "center": .center
                case "right": .right
                default: .left
                }
            inner.marker = nil
            let start = out.length
            blocks(placed.content.isEmpty ? [.paragraph([])] : placed.content, &inner, isFirst: true, to: out)
            table.add(block)
            if placed.columnSpan == 1 {
                let text = out.attributedSubstring(from: NSRange(location: start, length: out.length - start))
                table.natural[placed.column] = max(table.natural[placed.column], min(Self.width(text), 600))
            }
        }
        context.marker = nil
    }

    /// 不换行要多宽
    private static func width(_ text: NSAttributedString) -> CGFloat {
        let size = NSSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)
        let plain = NSMutableAttributedString(attributedString: text)
        // 段落样式里带着单元格自己，量的时候去掉
        plain.removeAttribute(.paragraphStyle, range: NSRange(location: 0, length: plain.length))
        return plain.boundingRect(with: size, options: .usesLineFragmentOrigin).width.rounded(.up) + 2
    }

    // MARK: 行内

    private func base(_ context: Context) -> [NSAttributedString.Key: Any] {
        var attributes: [NSAttributedString.Key: Any] = [
            .font: context.font.font, .foregroundColor: context.color,
        ]
        if context.isStruck { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
        return attributes
    }

    private func inline(_ nodes: [ReaderNode], _ context: Context) -> NSAttributedString {
        let out = NSMutableAttributedString()
        for node in nodes {
            switch node {
            case .text(let run): out.append(text(run, context))
            // 同一段里换行
            case .lineBreak: out.append(NSAttributedString(string: "\u{2028}", attributes: base(context)))
            case .math(let latex, _): out.append(math(latex, isBlock: false, context))
            case .media(let media): out.append(attachment(mediaCell(media), plain: media.name ?? "", context))
            case .unknown(let name):
                var attributes = base(context)
                attributes[.foregroundColor] = Theme.muted
                out.append(NSAttributedString(string: texts.unknownContent(name), attributes: attributes))
            default: break
            }
        }
        return out
    }

    private func text(_ run: TextRun, _ context: Context) -> NSAttributedString {
        var attributes = base(context)
        var font = context.font
        if run.style.contains(.bold) { font.isBold = true }
        if run.style.contains(.italic) { font.isItalic = true }
        if run.style.contains(.code) { font.isCode = true }
        if !run.style.isDisjoint(with: [.superscript, .subscript]) {
            attributes[.baselineOffset] = font.size * (run.style.contains(.superscript) ? 0.35 : -0.15)
            font.size *= 0.83
        }
        attributes[.font] = font.font
        if run.style.contains(.strike) { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
        if run.style.contains(.underline) { attributes[.underlineStyle] = NSUnderlineStyle.single.rawValue }
        if let color = run.color.flatMap(Theme.textColor) { attributes[.foregroundColor] = color }
        if let link = run.link {
            attributes[.link] = link
            attributes[.foregroundColor] = Theme.accent
            attributes[.underlineStyle] = NSUnderlineStyle.single.rawValue
        }
        if run.style.contains(.code) {
            attributes[.inlineFill] = InlineFill(color: Theme.codeBackground, radius: 4, padding: 3)
        }
        if let color = run.highlight.flatMap(Theme.highlight) {
            attributes[.inlineFill] = InlineFill(color: color, radius: 2, padding: 1)
        }
        // 段落里的换行照原样显示，但不分段：分段会带上段间距
        let out = NSMutableAttributedString(string: run.text.replacing("\n", with: "\u{2028}"), attributes: attributes)
        if font.isItalic {
            // 中文字体没有斜体，照网页的样子倾斜
            for match in out.string.matches(
                of: /[\p{Han}\p{Hiragana}\p{Katakana}\p{Hangul}\u{3000}-\u{303F}\u{FF00}-\u{FFEF}]+/)
            {
                out.addAttribute(.obliqueness, value: 0.2, range: NSRange(match.range, in: out.string))
            }
        }
        return out
    }

    private func math(_ latex: String, isBlock: Bool, _ context: Context) -> NSAttributedString {
        let plain = isBlock ? "$$\n\(latex)\n$$" : "$\(latex)$"
        if let cell = MathCell(latex: latex, isBlock: isBlock, size: context.font.size) {
            return attachment(cell, plain: plain, context)
        }
        if !latex.isEmpty, DrawingCell.accepts(.math, latex) {
            return attachment(
                drawingCell(isBlock ? .blockMath : .math, latex, context.font.size), plain: plain, context)
        }
        var attributes = base(context)
        attributes[.foregroundColor] = Theme.muted
        return NSAttributedString(
            string: latex.isEmpty ? texts.emptyFormula : latex.replacing("\n", with: "\u{2028}"), attributes: attributes
        )
    }

    private func attachment(_ cell: NSTextAttachmentCell, plain: String, _ context: Context) -> NSAttributedString {
        let attachment = NSTextAttachment()
        attachment.attachmentCell = cell
        let out = NSMutableAttributedString(attachment: attachment)
        var attributes = base(context)
        attributes[.plainText] = plain
        out.addAttributes(attributes, range: NSRange(location: 0, length: out.length))
        return out
    }
}

/// 表格里每个单元格在第几行第几列：前面的行跨下来的格子要让开
struct TableGrid {
    struct Placed {
        let row: Int
        let column: Int
        let rowSpan: Int
        let columnSpan: Int
        let cell: TableCell
        let content: [ReaderNode]
    }

    private(set) var cells: [Placed] = []
    private(set) var columns = 0

    init(_ rows: [ReaderNode]) {
        /// 每一列被上面的格子占到第几行为止（不含）
        var taken: [Int] = []
        for (row, node) in rows.enumerated() {
            guard case .row(let nodes) = node else { continue }
            var column = 0
            for node in nodes {
                guard case .cell(let cell, let content) = node else { continue }
                while column < taken.count, taken[column] > row { column += 1 }
                let rowSpan = min(cell.rowSpan, rows.count - row)
                let end = column + cell.columnSpan
                if end > taken.count { taken += Array(repeating: 0, count: end - taken.count) }
                for index in column..<end { taken[index] = row + rowSpan }
                cells.append(
                    Placed(
                        row: row, column: column, rowSpan: rowSpan, columnSpan: cell.columnSpan, cell: cell,
                        content: content))
                column = end
            }
        }
        columns = taken.count
    }
}
