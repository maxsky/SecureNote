import AppKit

/// 正文的文字视图：只读，能选、能复制、能查找。复制成纯文本时，列表、公式按源码的写法
final class ReaderTextView: NSTextView {
    /// 鼠标移到了哪个代码块上，移开了是空
    var onHoverCode: ((CodeRegion?, NSRect) -> Void)?

    /// 键盘走到了代码块上，按了回车
    var onCopyCode: (() -> Void)?
    /// 键盘走到了哪里（KeyboardFocus.swift）
    var focused: Focused?

    private static let maxWidth: CGFloat = 760
    private static let margin: CGFloat = 32

    /// 由它来画。没有就照系统的办法自己画
    weak var canvas: PageCanvas?
    override var wantsUpdateLayer: Bool { canvas != nil }
    override func updateLayer() { canvas?.render() }

    /// TextKit 1：表格（NSTextTable）只有它会画
    static func make() -> ReaderTextView {
        let storage = NSTextStorage()
        let layout = ReaderLayoutManager()
        // 长笔记只排看得见的
        layout.allowsNonContiguousLayout = true
        layout.backgroundLayoutEnabled = false
        storage.addLayoutManager(layout)
        let container = NSTextContainer(size: NSSize(width: 0, height: CGFloat.greatestFiniteMagnitude))
        container.widthTracksTextView = true
        container.lineFragmentPadding = 0
        layout.addTextContainer(container)
        let view = ReaderTextView(frame: .zero, textContainer: container)
        view.isEditable = false
        view.isSelectable = true
        view.isRichText = true
        view.drawsBackground = false
        view.isVerticallyResizable = true
        view.autoresizingMask = .width
        view.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)
        // 只读的正文不用查拼写、认日期，开着会把分词的词库载进来
        view.isContinuousSpellCheckingEnabled = false
        view.isGrammarCheckingEnabled = false
        view.enabledTextCheckingTypes = 0
        view.usesFindBar = true
        view.isIncrementalSearchingEnabled = true
        // 链接的颜色、下划线已经写在文字上了
        view.linkTextAttributes = [.cursor: NSCursor.pointingHand]
        return view
    }

    override func draw(_ dirtyRect: NSRect) {
        // 系统画完会留下只到文字边上的裁剪，焦点框要画到外面一点
        NSGraphicsContext.saveGraphicsState()
        super.draw(dirtyRect)
        NSGraphicsContext.restoreGraphicsState()
        drawFocus()
    }

    override func mouseDown(with event: NSEvent) {
        if focused != nil { focus(nil) }
        super.mouseDown(with: event)
    }

    override func resignFirstResponder() -> Bool {
        let resigned = super.resignFirstResponder()
        if resigned, focused != nil { focus(nil) }
        return resigned
    }

    /// 只画看得见的，不提前画上下好几屏：省一半的画布
    override func prepareContent(in rect: NSRect) {
        super.prepareContent(in: visibleRect)
    }

    override func setFrameSize(_ size: NSSize) {
        // 窗口很宽时正文居中，不拉得太长
        let inset = max(Self.margin, ((size.width - Self.maxWidth) / 2).rounded(.down))
        if textContainerInset.width != inset { textContainerInset = NSSize(width: inset, height: 24) }
        super.setFrameSize(size)
    }

    /// 停在开头时打开查找栏，内容跟着让下来，不挡住标题
    override func performTextFinderAction(_ sender: Any?) {
        let scroll = enclosingScrollView
        let wasVisible = scroll?.isFindBarVisible ?? false
        let isAtTop = scroll.map { $0.contentView.bounds.minY <= -$0.contentView.contentInsets.top } ?? false
        super.performTextFinderAction(sender)
        guard let scroll, isAtTop, !wasVisible, scroll.isFindBarVisible else { return }
        // 让出的高度要等这一轮排完才有
        DispatchQueue.main.async {
            let clip = scroll.contentView
            var top = clip.bounds
            top.origin.y = -10_000
            clip.scroll(to: clip.constrainBoundsRect(top).origin)
            scroll.reflectScrolledClipView(clip)
        }
    }

    /// 内容要换了：收起查找栏。系统记着的是旧内容里的位置，留着会标到不相干的字上
    func closeFind() {
        guard let scroll = enclosingScrollView, scroll.isFindBarVisible else { return }
        let focused = window?.firstResponder
        let item = NSMenuItem()
        item.tag = NSTextFinder.Action.hideFindInterface.rawValue
        performTextFinderAction(item)
        // 收起时系统把焦点给正文；人还在列表里按上下键的话要还回去
        if let view = focused as? NSView, view.window === window, !view.isDescendant(of: scroll) {
            window?.makeFirstResponder(view)
        }
    }

    // MARK: 读屏

    private let elements = NSMapTable<NSTextAttachmentCell, CellElement>.weakToStrongObjects()

    private func cells(in range: NSRange, _ visit: (any SpokenCell, NSRange) -> Void) {
        textStorage?.enumerateAttribute(.attachment, in: range) { value, part, _ in
            if let cell = (value as? NSTextAttachment)?.attachmentCell as? any SpokenCell { visit(cell, part) }
        }
    }

    private func element(_ cell: any SpokenCell) -> CellElement {
        if let element = elements.object(forKey: cell) { return element }
        let element = CellElement(cell, in: self)
        elements.setObject(element, forKey: cell)
        return element
    }

    override func accessibilityChildren() -> [Any]? {
        var children = super.accessibilityChildren() ?? []
        cells(in: NSRange(location: 0, length: textStorage?.length ?? 0)) { cell, _ in children.append(element(cell)) }
        return children
    }

    override func accessibilityAttributedString(for range: NSRange) -> NSAttributedString? {
        guard let text = super.accessibilityAttributedString(for: range), let storage = textStorage,
            text.length == range.length, NSMaxRange(range) <= storage.length
        else { return super.accessibilityAttributedString(for: range) }
        let out = NSMutableAttributedString(attributedString: text)
        cells(in: range) { cell, part in
            let inside = NSRange(location: part.location - range.location, length: part.length)
            out.addAttribute(.accessibilityAttachment, value: element(cell), range: inside)
        }
        return out
    }

    /// 某一格在文字里的位置和画在哪
    private func place(of cell: any SpokenCell) -> (index: Int, frame: NSRect)? {
        guard let layout = layoutManager, let container = textContainer else { return nil }
        var index: Int?
        cells(in: NSRange(location: 0, length: textStorage?.length ?? 0)) { other, range in
            if other === cell { index = range.location }
        }
        guard let index else { return nil }
        let glyphs = layout.glyphRange(
            forCharacterRange: NSRange(location: index, length: 1), actualCharacterRange: nil)
        let origin = textContainerOrigin
        return (index, layout.boundingRect(forGlyphRange: glyphs, in: container).offsetBy(dx: origin.x, dy: origin.y))
    }

    func screenFrame(of cell: any SpokenCell) -> NSRect {
        guard let window, let place = place(of: cell) else { return .zero }
        return window.convertToScreen(convert(place.frame, to: nil))
    }

    func press(_ cell: any SpokenCell) -> Bool {
        guard cell.spoken.canPress, let place = place(of: cell) else { return false }
        if cell.spoken.role == .image {
            // 图片和图表：放大看
            delegate?.textView?(self, doubleClickedOn: cell, in: place.frame, at: place.index)
        } else {
            delegate?.textView?(self, clickedOn: cell, in: place.frame, at: place.index)
        }
        return true
    }

    // MARK: 复制

    override var writablePasteboardTypes: [NSPasteboard.PasteboardType] { [.string, .rtf] }

    override func writeSelection(to pasteboard: NSPasteboard, type: NSPasteboard.PasteboardType) -> Bool {
        guard type == .string else {
            // 深色下的浅色文字贴到白底上看不见：一律按浅色的颜色写
            var isWritten = false
            NSAppearance(named: .aqua)?.performAsCurrentDrawingAppearance {
                isWritten = super.writeSelection(to: pasteboard, type: type)
            }
            return isWritten
        }
        let parts = selectedRanges.map { plainText(in: $0.rangeValue) }
        return pasteboard.setString(parts.joined(separator: "\n"), forType: .string)
    }

    func plainText(in range: NSRange) -> String {
        guard let storage = textStorage else { return "" }
        var out = ""
        storage.enumerateAttributes(in: range) { attributes, part, _ in
            if let marker = attributes[.marker] as? String {
                // 一个符号可能分成几段属性：只在开头写一次
                var whole = NSRange()
                _ = storage.attribute(.marker, at: part.location, longestEffectiveRange: &whole, in: range)
                guard whole.location == part.location else { return }
                let indent = (attributes[.paragraphStyle] as? NSParagraphStyle)?.headIndent ?? 0
                let depth = max(Int((indent / Theme.indent).rounded()) - 1, 0)
                out += String(repeating: "    ", count: depth) + marker
            } else if let plain = attributes[.plainText] as? String {
                out += plain
            } else {
                out += (storage.string as NSString).substring(with: part)
            }
        }
        return out.replacing("\u{2028}", with: "\n")
    }

    // MARK: 代码块的「复制」

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.filter { $0.owner === self && $0.userInfo?["code"] != nil }.forEach(removeTrackingArea)
        addTrackingArea(
            NSTrackingArea(
                rect: .zero, options: [.mouseMoved, .mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect],
                owner: self, userInfo: ["code": true]))
    }

    override func mouseMoved(with event: NSEvent) {
        super.mouseMoved(with: event)
        hover(at: convert(event.locationInWindow, from: nil))
    }

    override func mouseExited(with event: NSEvent) {
        super.mouseExited(with: event)
        onHoverCode?(nil, .zero)
    }

    func hoverFirstCode() {
        guard let layout = layoutManager, let container = textContainer, let storage = textStorage else { return }
        storage.enumerateAttribute(.codeRegion, in: NSRange(location: 0, length: storage.length)) {
            value, range, stop in
            guard value != nil else { return }
            let glyphs = layout.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            let frame = layout.boundingRect(forGlyphRange: glyphs, in: container)
            hover(at: NSPoint(x: frame.midX + textContainerOrigin.x, y: frame.midY + textContainerOrigin.y))
            stop.pointee = true
        }
    }

    private func hover(at point: NSPoint) {
        guard let layout = layoutManager, let container = textContainer, let storage = textStorage, storage.length > 0
        else { return }
        let origin = textContainerOrigin
        let inside = NSPoint(x: point.x - origin.x, y: point.y - origin.y)
        let glyph = layout.glyphIndex(for: inside, in: container)
        let index = layout.characterIndexForGlyph(at: glyph)
        guard index < storage.length else { return }
        var range = NSRange()
        let region = storage.attribute(
            .codeRegion, at: index, longestEffectiveRange: &range, in: NSRange(location: 0, length: storage.length))
        guard let region = region as? CodeRegion else { return onHoverCode?(nil, .zero) ?? () }
        let glyphs = layout.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
        let frame = layout.boundsRect(for: region.block, glyphRange: glyphs)
        guard frame.contains(inside) else { return onHoverCode?(nil, .zero) ?? () }
        onHoverCode?(region, frame.offsetBy(dx: origin.x, dy: origin.y))
    }
}
