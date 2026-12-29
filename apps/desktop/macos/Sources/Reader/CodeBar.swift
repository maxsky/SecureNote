import AppKit
import SecureNoteKit

/// 代码块右上角的语言名和「复制」，鼠标移上去才有
final class CodeBar: NSView {
    private let label = NSTextField(labelWithString: "")
    private let button = NSButton(title: "", target: nil, action: nil)
    private var region: CodeRegion?
    private var texts = Texts.forLanguage(nil)

    init() {
        super.init(frame: .zero)
        label.font = .systemFont(ofSize: 11)
        label.textColor = Theme.muted
        button.bezelStyle = .accessoryBarAction
        button.controlSize = .small
        button.font = .systemFont(ofSize: 11)
        button.target = self
        button.action = #selector(copyCode)
        let stack = NSStackView(views: [label, button])
        stack.spacing = 8
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: trailingAnchor),
            stack.topAnchor.constraint(equalTo: topAnchor), stack.bottomAnchor.constraint(equalTo: bottomAnchor),
        ])
        isHidden = true
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    func show(_ region: CodeRegion?, in frame: NSRect, texts: Texts) {
        guard let region else {
            isHidden = true
            self.region = nil
            return
        }
        if region !== self.region {
            self.region = region
            self.texts = texts
            label.stringValue = region.label
            label.isHidden = region.label.isEmpty
            button.title = texts.copy
        }
        let size = fittingSize
        let top = region.block.width(for: .margin, edge: .minY)
        setFrameOrigin(NSPoint(x: frame.maxX - size.width - 8, y: frame.minY + top + 6))
        setFrameSize(size)
        isHidden = false
    }

    @objc func copyCode() {
        guard let region else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(region.text, forType: .string)
        button.title = texts.copied
    }
}
