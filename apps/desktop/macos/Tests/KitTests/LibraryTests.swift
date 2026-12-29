import Foundation
import SecureNoteCore
import Testing

@testable import SecureNoteKit

@Suite("文件夹树和按标题排")
struct LibraryTests {
    private func folder(_ id: String, parent: String? = nil, key: String = "a", time: Int64 = 0) -> Folder {
        Folder(id: id, parentId: parent, name: id, sortKey: key, createdAt: time, updatedAt: -time)
    }

    @Test func sorts() {
        let folders = [
            folder("b", key: "a2", time: 1), folder("甲", key: "a0", time: 3), folder("c", key: "a1", time: 2),
        ]
        func ids(_ sort: String) -> [String] { FolderTree(folders, sort: sort).roots.map(\.id) }
        #expect(ids("manual") == ["甲", "c", "b"])
        #expect(ids("name_asc") == ["b", "c", "甲"])
        #expect(ids("name_desc") == ["甲", "c", "b"])
        #expect(ids("created_asc") == ["b", "c", "甲"])
        #expect(ids("updated_asc") == ["甲", "c", "b"])
        #expect(ids("以后新加的") == ids("name_asc"))
    }

    @Test("上级不在了的放最外层；手动的顺序区分大小写，按编码比")
    func tree() {
        let tree = FolderTree(
            [
                folder("child", parent: "top"), folder("top", key: "Zz"), folder("lost", parent: "gone", key: "a0"),
            ], sort: "manual")
        #expect(tree.roots.map(\.id) == ["top", "lost"])
        #expect(tree.node("top")?.children.map(\.id) == ["child"])
        #expect(tree.node("gone") == nil)
    }

    @Test @MainActor func titles() {
        let titles = [
            NoteTitle(rid: 1, id: "b", title: "same", pinned: false),
            NoteTitle(rid: 2, id: "a", title: "Same", pinned: false),
            NoteTitle(rid: 3, id: "c", title: "中文", pinned: false),
            NoteTitle(rid: 4, id: "d", title: "zzz", pinned: true),
        ]
        #expect(NoteList.sortedByTitle(titles, descending: false) == [4, 2, 1, 3])
        #expect(NoteList.sortedByTitle(titles, descending: true) == [4, 3, 2, 1])
    }
}
