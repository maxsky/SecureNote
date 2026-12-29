import AppKit

/// 列表顶上的一条提示：同步出了问题，或者要重新登录
final class NoticeView: NSView {
    var onAction: (() -> Void)?

    private let text = NSTextField.label(.systemFont(ofSize: 12), lines: 0)
    private let button = NSButton(title: "", target: nil, action: nil)

    init() {
        super.init(frame: .zero)
        isHidden = true
        button.target = self
        button.action = #selector(clicked)
        button.controlSize = .small
        let stack = NSStackView(views: [text, button])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 6
        fill(with: stack, inset: NSEdgeInsets(top: 8, left: 18, bottom: 10, right: 12))
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override var wantsUpdateLayer: Bool { true }

    override func updateLayer() {
        layer?.backgroundColor = NSColor.systemOrange.withAlphaComponent(0.14).cgColor
    }

    func show(_ message: String?, action: String?) {
        if let message, message != text.stringValue {
            // 不抢焦点，读屏念一遍
            NSAccessibility.post(
                element: NSApp as Any, notification: .announcementRequested,
                userInfo: [.announcement: message, .priority: NSAccessibilityPriorityLevel.medium.rawValue])
        }
        isHidden = message == nil
        text.stringValue = message ?? ""
        button.isHidden = action == nil
        button.title = action ?? ""
    }

    @objc private func clicked() { onAction?() }
}
