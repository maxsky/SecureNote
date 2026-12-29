import AppKit
import SecureNoteKit

/// 侧栏：「最新」，以「我的文件夹」为根的文件夹树，底下是同步的状态
@MainActor
final class SidebarViewController: NSViewController, NSOutlineViewDataSource, NSOutlineViewDelegate {
    var onSelect: ((NotePlace) -> Void)?

    /// 大纲里的条目：文件夹用 FolderNode，另外两个是固定的
    private final class Fixed {}
    private let recent = Fixed()
    private let root = Fixed()

    private let outline = NSOutlineView()
    private let status = NSTextField.label(.systemFont(ofSize: 11), .secondaryLabelColor)
    private var tree = FolderTree([], sort: "manual")
    private var expanded: Set<String> = []
    private var isRootCollapsed = false
    private var texts = Texts.forLanguage(nil)
    /// 程序自己改选中的行时不往外报
    private var isUpdating = false

    override func loadView() {
        outline.addTableColumn(NSTableColumn(identifier: .init("name")))
        outline.outlineTableColumn = outline.tableColumns[0]
        outline.headerView = nil
        outline.style = .sourceList
        outline.rowSizeStyle = .default
        outline.floatsGroupRows = false
        outline.dataSource = self
        outline.delegate = self
        let scroll = NSScrollView()
        scroll.documentView = outline
        scroll.hasVerticalScroller = true
        scroll.drawsBackground = false

        view = NSView()
        for child in [scroll, status] {
            child.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(child)
        }
        NSLayoutConstraint.activate([
            scroll.topAnchor.constraint(equalTo: view.topAnchor),
            scroll.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            status.topAnchor.constraint(equalTo: scroll.bottomAnchor, constant: 6),
            status.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 16),
            status.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -12),
            status.bottomAnchor.constraint(equalTo: view.bottomAnchor, constant: -10),
        ])
    }

    func show(_ tree: FolderTree, texts: Texts) {
        loadViewIfNeeded()
        self.tree = tree
        self.texts = texts
        outline.setAccessibilityLabel(texts.folders)
        isUpdating = true
        outline.reloadData()
        if !isRootCollapsed { outline.expandItem(root) }
        expand(tree.roots)
        isUpdating = false
    }

    /// 亮哪一行。为空时都不亮；文件夹收在没展开的上级里时也没有可亮的
    func select(_ place: NotePlace?) {
        let item: Any? =
            switch place {
            case .recent: recent
            case .root: root
            case .folder(let id): tree.node(id)
            case .search, nil: nil
            }
        let row = item.map { outline.row(forItem: $0) } ?? -1
        isUpdating = true
        outline.selectRowIndexes(row < 0 ? [] : [row], byExtendingSelection: false)
        isUpdating = false
    }

    func show(status text: String) {
        loadViewIfNeeded()
        status.stringValue = text
    }

    func title(of place: NotePlace) -> String {
        if case .folder(let id) = place, let node = tree.node(id) { return node.name }
        return place == .recent ? texts.recent : texts.root
    }

    private func expand(_ nodes: [FolderNode]) {
        for node in nodes where expanded.contains(node.id) {
            outline.expandItem(node)
            expand(node.children)
        }
    }

    private func children(of item: Any?) -> [Any] {
        switch item {
        case nil: [recent, root]
        case let node as FolderNode: node.children
        case let fixed as Fixed where fixed === root: tree.roots
        default: []
        }
    }

    func outlineView(_ view: NSOutlineView, numberOfChildrenOfItem item: Any?) -> Int { children(of: item).count }

    func outlineView(_ view: NSOutlineView, child index: Int, ofItem item: Any?) -> Any { children(of: item)[index] }

    func outlineView(_ view: NSOutlineView, isItemExpandable item: Any) -> Bool { !children(of: item).isEmpty }

    func outlineView(_ view: NSOutlineView, viewFor column: NSTableColumn?, item: Any) -> NSView? {
        let isRecent = item as? Fixed === recent
        let identifier = NSUserInterfaceItemIdentifier("folder")
        let cell = view.makeView(withIdentifier: identifier, owner: nil) as? NSTableCellView ?? Self.cell(identifier)
        cell.textField?.stringValue = (item as? FolderNode)?.name ?? (isRecent ? texts.recent : texts.root)
        cell.imageView?.image = (isRecent ? ItemIcon.recent : .folder).image
        return cell
    }

    /// 图标和文字的位置、颜色由侧栏的样式管，这里只摆好
    private static func cell(_ identifier: NSUserInterfaceItemIdentifier) -> NSTableCellView {
        let cell = NSTableCellView()
        cell.identifier = identifier
        let text = NSTextField(labelWithString: "")
        text.lineBreakMode = .byTruncatingTail
        text.translatesAutoresizingMaskIntoConstraints = false
        cell.addSubview(text)
        cell.textField = text
        let image = NSImageView()
        image.translatesAutoresizingMaskIntoConstraints = false
        cell.addSubview(image)
        cell.imageView = image
        NSLayoutConstraint.activate([
            image.leadingAnchor.constraint(equalTo: cell.leadingAnchor, constant: 2),
            image.centerYAnchor.constraint(equalTo: cell.centerYAnchor),
            image.widthAnchor.constraint(equalToConstant: 18),
            text.leadingAnchor.constraint(equalTo: image.trailingAnchor, constant: 6),
            text.trailingAnchor.constraint(equalTo: cell.trailingAnchor, constant: -2),
            text.centerYAnchor.constraint(equalTo: cell.centerYAnchor),
        ])
        return cell
    }

    func outlineViewSelectionDidChange(_ notification: Notification) {
        guard !isUpdating, let item = outline.item(atRow: outline.selectedRow) else { return }
        onSelect?((item as? FolderNode).map { .folder($0.id) } ?? (item as? Fixed === recent ? .recent : .root))
    }

    func outlineViewItemDidExpand(_ notification: Notification) {
        let item = notification.userInfo?["NSObject"]
        if let node = item as? FolderNode { expanded.insert(node.id) }
        if item as? Fixed === root { isRootCollapsed = false }
    }

    func outlineViewItemDidCollapse(_ notification: Notification) {
        guard !isUpdating else { return }
        let item = notification.userInfo?["NSObject"]
        if let node = item as? FolderNode { expanded.remove(node.id) }
        if item as? Fixed === root { isRootCollapsed = true }
    }
}
