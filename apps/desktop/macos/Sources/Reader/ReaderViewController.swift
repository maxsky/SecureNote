import AppKit
import SecureNoteCore
import SecureNoteKit

/// 右边一栏：一篇笔记的标题、时间和正文
@MainActor
public final class ReaderViewController: NSViewController, NSTextViewDelegate {
    private let textView = ReaderTextView.make()
    private let scroll = NSScrollView()
    private let canvas = PageCanvas()
    private let codeBar = CodeBar()
    private let empty = NSTextField(labelWithString: "")
    private let images = ImageLoader()
    private let drawings: DrawingLoader
    private let parser: NoteParser

    private var account: OpenAccount?
    private var texts = Texts.forLanguage(nil)
    private var time = TimeFormat(utc: false)
    private var policy = MediaStore.ExternalPolicy.click
    private var shown: Shown?
    /// 本篇里点过「加载」「直接加载」的外部图片。离开这篇就不算了
    private var allowed: Set<Media.Source> = []
    private var opening: Set<Media.Source> = []
    /// 没载出来的附件图片，重新连上时再试
    private var unloaded: [MediaCell] = []

    /// 显示着的是什么。都没变就不重排，免得同步一次跳一次
    private struct Shown: Equatable {
        let id: String
        let version: Int64?
        let title: String
        let updatedAt: Int64
        let language: String
        let time: String
        let policy: MediaStore.ExternalPolicy
    }

    /// 一篇排完了，给量内存的入口用
    public private(set) var isRendering = false

    public init(script: URL, drawing: URL) {
        drawings = DrawingLoader(executable: drawing)
        parser = NoteParser(script: script)
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError() }

    override public func loadView() {
        scroll.documentView = textView
        scroll.hasVerticalScroller = true
        textView.delegate = self
        canvas.page = textView
        canvas.willDraw = { [weak images] in images?.beginFrame() }
        textView.canvas = canvas
        // 底色由画布画
        scroll.drawsBackground = false
        scroll.contentView.postsBoundsChangedNotifications = true
        NotificationCenter.default.addObserver(
            self, selector: #selector(scrolled), name: NSView.boundsDidChangeNotification, object: scroll.contentView)
        textView.addSubview(codeBar)
        textView.onHoverCode = { [weak self] region, frame in
            guard let self else { return }
            codeBar.show(region, in: frame, texts: texts)
        }
        textView.onCopyCode = { [weak codeBar] in codeBar?.copyCode() }
        images.onChange = { [weak self] cell, sizeChanged in self?.changed(cell, layout: sizeChanged) }
        drawings.onChange = { [weak self] cell in
            guard let self else { return }
            if let hint = cell.hint, let range = range(of: cell) {
                textView.textStorage?.addAttribute(.toolTip, value: hint, range: range)
            }
            changed(cell, layout: true)
        }
        images.onFailure = { [weak self] cell, error in self?.failed(cell, error) }

        empty.font = .systemFont(ofSize: 15)
        empty.textColor = .tertiaryLabelColor
        view = NSView()
        for child in [canvas, scroll, empty] {
            child.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(child)
        }
        NSLayoutConstraint.activate([
            canvas.topAnchor.constraint(equalTo: view.topAnchor),
            canvas.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            canvas.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            canvas.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            scroll.topAnchor.constraint(equalTo: view.topAnchor),
            scroll.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            scroll.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            empty.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            empty.centerYAnchor.constraint(equalTo: view.centerYAnchor),
        ])
    }

    /// 给实测用：打开查找栏，填上要找的。系统的查找剪贴板用完还原
    public func findForTest(_ text: String) {
        let board = NSPasteboard(name: .find)
        let before = board.string(forType: .string)
        view.window?.makeFirstResponder(textView)
        let item = NSMenuItem()
        item.tag = NSTextFinder.Action.showFindInterface.rawValue
        textView.performTextFinderAction(item)
        func field(_ view: NSView?) -> NSSearchField? {
            (view as? NSSearchField) ?? view?.subviews.lazy.compactMap(field).first
        }
        if let field = field(scroll.findBarView) {
            field.stringValue = text
            field.sendAction(field.action, to: field.target)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
            board.clearContents()
            if let before { board.setString(before, forType: .string) }
        }
    }

    /// 给实测用：在正文里按几下 Tab
    public func tabForTest(_ count: Int) {
        view.window?.makeFirstResponder(textView)
        for _ in 0..<count { _ = textView.moveFocus(forward: true) }
    }

    /// 给实测用：选中开头的若干字
    public func selectForTest(_ count: Int) {
        let length = min(count, textView.textStorage?.length ?? 0)
        view.window?.makeFirstResponder(textView)
        textView.setSelectedRange(NSRange(location: 0, length: length))
    }

    @objc private func scrolled() { canvas.needsDisplay = true }

    /// 界面语言、时间写法、外部媒体的偏好，和账号
    public func apply(_ account: OpenAccount, texts: Texts, time: TimeFormat, externalMedia: String) {
        self.account = account
        self.texts = texts
        drawings.texts = texts
        self.time = time
        textView.setAccessibilityLabel(texts.noteBody)
        // 不认识的按最保守的来：点了才加载
        policy = MediaStore.ExternalPolicy(rawValue: externalMedia) ?? .click
        let media = account.media
        images.fetch = { [weak self] source in
            switch source {
            case .attachment(let id): return try await media.image(id)
            case .external(let url, _):
                let viaInstance = self.map { $0.policy == .proxy && !$0.allowed.contains(source) } ?? true
                return try await media.externalImage(url, viaInstance: viaInstance)
            default: throw MediaStore.Failure.unavailable
            }
        }
    }

    public func show(_ note: NoteItem?) {
        loadViewIfNeeded()
        empty.stringValue = texts.noSelection
        empty.isHidden = note != nil
        scroll.isHidden = note == nil
        // 没有笔记时把画布也还回去
        scroll.documentView = note == nil ? nil : textView
        canvas.needsDisplay = true
        guard let note, let account else {
            shown = nil
            clear()
            textView.textStorage?.setAttributedString(NSAttributedString())
            return
        }
        let edited = time.full(note.updatedAt)
        let version = logged("body version") { try account.library.bodyVersion(noteId: note.id) } ?? nil
        let next = Shown(
            id: note.id, version: version, title: note.title, updatedAt: note.updatedAt, language: texts.language,
            time: edited, policy: policy)
        guard next != shown else { return }
        let isSameNote = next.id == shown?.id
        if next.policy != shown?.policy || !isSameNote { allowed.removeAll() }
        shown = next
        let position = isSameNote ? scroll.contentView.bounds.origin.y : nil
        clear()
        let header = header(note.title.isEmpty ? texts.untitled : note.title, texts.edited(edited))
        guard let body = logged("body", { try account.library.body(noteId: note.id) }) ?? nil else {
            header.append(line(texts.bodyNotDownloaded, .systemFont(ofSize: 14), .secondaryLabelColor, gap: 20))
            start(header, at: nil)
            return fetchBody(of: note)
        }
        render(body, after: header, position: position)
    }

    /// 同步还没排到这篇：先把它下载来
    private func fetchBody(of note: NoteItem) {
        guard let account else { return }
        Task {
            do {
                guard try await account.fetchBody(note.id), shown?.id == note.id, shown?.version == nil else { return }
                show(note)
            } catch {
                logged("fetch body") { throw error }
            }
        }
    }

    private func clear() {
        textView.closeFind()
        textView.focused = nil
        parser.cancel()
        images.reset()
        drawings.reset()
        opening.removeAll()
        unloaded.removeAll()
        codeBar.show(nil, in: .zero, texts: texts)
        isRendering = false
    }

    // MARK: 排版

    private func render(_ body: NoteBody, after header: NSMutableAttributedString, position: CGFloat?) {
        isRendering = true
        var isFirst = true
        parser.parse(body) { [weak self] result, isLast in
            guard let self else { return }
            let renderer = Renderer(texts: texts, mediaCell: cell) { [texts, drawings] kind, source, size in
                DrawingCell(kind: kind, source: source, fontSize: size, texts: texts, loader: drawings)
            }
            switch result {
            case .success(let nodes):
                let part = renderer.render(nodes, isFirst: false)
                if isFirst {
                    let text = NSMutableAttributedString(attributedString: header)
                    text.append(part)
                    start(text, at: position)
                } else {
                    textView.textStorage?.append(part)
                }
                isFirst = false
            case .failure(let error):
                logged("parse body") { throw error }
                // 解析不了也要看得到内容：显示原文
                let code = CodeBlock(text: body.text)
                header.append(renderer.render([.code(code)], isFirst: false))
                start(header, at: nil)
            }
            if isLast {
                isRendering = false
                if let position { textView.scroll(NSPoint(x: 0, y: position)) }
            }
        }
    }

    private func start(_ text: NSAttributedString, at position: CGFloat?) {
        textView.textStorage?.setAttributedString(text)
        textView.setSelectedRange(NSRange(location: 0, length: 0))
        textView.scroll(NSPoint(x: 0, y: position ?? -scroll.contentInsets.top))
    }

    private func header(_ title: String, _ edited: String) -> NSMutableAttributedString {
        let out = NSMutableAttributedString(
            attributedString: line(title, .systemFont(ofSize: 26, weight: .bold), Theme.text, gap: 0))
        out.append(line(edited, .systemFont(ofSize: 12), .secondaryLabelColor, gap: 6, after: 10))
        SharedFonts.settle(out)
        return out
    }

    private func line(_ text: String, _ font: NSFont, _ color: NSColor, gap: CGFloat, after: CGFloat = 0)
        -> NSAttributedString
    {
        let style = NSMutableParagraphStyle()
        style.paragraphSpacingBefore = gap
        style.paragraphSpacing = after
        return NSAttributedString(
            string: text + "\n", attributes: [.font: font, .foregroundColor: color, .paragraphStyle: style])
    }

    // MARK: 图片和文件

    private func cell(_ media: Media) -> MediaCell {
        var natural: NSSize?
        if case .attachment(let id) = media.source, media.kind == .image,
            let item = account?.media.attachment(id), let width = item.width, let height = item.height
        {
            natural = NSSize(width: Double(width), height: Double(height))
        }
        let cell = MediaCell(media: media, content: content(media), natural: natural, loader: images)
        cell.unnamed = texts.image
        return cell
    }

    private func content(_ media: Media) -> MediaCell.Content {
        switch media.source {
        case .attachment(let id):
            guard let item = account?.media.attachment(id) else {
                return .card(.init(title: texts.attachmentUnavailable))
            }
            if media.kind == .image { return .image }
            let size = ByteCountFormatter.string(fromByteCount: item.size, countStyle: .file)
            return .card(.init(title: media.name ?? item.name, detail: size, action: texts.open, isDashed: false))
        case .external(_, let host):
            let kind = texts.externalKind(media.kind)
            if policy == .never { return .card(.init(title: kind, detail: host, action: texts.externalDisabled)) }
            guard media.kind == .image else {
                return .card(.init(title: kind, detail: host, action: texts.openInBrowser))
            }
            if policy != .click || allowed.contains(media.source) { return .image }
            return .card(.init(title: kind, detail: host, action: texts.clickToLoad))
        case .link(let url):
            return .card(.init(title: media.name ?? "", detail: url.absoluteString, action: texts.openInBrowser))
        case .invalid(let address):
            return .card(.init(title: texts.externalInvalid, detail: String(address.prefix(80))))
        case .missing: return .card(.init(title: texts.attachmentUnavailable))
        }
    }

    private func failed(_ cell: MediaCell, _ error: Error) {
        switch cell.media.source {
        case .external(_, let host):
            let canGoDirect = policy == .proxy && !allowed.contains(cell.media.source)
            let action = canGoDirect ? texts.loadDirectly : texts.retry
            cell.content = .card(.init(title: texts.imageFailed, detail: host, action: action))
        default:
            cell.content = .card(.init(title: texts.attachmentFailed, action: texts.retry))
            if MediaStore.isNetworkFailure(error) { unloaded.append(cell) }
        }
        changed(cell, layout: true)
    }

    /// 同步成功了，说明连得上：因为网络没载出来的图不用一张张点
    public func retryUnloaded() {
        let cells = unloaded
        unloaded.removeAll()
        for cell in cells {
            guard case .card = cell.content else { continue }
            cell.content = .image
            changed(cell, layout: true)
        }
    }

    /// 重新画这一格；大小变了的连同后面的重新排
    private func changed(_ cell: NSTextAttachmentCell, layout sizeChanged: Bool) {
        guard let layout = textView.layoutManager, let range = range(of: cell) else { return }
        if sizeChanged {
            layout.invalidateLayout(forCharacterRange: range, actualCharacterRange: nil)
        }
        layout.invalidateDisplay(forCharacterRange: range)
    }

    private func range(of cell: NSTextAttachmentCell) -> NSRange? {
        guard let storage = textView.textStorage else { return nil }
        var found: NSRange?
        storage.enumerateAttribute(.attachment, in: NSRange(location: 0, length: storage.length)) {
            value, range, stop in
            guard (value as? NSTextAttachment)?.attachmentCell === cell else { return }
            found = range
            stop.pointee = true
        }
        return found
    }

    public func textView(
        _ textView: NSTextView, clickedOn cell: any NSTextAttachmentCellProtocol, in frame: NSRect, at index: Int
    ) {
        guard let cell = cell as? MediaCell, case .card(let card) = cell.content else { return }
        let source = cell.media.source
        switch source {
        case .attachment:
            if cell.media.kind == .image {
                guard !card.action.isEmpty else { return }
                cell.content = .image
                changed(cell, layout: true)
            } else {
                open(cell)
            }
        case .external(let url, _):
            guard policy != .never else { return }
            guard cell.media.kind == .image else { return _ = NSWorkspace.shared.open(url) }
            allowed.insert(source)
            cell.content = .image
            changed(cell, layout: true)
        case .link(let url): NSWorkspace.shared.open(url)
        case .invalid, .missing: break
        }
    }

    /// 双击图片、图表：用系统的「预览」看大图
    public func textView(
        _ textView: NSTextView, doubleClickedOn cell: any NSTextAttachmentCellProtocol, in frame: NSRect, at index: Int
    ) {
        if let cell = cell as? DrawingCell, case .ready(let picture) = cell.result {
            logged("open drawing") {
                NSWorkspace.shared.open(try MediaStore.openable(picture.pdf, name: "\(texts.diagram).pdf"))
            }
            return
        }
        guard let cell = cell as? MediaCell, case .image = cell.content else { return }
        open(cell)
    }

    /// 下载附件，用系统里能打开它的程序打开
    private func open(_ cell: MediaCell) {
        guard case .attachment(let id) = cell.media.source, let store = account?.media,
            opening.insert(cell.media.source).inserted
        else { return }
        let before = cell.content
        if case .card(var card) = before {
            card.action = texts.downloading
            cell.content = .card(card)
            changed(cell, layout: true)
        }
        Task {
            var after = before
            do {
                let file = try await store.download(id)
                if !NSWorkspace.shared.open(file) { NSWorkspace.shared.activateFileViewerSelecting([file]) }
            } catch {
                logged("open attachment") { throw error }
                if case .card(var card) = before {
                    card.action = texts.downloadFailed
                    after = .card(card)
                }
            }
            opening.remove(cell.media.source)
            cell.content = after
            changed(cell, layout: true)
        }
    }

    // MARK: 给菜单和测量的入口

    public var hasNote: Bool { shown != nil }

    /// 系统的查找栏，在这篇里找
    public func find(_ action: NSTextFinder.Action) {
        let item = NSMenuItem()
        item.tag = action.rawValue
        view.window?.makeFirstResponder(textView)
        textView.performTextFinderAction(item)
    }

    public func scroll(toFraction fraction: CGFloat) {
        let top = scroll.contentInsets.top
        let height = max(textView.frame.height - scroll.contentView.bounds.height + top, 0)
        textView.scroll(NSPoint(x: 0, y: height * fraction - top))
    }

    /// 当作鼠标移到了第一个代码块上，给截图用
    public func hoverFirstCode() { textView.hoverFirstCode() }
}
