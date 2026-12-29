import AppKit

extension NSView {
    /// 放进来并贴满，四边留出 `inset`
    func fill(with view: NSView, inset: NSEdgeInsets = NSEdgeInsets()) {
        view.translatesAutoresizingMaskIntoConstraints = false
        addSubview(view)
        NSLayoutConstraint.activate([
            view.topAnchor.constraint(equalTo: topAnchor, constant: inset.top),
            view.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -inset.bottom),
            view.leadingAnchor.constraint(equalTo: leadingAnchor, constant: inset.left),
            view.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -inset.right),
        ])
    }
}

extension NSTextField {
    static func label(_ font: NSFont, _ color: NSColor = .labelColor, lines: Int = 1) -> NSTextField {
        let label = lines == 1 ? NSTextField(labelWithString: "") : NSTextField(wrappingLabelWithString: "")
        label.font = font
        label.textColor = color
        label.maximumNumberOfLines = lines
        label.isSelectable = false
        if lines == 1 { label.lineBreakMode = .byTruncatingTail }
        label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        return label
    }
}
