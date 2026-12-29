import AppKit
import SecureNoteCore
import Testing

@testable import SecureNoteKit
@testable import SecureNoteReader

/// 正文走完整的一遍：编辑器包的解析 → 节点 → 排好样式的文字
@Suite("正文的排版", .serialized)
@MainActor
struct RendererTests {
    @Test func inlineStyles() async throws {
        let text = try await render("普通 **粗** *斜* ~~删~~ `code` `码` [链](https://a.example) ***both*** 不<b>转</b>")
        #expect(text.font("粗").fontDescriptor.symbolicTraits.contains(.bold))
        #expect(!text.font("普通").fontDescriptor.symbolicTraits.contains(.bold))
        #expect(text.value(.obliqueness, at: "斜") as? Double == 0.2)
        #expect(text.font("both").fontDescriptor.symbolicTraits.isSuperset(of: [.bold, .italic]))
        #expect(text.value(.strikethroughStyle, at: "删") != nil)
        #expect(text.font("code").isFixedPitch)
        #expect(text.value(.inlineFill, at: "码") != nil)
        #expect(text.value(.link, at: "链") as? URL == URL(string: "https://a.example"))
        #expect(text.string.contains("不<b>转</b>"))
    }

    @Test(arguments: [
        ("x^2^3", true), ("x_1_2", true), ("x^{a}^{b}", true), ("{x^2^3}", true), ("x^2_3^4", true),
        ("x^2_3", false), ("x^2 y^3", false), ("{x^2}^3", false), ("x^{y^2}_{z_1}", false),
        (#"\sum_{i=1}^n x_i^2"#, false),
        ("f'^2", false), (#"\{a\}^2 + b^2"#, false), ("}^2", false), ("", false),
    ])
    func doubleScriptsGoToKaTeX(latex: String, isWrong: Bool) {
        #expect(MathCell.hasDoubleScript(latex) == isWrong)
    }

    @Test func dangerousLinksAreNotLinks() async throws {
        let doc =
            #"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"点","#
            + #""marks":[{"type":"link","attrs":{"href":"file:///etc/passwd"}}]}]}]}"#
        let text = try await render(doc, isMarkdown: false)
        #expect(text.string.contains("点"))
        #expect(text.value(.link, at: "点") == nil)
    }

    /// 复制成纯文本：列表、公式回到源码的写法
    @Test func plainTextCopy() async throws {
        let source = "- 甲\n    - 乙\n\n1. 一\n2. 二\n\n- [x] 完\n- [ ] 没完\n\n面积 $a^2$\n\n第一行\n第二行"
        let view = ReaderTextView.make()
        view.textStorage?.setAttributedString(try await render(source))
        let plain = view.plainText(in: NSRange(location: 0, length: view.textStorage?.length ?? 0))
        #expect(
            plain == "- 甲\n    - 乙\n1. 一\n2. 二\n[x] 完\n[ ] 没完\n面积 $a^2$\n第一行\n第二行\n",
            "\(plain)")
    }

    @Test func codeKeepsTextAndHighlights() async throws {
        let text = try await render("```ts\nconst a = 1\n\n// 完\n```")
        #expect(text.string == "const a = 1\n\n// 完\n")
        let region = try #require(text.value(.codeRegion, at: "const") as? CodeRegion)
        #expect(region.text == "const a = 1\n\n// 完" && region.label == "TypeScript")
        #expect(text.value(.foregroundColor, at: "const") as? NSColor == Theme.token("keyword"))
    }

    /// 读屏能读到公式、勾选框，读到的位置和正文对得上
    @Test func cellsAreSpoken() async throws {
        let view = ReaderTextView.make()
        view.textStorage?.setAttributedString(try await render("- [x] 甲 $a^2$"))
        let elements = (view.accessibilityChildren() ?? []).compactMap { $0 as? CellElement }
        #expect(elements.map { $0.accessibilityRole() } == [.checkBox, .image])
        #expect(elements.last?.accessibilityLabel() == "a^2")
        let whole = NSRange(location: 0, length: view.textStorage?.length ?? 0)
        let spoken = view.accessibilityAttributedString(for: whole)
        let index = (view.string as NSString).range(of: "\u{FFFC}", options: .backwards).location
        #expect(
            spoken?.attribute(.accessibilityAttachment, at: index, effectiveRange: nil) as? CellElement
                === elements.last)
    }

    /// 中文的后备字体同一种只有一个对象：每个都带几百 KB 的缓存
    @Test func fallbackFontsAreShared() async throws {
        var found = Set<ObjectIdentifier>()
        for index in 0..<2 {
            let markdown = "| 甲\(index) | 乙 |\n|---|---|\n| 单元 | 内容 |\n\n- 一项\n- 二项\n\n正文\n\n> 引用"
            let storage = NSTextStorage(attributedString: try await render(markdown))
            let whole = NSRange(location: 0, length: storage.length)
            storage.ensureAttributesAreFixed(in: whole)
            storage.enumerateAttribute(.font, in: whole) { value, _, _ in
                if let font = value as? NSFont, font.fontName.contains("PingFang") {
                    found.insert(ObjectIdentifier(font))
                }
            }
        }
        // 正文、表头的粗体各一个
        #expect((1...2).contains(found.count))
    }

    /// 图表和自己画不了的公式交给小进程；自己画得了的不交
    @Test func helperDrawsTheRest() async throws {
        let text = try await render("$\\ce{H2O}$ 和 $x$\n\n```mermaid\ngraph TD\n```")
        var kinds: [Drawing.Kind] = []
        text.enumerateAttribute(.attachment, in: NSRange(location: 0, length: text.length)) { value, _, _ in
            if let cell = (value as? NSTextAttachment)?.attachmentCell as? DrawingCell { kinds.append(cell.kind) }
        }
        #expect(kinds == [.math, .diagram])
    }

    @Test func deepNestingLaysOut() async throws {
        for source in [
            String(repeating: ">", count: 200) + " 底",
            (0..<200).map { String(repeating: "    ", count: $0) + "- 层" }.joined(separator: "\n"),
            "$" + String(repeating: "{", count: 4000) + String(repeating: "}", count: 4000) + "$",
        ] {
            let view = ReaderTextView.make()
            view.setFrameSize(NSSize(width: 700, height: 500))
            view.textStorage?.setAttributedString(try await render(source))
            let container = try #require(view.textContainer)
            view.layoutManager?.ensureLayout(for: container)
        }
    }

    /// 套得太深、引擎的栈不够时报错（界面上改成显示原文），不崩
    @Test func absurdNestingFails() async throws {
        await #expect(throws: NoteParser.Failure.self) {
            _ = try await parse(String(repeating: ">", count: 20_000) + " 底", isMarkdown: true).count
        }
        let text = try await render("还能用")
        #expect(text.string == "还能用\n")
    }

    /// 看过的表格要能释放：单元格和表格互相持有会一直留着
    @Test func tablesAreReleased() async throws {
        weak var table: NSTextTable?
        let nodes = try await parse("|甲|乙|\n|-|-|\n|1|2|", isMarkdown: true)
        autoreleasepool {
            let text = render(nodes)
            let style = text.value(.paragraphStyle, at: "甲") as? NSParagraphStyle
            table = (style?.textBlocks.last as? NSTextTableBlock)?.table
            #expect(table is ReaderTable)
        }
        #expect(table == nil)
    }

    @Test func cancelledNoteIsNotDelivered() async throws {
        let parser = NoteParser(script: script)
        var isDelivered = false
        parser.parse(NoteBody(version: 1, isMarkdown: true, text: "旧")) { _, _ in isDelivered = true }
        let nodes = try await parse("新", isMarkdown: true, with: parser)
        #expect(nodes.count == 1 && !isDelivered)
    }
}

@Suite("表格")
struct TableTests {
    private func cell(_ columns: Int = 1, _ rows: Int = 1) -> ReaderNode {
        .cell(TableCell(isHeader: false, columnSpan: columns, rowSpan: rows, align: nil), [])
    }

    @Test func spansPushLaterCells() {
        let grid = TableGrid([.row([cell(1, 2), cell(2)]), .row([cell(), cell()]), .row([cell(3)])])
        #expect(grid.columns == 3)
        #expect(grid.cells.map { [$0.row, $0.column] } == [[0, 0], [0, 1], [1, 1], [1, 2], [2, 0]])
    }

    @Test func rowSpanStopsAtTheLastRow() {
        #expect(TableGrid([.row([cell(1, 100)])]).cells.first?.rowSpan == 1)
        #expect(TableGrid([]).columns == 0)
    }

    @Test func wideColumnsShareWhatIsLeft() {
        #expect(ReaderTable.columns([50, 60], fitting: 300) == [50, 60])
        #expect(ReaderTable.columns([50, 400, 500], fitting: 350) == [50, 150, 150])
        #expect(ReaderTable.columns([100, 100], fitting: -5).allSatisfy { $0 > 0 })
    }
}

// MARK: 共用

private let script = URL(filePath: #filePath).deletingLastPathComponent()
    .appending(path: "../../Generated/Reader/reader.js").standardized

@MainActor
func parse(_ text: String, isMarkdown: Bool, with parser: NoteParser? = nil) async throws -> [ReaderNode] {
    let parser = parser ?? NoteParser(script: script)
    var nodes: [ReaderNode] = []
    return try await withCheckedThrowingContinuation { continuation in
        parser.parse(NoteBody(version: 1, isMarkdown: isMarkdown, text: text)) { result, isLast in
            switch result {
            case .success(let part):
                nodes += part
                if isLast { continuation.resume(returning: nodes) }
            case .failure(let error): continuation.resume(throwing: error)
            }
        }
    }
}

@MainActor
private func render(_ text: String, isMarkdown: Bool = true) async throws -> NSMutableAttributedString {
    render(try await parse(text, isMarkdown: isMarkdown))
}

@MainActor
private func render(_ nodes: [ReaderNode]) -> NSMutableAttributedString {
    let images = ImageLoader()
    let drawings = DrawingLoader(executable: URL(filePath: "/usr/bin/false"))
    let texts = Texts.forLanguage("zh-CN")
    let renderer = Renderer(
        texts: texts,
        mediaCell: { MediaCell(media: $0, content: .card(.init(title: "图")), natural: nil, loader: images) },
        drawingCell: { DrawingCell(kind: $0, source: $1, fontSize: $2, texts: texts, loader: drawings) })
    return NSMutableAttributedString(attributedString: renderer.render(nodes, isFirst: true))
}

extension NSAttributedString {
    fileprivate func value(_ key: NSAttributedString.Key, at text: String) -> Any? {
        let range = (string as NSString).range(of: text)
        return range.location == NSNotFound ? nil : attribute(key, at: range.location, effectiveRange: nil)
    }

    fileprivate func font(_ text: String) -> NSFont { value(.font, at: text) as? NSFont ?? .systemFont(ofSize: 1) }
}
