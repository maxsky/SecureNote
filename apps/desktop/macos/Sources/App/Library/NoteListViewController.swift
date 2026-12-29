import AppKit
import SecureNoteCore
import SecureNoteKit

/// 列表：先是这一层的子文件夹，再是笔记；最上面是同步的提示
@MainActor
final class NoteListViewController: NSViewController, NSTableViewDataSource, NSTableViewDelegate {
    var onSelect: ((NoteItem?) -> Void)?
    /// 点了一个子文件夹
    var onOpenFolder: ((String) -> Void)?
    var onSignIn: (() -> Void)?

    private let table = ListTableView()
    private let notice = NoticeView()
    private let empty = NSTextField.label(.systemFont(ofSize: 13), .secondaryLabelColor)
    private var notes: NoteList?
    private var place = NotePlace.root
    private var folders: [FolderNode] = []
    private var texts = Texts.forLanguage(nil)
    private var time = TimeFormat(utc: false)
    private var sort = "updated_desc"
    private var selected: Int64?
    private var isUpdating = false

    override func loadView() {
        table.addTableColumn(NSTableColumn(identifier: .init("note")))
        table.headerView = nil
        table.style = .inset
        table.rowHeight = NoteRowView.height
        table.usesAutomaticRowHeights = false
        table.allowsEmptySelection = true
        table.dataSource = self
        table.delegate = self
        table.target = self
        table.action = #selector(clicked)
        table.onReturn = { [weak self] in self?.openSelectedFolder() }
        let scroll = NSScrollView()
        scroll.documentView = table
        scroll.hasVerticalScroller = true

        notice.onAction = { [weak self] in self?.onSignIn?() }
        let stack = NSStackView(views: [notice, scroll])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 0
        view = NSView()
        stack.translatesAutoresizingMaskIntoConstraints = false
        empty.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        view.addSubview(empty)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            stack.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            stack.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            notice.widthAnchor.constraint(equalTo: stack.widthAnchor),
            scroll.widthAnchor.constraint(equalTo: stack.widthAnchor),
            empty.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            empty.centerYAnchor.constraint(equalTo: view.centerYAnchor),
        ])
    }

    /// 换了本地库
    func use(_ notes: NoteList) {
        self.notes = notes
        select(nil)
    }

    func apply(texts: Texts, time: TimeFormat, sort: String) {
        loadViewIfNeeded()
        self.texts = texts
        table.setAccessibilityLabel(texts.noteList)
        self.time = time
        self.sort = sort
    }

    /// `folders` 是这一层的子文件夹；「最新」和搜索结果没有
    func show(_ place: NotePlace, folders: [FolderNode]) {
        guard let notes else { return }
        let moved = place != self.place
        self.place = place
        self.folders = folders
        logged("load list") { try notes.load(place, sort: sort) }
        isUpdating = true
        table.reloadData()
        // 选着的那篇还在就留着，不在了就清掉
        if let selected, let row = notes.rids.firstIndex(of: selected) {
            table.selectRowIndexes([folders.count + row], byExtendingSelection: false)
            onSelect?(notes.item(at: row))
        } else {
            table.deselectAll(nil)
            select(nil)
        }
        isUpdating = false
        if moved, table.numberOfRows > 0 { table.scrollRowToVisible(0) }

        var isSearch = false
        if case .search = place { isSearch = true }
        empty.stringValue = notes.rids.isEmpty && folders.isEmpty ? (isSearch ? texts.searchEmpty : texts.empty) : ""
    }

    /// 搜索结果的条数，写在窗口的副标题里
    var searchSummary: String {
        guard let notes, !notes.rids.isEmpty else { return texts.searchEmpty }
        return notes.isTruncated ? texts.searchTruncated(notes.rids.count) : texts.searchCount(notes.rids.count)
    }

    func show(notice text: String?, action: String?) {
        loadViewIfNeeded()
        notice.show(text, action: action)
    }

    /// 选第几篇笔记，滚到看得见；小于 0 是都不选
    func select(row: Int) {
        guard row >= 0 else { return table.deselectAll(nil) }
        table.selectRowIndexes([folders.count + row], byExtendingSelection: false)
        table.scrollRowToVisible(folders.count + row)
    }

    private func select(_ note: NoteItem?) {
        selected = note?.rid
        onSelect?(note)
    }

    @objc private func clicked() { openFolder(at: table.clickedRow) }

    /// 键盘选中文件夹时只是选中，按回车才进去
    private func openSelectedFolder() { openFolder(at: table.selectedRow) }

    private func openFolder(at row: Int) {
        guard folders.indices.contains(row) else { return }
        onOpenFolder?(folders[row].id)
    }

    /// 这一行的笔记。文件夹那几行没有
    private func note(at row: Int) -> NoteItem? {
        row >= folders.count ? notes?.item(at: row - folders.count) : nil
    }

    func numberOfRows(in tableView: NSTableView) -> Int { folders.count + (notes?.rids.count ?? 0) }

    func tableView(_ tableView: NSTableView, heightOfRow row: Int) -> CGFloat {
        folders.indices.contains(row) ? FolderRowView.height : NoteRowView.height
    }

    func tableView(_ tableView: NSTableView, viewFor column: NSTableColumn?, row: Int) -> NSView? {
        if folders.indices.contains(row) {
            let cell =
                tableView.makeView(withIdentifier: FolderRowView.identifier, owner: nil) as? FolderRowView
                ?? FolderRowView()
            cell.show(folders[row], texts: texts)
            return cell
        }
        let cell =
            tableView.makeView(withIdentifier: NoteRowView.identifier, owner: nil) as? NoteRowView ?? NoteRowView()
        cell.show(note(at: row), texts: texts, time: time, byCreation: sort.hasPrefix("created"))
        return cell
    }

    func tableViewSelectionDidChange(_ notification: Notification) {
        guard !isUpdating else { return }
        select(note(at: table.selectedRow))
    }
}

/// 回车交给外面：进入选中的文件夹
private final class ListTableView: NSTableView {
    var onReturn: (() -> Void)?

    override func keyDown(with event: NSEvent) {
        switch event.keyCode {
        case 36, 76: onReturn?()
        default: super.keyDown(with: event)
        }
    }
}
