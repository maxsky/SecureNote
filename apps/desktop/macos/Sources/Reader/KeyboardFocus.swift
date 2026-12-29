import AppKit

/// 不用鼠标也能操作：在正文里按 Tab 依次走到链接、卡片、图片、图表、代码块，回车打开、放大或者复制，Esc 离开
extension ReaderTextView {
    enum Stop {
        case link(Any)
        case cell(any SpokenCell)
        case code(CodeRegion)
    }

    struct Focused {
        let stop: Stop
        let range: NSRange
    }

    /// 从头到尾能停的地方
    func stops() -> [Focused] {
        guard let storage = textStorage else { return [] }
        let all = NSRange(location: 0, length: storage.length)
        var found: [Focused] = []
        storage.enumerateAttribute(.attachment, in: all) { value, range, _ in
            guard let cell = (value as? NSTextAttachment)?.attachmentCell as? any SpokenCell, cell.spoken.canPress
            else { return }
            found.append(Focused(stop: .cell(cell), range: range))
        }
        storage.enumerateAttribute(.link, in: all) { value, range, _ in
            if let value { found.append(Focused(stop: .link(value), range: range)) }
        }
        storage.enumerateAttribute(.codeRegion, in: all) { value, range, _ in
            if let region = value as? CodeRegion { found.append(Focused(stop: .code(region), range: range)) }
        }
        return found.sorted { $0.range.location < $1.range.location }
    }

    override func keyDown(with event: NSEvent) {
        let modifiers = event.modifierFlags.intersection([.command, .option, .control])
        guard modifiers.isEmpty else { return super.keyDown(with: event) }
        switch event.keyCode {
        case 48:  // Tab
            if !moveFocus(forward: !event.modifierFlags.contains(.shift)) { super.keyDown(with: event) }
        case 36, 76, 49:  // 回车、小键盘的回车、空格
            if !activateFocused() { super.keyDown(with: event) }
        case 53 where focused != nil: focus(nil)  // Esc
        default: super.keyDown(with: event)
        }
    }

    /// 走到头了返回 false：交给系统，焦点去下一个控件
    func moveFocus(forward: Bool) -> Bool {
        let stops = stops()
        let next: Focused?
        if let focused {
            let at = focused.range.location
            next = forward ? stops.first { $0.range.location > at } : stops.last { $0.range.location < at }
        } else {
            next = forward ? stops.first : stops.last
        }
        focus(next)
        return next != nil
    }

    func focus(_ next: Focused?) {
        if let old = focused { setNeedsDisplay(frame(of: old).insetBy(dx: -8, dy: -8)) }
        focused = next
        onHoverCode?(nil, .zero)
        guard let next else { return }
        let frame = frame(of: next)
        scrollToVisible(frame.insetBy(dx: 0, dy: -24))
        setNeedsDisplay(frame.insetBy(dx: -8, dy: -8))
        if case .code(let region) = next.stop { onHoverCode?(region, frame) }
    }

    @discardableResult
    func activateFocused() -> Bool {
        guard let focused else { return false }
        switch focused.stop {
        case .link(let link): clicked(onLink: link, at: focused.range.location)
        case .cell(let cell): _ = press(cell)
        case .code: onCopyCode?()
        }
        return true
    }

    func frame(of target: Focused) -> NSRect {
        guard let layout = layoutManager, let container = textContainer else { return .zero }
        // 只排过看得见的：后面的先排到那里，才知道在哪
        layout.ensureLayout(forCharacterRange: NSRange(location: 0, length: NSMaxRange(target.range)))
        let glyphs = layout.glyphRange(forCharacterRange: target.range, actualCharacterRange: nil)
        let origin = textContainerOrigin
        if case .code(let region) = target.stop {
            return layout.boundsRect(for: region.block, glyphRange: glyphs).offsetBy(dx: origin.x, dy: origin.y)
        }
        return layout.boundingRect(forGlyphRange: glyphs, in: container).offsetBy(dx: origin.x, dy: origin.y)
    }

    /// 焦点框。正文不是第一响应者时不画
    func drawFocus() {
        guard let focused, window?.firstResponder === self else { return }
        var frame = frame(of: focused)
        if case .code(let region) = focused.stop {
            // 外边距不算在框里
            let margin = { region.block.width(for: .margin, edge: $0) }
            frame.origin.x += margin(.minX)
            frame.origin.y += margin(.minY)
            frame.size.width -= margin(.minX) + margin(.maxX)
            frame.size.height -= margin(.minY) + margin(.maxY)
        }
        let path = NSBezierPath(roundedRect: frame.insetBy(dx: -3, dy: -3), xRadius: 5, yRadius: 5)
        path.lineWidth = 3
        NSColor.keyboardFocusIndicatorColor.setStroke()
        path.stroke()
    }
}
