import AppKit
import SecureNoteKit

/// 交给小进程画的：图表，和自己画不了的公式。画到的时候才去要，画不出来的显示源码和原因
final class DrawingCell: NSTextAttachmentCell, SpokenCell {
    struct Picture {
        let page: CGPDFPage
        let pdf: Data
        let size: NSSize
        let baseline: CGFloat
        let isDark: Bool

        /// 直接画矢量的页面：交给 NSImage 会另外留一份位图
        func draw(in frame: NSRect) {
            guard let context = NSGraphicsContext.current?.cgContext else { return }
            let box = page.getBoxRect(.mediaBox)
            context.saveGState()
            // 正文的坐标往下长，PDF 的往上长
            context.translateBy(x: frame.minX, y: frame.maxY)
            context.scaleBy(x: frame.width / box.width, y: -frame.height / box.height)
            context.translateBy(x: -box.minX, y: -box.minY)
            context.drawPDFPage(page)
            context.restoreGState()
        }
    }

    enum Outcome {
        case waiting
        case ready(Picture)
        case failed(String, detail: String? = nil)
    }

    /// 画图页的上限（packages/editor/src/viewer/lazy.ts 的 RENDER_LIMITS）。更长的不交出去，按代码显示：
    /// 一格里塞几万字，每次排版都要重算
    static func accepts(_ kind: Drawing.Kind, _ source: String) -> Bool {
        source.utf16.count <= (kind == .diagram ? 20_000 : 10_000)
    }

    let kind: Drawing.Kind
    let source: String
    let fontSize: CGFloat
    private let waitingText: String
    private let name: String?
    /// 排版的回调没有标明在主线程，实际都在
    nonisolated(unsafe) var result = Outcome.waiting
    weak var loader: DrawingLoader?

    init(kind: Drawing.Kind, source: String, fontSize: CGFloat, texts: Texts, loader: DrawingLoader) {
        self.kind = kind
        self.source = source
        self.fontSize = fontSize
        self.loader = loader
        waitingText = texts.drawing
        name = kind == .diagram ? texts.diagram : nil
        super.init()
    }

    var spoken: Spoken {
        var parts = [name, source]
        if case .failed(let message, _) = result { parts.append(message) }
        let isReady = if case .ready = result { true } else { false }
        return Spoken(label: parts.compactMap(\.self).joined(separator: ", "), canPress: isReady)
    }

    /// 画不出来时，悬停看引擎的原文
    var hint: String? { if case .failed(_, let detail) = result { detail } else { nil } }

    @available(*, unavailable)
    required init(coder: NSCoder) { fatalError() }

    private nonisolated var isDiagram: Bool { kind == .diagram }

    /// 没有图时显示的字
    private nonisolated var text: NSAttributedString {
        let mono = NSFont.monospacedSystemFont(ofSize: fontSize * 0.9, weight: .regular)
        let small = NSFont.systemFont(ofSize: fontSize * 0.85)
        switch result {
        case .waiting where isDiagram:
            return NSAttributedString(string: waitingText, attributes: [.font: small, .foregroundColor: Theme.muted])
        case .failed(let message, _) where !message.isEmpty:
            let out = NSMutableAttributedString(
                string: source, attributes: [.font: mono, .foregroundColor: Theme.muted])
            out.append(
                NSAttributedString(
                    string: (isDiagram ? "\n\n" : "  ") + message,
                    attributes: [.font: small, .foregroundColor: Theme.danger]))
            return out
        default: return NSAttributedString(string: source, attributes: [.font: mono, .foregroundColor: Theme.muted])
        }
    }

    private nonisolated static let padding: CGFloat = 12

    override func cellFrame(
        for container: NSTextContainer, proposedLineFragment line: NSRect, glyphPosition: NSPoint, characterIndex: Int
    ) -> NSRect {
        let available = max(line.width - (isDiagram ? glyphPosition.x : 0), 40)
        if case .ready(let picture) = result {
            // 比一行还宽的缩到一行里
            let scale = min(1, available / picture.size.width)
            return NSRect(
                x: 0, y: isDiagram ? 0 : (picture.baseline - picture.size.height) * scale,
                width: picture.size.width * scale, height: picture.size.height * scale)
        }
        let padding = isDiagram ? Self.padding : 0
        let size = text.boundingRect(
            with: NSSize(width: available - 2 * padding, height: .greatestFiniteMagnitude),
            options: .usesLineFragmentOrigin
        ).size
        if isDiagram {
            return NSRect(x: 0, y: 0, width: available, height: (size.height + 2 * padding).rounded(.up))
        }
        return NSRect(x: 0, y: -4, width: size.width.rounded(.up), height: size.height.rounded(.up))
    }

    override func draw(withFrame frame: NSRect, in view: NSView?) {
        let isDark = NSAppearance.currentDrawing().isDark
        if case .ready(let picture) = result {
            // 明暗换了：重画，画好之前先用旧的
            if picture.isDark != isDark { loader?.request(self, isDark: isDark) }
            picture.draw(in: frame)
            return
        }
        if case .waiting = result { loader?.request(self, isDark: isDark) }
        if isDiagram {
            Theme.codeBackground.setFill()
            NSBezierPath(roundedRect: frame, xRadius: 6, yRadius: 6).fill()
        }
        let padding = isDiagram ? Self.padding : 0
        text.draw(with: frame.insetBy(dx: padding, dy: padding), options: .usesLineFragmentOrigin)
    }
}

/// 替 DrawingCell 去要图：同样的只画一次，换了一篇就都不要了
@MainActor
final class DrawingLoader {
    var onChange: ((DrawingCell) -> Void)?
    var texts = Texts.forLanguage(nil)
    private let process: DrawingProcess
    private var running: [Drawing: [DrawingCell]] = [:]
    private var generation = 0

    init(executable: URL) { process = DrawingProcess(executable: executable) }

    func reset() {
        generation += 1
        running.removeAll()
        process.cancel()
    }

    func request(_ cell: DrawingCell, isDark: Bool) {
        let drawing = Drawing(kind: cell.kind, source: cell.source, isDark: isDark, fontSize: cell.fontSize)
        if let cells = running[drawing] {
            if !cells.contains(where: { $0 === cell }) { running[drawing] = cells + [cell] }
            return
        }
        running[drawing] = [cell]
        let asked = generation
        Task {
            let result = await draw(drawing)
            guard asked == generation else { return }
            for cell in running.removeValue(forKey: drawing) ?? [] {
                // 换明暗时没画成：留着旧的图
                if case .failed = result, case .ready = cell.result { continue }
                cell.result = result
                onChange?(cell)
            }
        }
    }

    private func draw(_ drawing: Drawing) async -> DrawingCell.Outcome {
        do {
            let drawn = try await process.draw(drawing, language: texts.language)
            guard let provider = CGDataProvider(data: drawn.pdf as CFData),
                let page = CGPDFDocument(provider)?.page(at: 1)
            else { return .failed(texts.drawingFailed) }
            return .ready(
                .init(
                    page: page, pdf: drawn.pdf, size: NSSize(width: drawn.width, height: drawn.height),
                    baseline: drawn.baseline, isDark: drawing.isDark))
        } catch DrawingProcess.Failure.source(let message, let detail) {
            return .failed(message, detail: detail)
        } catch {
            return .failed(texts.drawingFailed)
        }
    }
}
