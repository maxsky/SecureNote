import AppKit
import SecureNoteCore
import SecureNoteKit

/// 列表里的一篇：图标、标题、时间、一行摘要
final class NoteRowView: NSTableCellView {
    static let identifier = NSUserInterfaceItemIdentifier("note")
    static let height: CGFloat = 54

    private let title = NSTextField.label(.systemFont(ofSize: 13, weight: .semibold))
    private let excerpt = NSTextField.label(.systemFont(ofSize: 12), .secondaryLabelColor)
    private let date = NSTextField.label(.monospacedDigitSystemFont(ofSize: 11, weight: .regular), .secondaryLabelColor)
    private let pin = NSImageView()
    private let icon = NSImageView()

    init() {
        super.init(frame: .zero)
        identifier = Self.identifier
        textField = title
        pin.image = NSImage(systemSymbolName: "pin.fill", accessibilityDescription: nil)?
            .withSymbolConfiguration(.init(pointSize: 9, weight: .regular))
        pin.contentTintColor = .secondaryLabelColor
        date.setContentCompressionResistancePriority(.required, for: .horizontal)
        date.setContentHuggingPriority(.required, for: .horizontal)
        pin.setContentHuggingPriority(.required, for: .horizontal)
        title.setContentHuggingPriority(.init(1), for: .horizontal)
        icon.setContentHuggingPriority(.required, for: .horizontal)
        let top = NSStackView(views: [icon, title, pin, date])
        top.spacing = 6
        for view in [top, excerpt] {
            view.translatesAutoresizingMaskIntoConstraints = false
            addSubview(view)
            view.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 4).isActive = true
            view.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -4).isActive = true
        }
        NSLayoutConstraint.activate([
            top.topAnchor.constraint(equalTo: topAnchor, constant: 9),
            excerpt.topAnchor.constraint(equalTo: top.bottomAnchor, constant: 4),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    func show(_ note: NoteItem?, texts: Texts, time: TimeFormat, byCreation: Bool) {
        guard let note else {
            [title, excerpt, date].forEach { $0.stringValue = "" }
            pin.isHidden = true
            icon.image = nil
            return
        }
        icon.image = (note.isMarkdown ? ItemIcon.markdown : .rich).image
        title.stringValue = note.title.isEmpty ? texts.untitled : note.title
        excerpt.stringValue = note.excerpt.isEmpty ? texts.emptyExcerpt : note.excerpt.replacing("\n", with: " ")
        date.stringValue = time.list(byCreation ? note.createdAt : note.updatedAt)
        pin.isHidden = !note.pinned
        let parts = [title.stringValue, note.pinned ? texts.pinned : nil, date.stringValue, excerpt.stringValue]
        setAccessibilityLabel(parts.compactMap(\.self).joined(separator: ", "))
    }
}
