import Foundation
import SecureNoteCore

/// 列表显示什么
public enum NotePlace: Equatable, Sendable {
    /// 所有文件夹里的，最近编辑的在前
    case recent
    /// 最外层：没放进文件夹的
    case root
    case folder(String)
    case search(String)
}

/// 列表的数据：只留行号，滚到哪里再取那几十行，看不见的不占内存
@MainActor
public final class NoteList {
    public private(set) var rids: [Int64] = []
    /// 搜索的结果太多，只列了前面的
    public private(set) var isTruncated = false

    private let library: Library
    private var pages: [Int: [Int64: NoteItem]] = [:]
    /// 最近用到的页，最近的在后面
    private var recent: [Int] = []

    private static let pageSize = 32
    private static let keptPages = 4
    public static let searchLimit: UInt32 = 200

    public init(library: Library) {
        self.library = library
    }

    /// 重新查一遍。返回顺序或条数变了没有
    @discardableResult
    public func load(_ place: NotePlace, sort: String) throws -> Bool {
        let next: [Int64]
        isTruncated = false
        switch place {
        case .recent: next = try library.recentRids()
        case .root: next = try sorted(nil, sort)
        case .folder(let id): next = try sorted(id, sort)
        case .search(let keyword):
            let hits = try library.search(keyword: keyword, limit: Self.searchLimit)
            isTruncated = hits.more
            next = hits.rids
        }
        pages.removeAll()
        recent.removeAll()
        defer { rids = next }
        return next != rids
    }

    /// 第几行的笔记。刚被删掉的为空
    public func item(at row: Int) -> NoteItem? {
        guard rids.indices.contains(row) else { return nil }
        let page = row / Self.pageSize
        if pages[page] == nil {
            let range = page * Self.pageSize..<min((page + 1) * Self.pageSize, rids.count)
            let items = logged("read rows") { try library.notes(rids: Array(rids[range])) } ?? []
            pages[page] = Dictionary(uniqueKeysWithValues: items.map { ($0.rid, $0) })
        }
        recent.removeAll { $0 == page }
        recent.append(page)
        if recent.count > Self.keptPages { pages[recent.removeFirst()] = nil }
        return pages[page]?[rids[row]]
    }

    private func sorted(_ folder: String?, _ sort: String) throws -> [Int64] {
        switch sort {
        case "title_asc", "title_desc":
            return Self.sortedByTitle(try library.noteTitles(folderId: folder), descending: sort == "title_desc")
        case "updated_asc": return try library.noteRids(folderId: folder, order: .updatedAsc)
        case "created_desc": return try library.noteRids(folderId: folder, order: .createdDesc)
        case "created_asc": return try library.noteRids(folderId: folder, order: .createdAsc)
        default: return try library.noteRids(folderId: folder, order: .updatedDesc)
        }
    }

    /// 置顶的在前，标题按拼音，一样的按 id
    static func sortedByTitle(_ titles: [NoteTitle], descending: Bool) -> [Int64] {
        titles.map { (key: NameKey($0.title), note: $0) }.sorted { a, b in
            if a.note.pinned != b.note.pinned { return a.note.pinned }
            return switch a.key.compare(b.key) {
            case .orderedAscending: !descending
            case .orderedDescending: descending
            case .orderedSame: a.note.id < b.note.id
            }
        }.map(\.note.rid)
    }
}
