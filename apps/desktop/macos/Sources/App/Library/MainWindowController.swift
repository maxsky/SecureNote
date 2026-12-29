import AppKit
import SecureNoteCore
import SecureNoteKit
import SecureNoteReader

/// 主窗口：文件夹、笔记列表、正文三栏，工具栏里是搜索
@MainActor
final class MainWindowController: NSWindowController, NSToolbarDelegate, NSSearchFieldDelegate {
    var onSignIn: (() -> Void)? {
        didSet { list.onSignIn = onSignIn }
    }

    let sidebar = SidebarViewController()
    let list = NoteListViewController()
    let reader = ReaderViewController(
        script: Bundle.main.resourceURL!.appending(path: "reader.js"),
        drawing: Bundle.main.bundleURL.appending(path: "Contents/Helpers/Drawing.app/Contents/MacOS/Drawing"))
    private let sync: SyncController
    private let searchItem = NSSearchToolbarItem(itemIdentifier: .init("search"))
    private var account: OpenAccount?
    private var texts = Texts.forLanguage(nil)
    private var searchDelay: Timer?
    private var tree = FolderTree([], sort: "manual")
    /// 搜索之前选着的地方，清空关键词后回来
    private var place = NotePlace.root

    init(sync: SyncController) {
        self.sync = sync
        let split = NSSplitViewController()
        let sidebarItem = NSSplitViewItem(sidebarWithViewController: sidebar)
        sidebarItem.minimumThickness = 180
        sidebarItem.maximumThickness = 320
        let listItem = NSSplitViewItem(contentListWithViewController: list)
        listItem.minimumThickness = 240
        listItem.maximumThickness = 420
        let detailItem = NSSplitViewItem(viewController: reader)
        detailItem.minimumThickness = 360
        [sidebarItem, listItem, detailItem].forEach(split.addSplitViewItem)
        split.splitView.autosaveName = "main"

        let window = NSWindow(contentViewController: split)
        window.styleMask = [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView]
        window.isReleasedWhenClosed = false
        // 正文的视图会装上卸下，Tab 的次序跟着重算
        window.autorecalculatesKeyViewLoop = true
        window.setContentSize(NSSize(width: 1200, height: 800))
        window.contentMinSize = NSSize(width: 820, height: 480)
        window.center()
        window.setFrameAutosaveName("main")
        super.init(window: window)

        let toolbar = NSToolbar(identifier: "main")
        toolbar.delegate = self
        toolbar.displayMode = .iconOnly
        window.toolbar = toolbar
        window.toolbarStyle = .unified
        searchItem.searchField.delegate = self

        sidebar.onSelect = { [weak self] place in self?.open(place) }
        list.onOpenFolder = { [weak self] id in self?.open(.folder(id)) }
        list.onSelect = { [weak self] note in self?.reader.show(note) }
        sync.onStateChange = { [weak self] in self?.showSyncState() }
        sync.onLibraryChange = { [weak self] in self?.reload() }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    func show(_ account: OpenAccount, texts: Texts) {
        let sameLibrary = self.account?.library === account.library
        self.account = account
        self.texts = texts
        searchItem.searchField.placeholderString = texts.search
        searchItem.label = texts.search
        searchItem.searchField.setAccessibilityLabel(texts.search)
        if !sameLibrary {
            place = .root
            searchItem.searchField.stringValue = ""
            list.use(NoteList(library: account.library))
        }
        reload()
        showSyncState()
    }

    func focusSearch() {
        window?.makeKeyAndOrderFront(nil)
        searchItem.beginSearchInteraction()
    }

    func search(_ keyword: String) {
        searchItem.searchField.stringValue = keyword
        showList()
    }

    // MARK: 内容

    private var keyword: String { searchItem.searchField.stringValue.trimmingCharacters(in: .whitespaces) }

    private func reload() {
        guard let account, let preferences = logged("preferences", { try account.library.status().preferences }) else {
            return
        }
        let time = TimeFormat(utc: preferences.timeDisplay == "utc")
        let folders = logged("folders") { try account.library.folders() } ?? []
        let tree = FolderTree(folders, sort: preferences.folderSort)
        // 选着的文件夹在别处删掉了：回到最外层
        if case .folder(let id) = place, tree.node(id) == nil { place = .root }
        self.tree = tree
        sidebar.show(tree, texts: texts)
        list.apply(texts: texts, time: time, sort: preferences.noteSort)
        reader.apply(account, texts: texts, time: time, externalMedia: preferences.externalMedia)
        window?.title = preferences.appTitle.isEmpty ? account.record.title : preferences.appTitle
        showList()
    }

    #if DEV_TOOLS
        /// recent、root，或者最外层文件夹的名称
        func openForTest(_ name: String) {
            switch name {
            case "recent": open(.recent)
            case "root": open(.root)
            default: tree.roots.first { $0.name == name }.map { open(.folder($0.id)) }
            }
        }
    #endif

    private func open(_ place: NotePlace) {
        self.place = place
        searchItem.searchField.stringValue = ""
        showList()
    }

    private func showList() {
        let isSearching = !keyword.isEmpty
        list.show(isSearching ? .search(keyword) : place, folders: isSearching ? [] : subfolders)
        window?.subtitle = isSearching ? list.searchSummary : sidebar.title(of: place)
        // 搜的是全部笔记：不让某个文件夹还亮着
        sidebar.select(isSearching ? nil : place)
    }

    /// 选着的这一层的子文件夹
    private var subfolders: [FolderNode] {
        switch place {
        case .root: tree.roots
        case .folder(let id): tree.node(id)?.children ?? []
        case .recent, .search: []
        }
    }

    private func showSyncState() {
        guard let account else { return }
        if !sync.isRunning, sync.problem == nil { reader.retryUnloaded() }
        let status = logged("status") { try account.library.status() }
        let time = TimeFormat(utc: status?.preferences.timeDisplay == "utc")
        if sync.isRunning {
            sidebar.show(status: texts.syncing)
        } else if let last = status?.lastSyncedAt {
            sidebar.show(status: texts.syncedAt(time.list(last)))
        } else {
            sidebar.show(status: texts.neverSynced)
        }
        if let until = account.record.keptUntil {
            list.show(notice: texts.needsLogin(time.full(until)), action: texts.signInAgain)
        } else if let problem = sync.problem {
            list.show(notice: texts.describe(problem), action: nil)
        } else {
            list.show(notice: nil, action: nil)
        }
    }

    // MARK: 搜索

    func controlTextDidChange(_ notification: Notification) {
        searchDelay?.invalidate()
        searchDelay = .scheduledTimer(withTimeInterval: 0.2, repeats: false) { [weak self] _ in
            MainActor.assumeIsolated { self?.showList() }
        }
    }

    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        [.toggleSidebar, .sidebarTrackingSeparator, .flexibleSpace, searchItem.itemIdentifier]
    }

    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        toolbarDefaultItemIdentifiers(toolbar)
    }

    func toolbar(
        _ toolbar: NSToolbar, itemForItemIdentifier identifier: NSToolbarItem.Identifier,
        willBeInsertedIntoToolbar: Bool
    ) -> NSToolbarItem? {
        identifier == searchItem.itemIdentifier ? searchItem : nil
    }
}
