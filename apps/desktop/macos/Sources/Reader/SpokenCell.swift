import AppKit

/// 正文里的一格（公式、图片、图表、卡片、勾选框）在读屏里是什么
struct Spoken: Sendable {
    var role = NSAccessibility.Role.image
    let label: String
    var value: Int?
    /// 能按：和点一下一样
    var canPress = false
}

@MainActor
protocol SpokenCell: NSTextAttachmentCell {
    var spoken: Spoken { get }
}

/// 系统只把文字和链接给读屏，附件的格子由 ReaderTextView 用这个补上。位置、内容都是问到时现取
final class CellElement: NSAccessibilityElement {
    private weak var cell: (any SpokenCell)?
    private weak var view: ReaderTextView?

    init(_ cell: any SpokenCell, in view: ReaderTextView) {
        self.cell = cell
        self.view = view
        super.init()
    }

    private func read<T: Sendable>(_ value: @MainActor (any SpokenCell, ReaderTextView) -> T) -> T? {
        // 协议没有标明，实际都在主线程上问
        nonisolated(unsafe) let this = self
        return MainActor.assumeIsolated {
            guard let cell = this.cell, let view = this.view else { return nil }
            return value(cell, view)
        }
    }

    override func isAccessibilityElement() -> Bool { true }

    override func accessibilityParent() -> Any? { view }

    override func accessibilityRole() -> NSAccessibility.Role? { read { cell, _ in cell.spoken.role } }

    override func accessibilityLabel() -> String? { read { cell, _ in cell.spoken.label } }

    override func accessibilityValue() -> Any? { read { cell, _ in cell.spoken.value } ?? nil }

    override func accessibilityFrame() -> NSRect { read { cell, view in view.screenFrame(of: cell) } ?? .zero }

    override func accessibilityPerformPress() -> Bool { read { cell, view in view.press(cell) } ?? false }
}
