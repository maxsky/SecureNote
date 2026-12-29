import AppKit
import SecureNoteKit

/// 笔记列表上面的一个子文件夹：图标、名称和笔记的标题一样大
final class FolderRowView: NSTableCellView {
    static let identifier = NSUserInterfaceItemIdentifier("folder")
    static let height: CGFloat = 36

    private let name = NSTextField.label(.systemFont(ofSize: 13, weight: .semibold))

    init() {
        super.init(frame: .zero)
        identifier = Self.identifier
        textField = name
        let icon = NSImageView()
        icon.image = ItemIcon.folder.image
        icon.setContentHuggingPriority(.required, for: .horizontal)
        let row = NSStackView(views: [icon, name])
        row.spacing = 6
        row.translatesAutoresizingMaskIntoConstraints = false
        addSubview(row)
        NSLayoutConstraint.activate([
            row.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 4),
            row.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -4),
            row.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    func show(_ folder: FolderNode, texts: Texts) {
        name.stringValue = folder.name
        setAccessibilityLabel("\(folder.name), \(texts.folder)")
    }
}
