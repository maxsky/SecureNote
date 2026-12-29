import Foundation
import SecureNoteCore

/// 侧栏里的一个文件夹。用类：NSOutlineView 按对象认条目
public final class FolderNode {
    public let id: String
    public let name: String
    public fileprivate(set) var children: [FolderNode] = []

    fileprivate init(_ folder: Folder) {
        id = folder.id
        name = folder.name
    }
}

public struct FolderTree {
    public let roots: [FolderNode]
    private let byId: [String: FolderNode]

    /// `sort` 是偏好 `folder_sort` 的写法。上级不在了的放最外层
    public init(_ folders: [Folder], sort: String) {
        var nodes: [String: FolderNode] = [:]
        for folder in folders { nodes[folder.id] = FolderNode(folder) }
        var roots: [FolderNode] = []
        for folder in Self.sorted(folders, by: sort) {
            guard let node = nodes[folder.id] else { continue }
            if let parent = folder.parentId.flatMap({ nodes[$0] }) {
                parent.children.append(node)
            } else {
                roots.append(node)
            }
        }
        self.roots = roots
        byId = nodes
    }

    public func node(_ id: String) -> FolderNode? { byId[id] }

    static func sorted(_ folders: [Folder], by sort: String) -> [Folder] {
        let descending = sort.hasSuffix("_desc")
        let compare: (Folder, Folder) -> ComparisonResult
        switch sort {
        case "manual": compare = { _, _ in .orderedSame }
        case "created_asc", "created_desc": compare = { order($0.createdAt, $1.createdAt) }
        case "updated_asc", "updated_desc": compare = { order($0.updatedAt, $1.updatedAt) }
        default:
            let keys = Dictionary(folders.map { ($0.id, NameKey($0.name)) }, uniquingKeysWith: { first, _ in first })
            compare = { a, b in keys[a.id].flatMap { x in keys[b.id].map { x.compare($0) } } ?? .orderedSame }
        }
        return folders.sorted { a, b in
            switch compare(a, b) {
            case .orderedAscending: !descending
            case .orderedDescending: descending
            // 一样的按手动的顺序，结果是确定的
            case .orderedSame: utf16Less(a.sortKey, b.sortKey) ?? utf16Less(a.id, b.id) ?? false
            }
        }
    }

    private static func order(_ a: Int64, _ b: Int64) -> ComparisonResult {
        a == b ? .orderedSame : a < b ? .orderedAscending : .orderedDescending
    }

    /// 按编码比较，和网页的 `<` 一样；相等时为空
    private static func utf16Less(_ a: String, _ b: String) -> Bool? {
        a == b ? nil : a.utf16.lexicographicallyPrecedes(b.utf16)
    }
}
