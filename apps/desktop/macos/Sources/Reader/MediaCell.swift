import AppKit
import SecureNoteKit

/// 图片，或者一个框：视频、音频、文件的卡片，等着点的、加载失败的、不能加载的图片
final class MediaCell: NSTextAttachmentCell, SpokenCell {
    /// 框里的字：主要的、次要的、可以点的
    struct Card: Equatable {
        var title: String
        var detail = ""
        var action = ""
        var isDashed = true
    }

    enum Content {
        /// 图片。画到的时候才去取，没取到之前是空的占位
        case image
        case card(Card)
    }

    let media: Media
    /// 排版的回调没有标明在主线程，实际都在。下面几个 nonisolated 都是这个原因
    nonisolated(unsafe) var content: Content
    /// 图片本来的大小（点）。附件的先从附件表里知道，其它的加载好才知道
    nonisolated(unsafe) var natural: NSSize?
    weak var loader: ImageLoader?
    /// 图片没有名字时读屏念什么
    var unnamed = ""

    init(media: Media, content: Content, natural: NSSize?, loader: ImageLoader) {
        self.media = media
        self.content = content
        self.natural = natural
        self.loader = loader
        super.init()
    }

    var spoken: Spoken {
        guard case .card(let card) = content else {
            return Spoken(label: media.name.flatMap { $0.isEmpty ? nil : $0 } ?? unnamed, canPress: true)
        }
        let label = [card.title, card.detail, card.action].filter { !$0.isEmpty }.joined(separator: ", ")
        return card.action.isEmpty
            ? Spoken(role: .staticText, label: label) : Spoken(role: .button, label: label, canPress: true)
    }

    @available(*, unavailable)
    required init(coder: NSCoder) { fatalError() }

    private nonisolated static let placeholder = NSSize(width: 320, height: 180)
    private nonisolated static let cardHeight: CGFloat = 42

    override func cellFrame(
        for container: NSTextContainer, proposedLineFragment line: NSRect, glyphPosition: NSPoint, characterIndex: Int
    ) -> NSRect {
        let available = max(line.width - glyphPosition.x, 40)
        if case .card(let card) = content {
            // 外面的一圈虚线框占满一行，文件卡片只占内容那么宽
            let width = card.isDashed ? available : min(available, Self.text(card).size().width + 28)
            return NSRect(x: 0, y: 0, width: width.rounded(.up), height: Self.cardHeight)
        }
        let natural = natural ?? Self.placeholder
        let wanted = min(media.width.map { CGFloat($0) } ?? natural.width, available)
        let scale = wanted / max(natural.width, 1)
        return NSRect(x: 0, y: 0, width: wanted.rounded(), height: max((natural.height * scale).rounded(), 1))
    }

    override func draw(
        withFrame frame: NSRect, in view: NSView?, characterIndex: Int, layoutManager: NSLayoutManager
    ) {
        guard case .image = content else { return draw(withFrame: frame, in: view) }
        let scale = view?.window?.backingScaleFactor ?? 2
        guard let image = loader?.image(for: self, pixels: max(frame.width, frame.height) * scale) else {
            Theme.surface.setFill()
            NSBezierPath(roundedRect: frame, xRadius: 4, yRadius: 4).fill()
            return
        }
        NSGraphicsContext.saveGraphicsState()
        NSBezierPath(roundedRect: frame, xRadius: 4, yRadius: 4).addClip()
        NSImage(cgImage: image, size: frame.size)
            .draw(in: frame, from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
        NSGraphicsContext.restoreGraphicsState()
    }

    override func draw(withFrame frame: NSRect, in view: NSView?) {
        guard case .card(let card) = content else { return }
        let path = NSBezierPath(roundedRect: frame.insetBy(dx: 0.5, dy: 0.5), xRadius: 6, yRadius: 6)
        Theme.surface.setFill()
        path.fill()
        if card.isDashed { path.setLineDash([4, 3], count: 2, phase: 0) }
        Theme.border.setStroke()
        path.stroke()
        let text = Self.text(card)
        let height = text.size().height
        text.draw(
            with: NSRect(
                x: frame.minX + 14, y: frame.midY - height / 2, width: max(frame.width - 28, 1), height: height),
            options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine])
    }

    private nonisolated static func text(_ card: Card) -> NSAttributedString {
        let paragraph = NSMutableParagraphStyle()
        paragraph.lineBreakMode = .byTruncatingMiddle
        let font = NSFont.systemFont(ofSize: 13.5)
        let out = NSMutableAttributedString()
        for (part, color) in [
            (card.title, card.isDashed ? Theme.muted : Theme.text),
            (card.detail, card.isDashed ? Theme.text : Theme.muted),
            (card.action, Theme.accent),
        ] where !part.isEmpty {
            let text = out.length == 0 ? part : "   " + part
            out.append(NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: color]))
        }
        out.addAttribute(.paragraphStyle, value: paragraph, range: NSRange(location: 0, length: out.length))
        return out
    }
}
