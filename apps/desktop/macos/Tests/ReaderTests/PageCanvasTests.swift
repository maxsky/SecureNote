import AppKit
import Testing

@testable import SecureNoteReader

/// 画布占内存最多：最多两块，没有笔记就全还回去
@Suite("正文的画布", .serialized)
@MainActor
struct PageCanvasTests {
    private let window = NSWindow(
        contentRect: NSRect(x: 0, y: 0, width: 400, height: 300), styleMask: .titled, backing: .buffered, defer: true)
    private let scroll = NSScrollView(frame: NSRect(x: 0, y: 0, width: 400, height: 300))
    private let canvas = PageCanvas(frame: NSRect(x: 0, y: 0, width: 400, height: 300))
    private let page = ReaderTextView.make()

    init() {
        window.isReleasedWhenClosed = false
        page.frame = scroll.bounds
        page.textStorage?.setAttributedString(
            NSAttributedString(
                string: "█████████", attributes: [.font: NSFont.systemFont(ofSize: 40), .foregroundColor: NSColor.red]))
        page.canvas = canvas
        canvas.page = page
        canvas.wantsLayer = true
        scroll.documentView = page
        window.contentView?.addSubview(canvas)
        window.contentView?.addSubview(scroll)
    }

    @Test func drawsTheText() throws {
        canvas.render()
        let surface = try #require(canvas.surfaces.first)
        surface.lock(options: .readOnly, seed: nil)
        defer { surface.unlock(options: .readOnly, seed: nil) }
        let bytes = surface.baseAddress.assumingMemoryBound(to: UInt8.self)
        var red = 0
        for y in 0..<surface.height {
            for x in 0..<surface.width {
                let pixel = bytes + y * surface.bytesPerRow + x * 4
                if pixel[2] > 200, pixel[1] < 90, pixel[0] < 90 { red += 1 }
            }
        }
        #expect(red > 500)
    }

    @Test func keepsAtMostTwoBuffers() {
        for width in stride(from: 300.0, through: 400, by: 5) {
            canvas.setFrameSize(NSSize(width: width, height: 300))
            for _ in 0..<3 { canvas.render() }
            #expect(canvas.surfaces.count <= 2)
        }
    }

    /// 换了笔记，查找栏和旧位置上的标记都要清掉，焦点留在原处
    @Test func closesFindAndKeepsFocus() {
        let list = NSTextView(frame: NSRect(x: 0, y: 0, width: 10, height: 10))
        window.contentView?.addSubview(list)
        let item = NSMenuItem()
        item.tag = NSTextFinder.Action.showFindInterface.rawValue
        page.performTextFinderAction(item)
        #expect(scroll.isFindBarVisible)
        window.makeFirstResponder(list)
        page.closeFind()
        #expect(!scroll.isFindBarVisible)
        #expect(window.firstResponder === list)
    }

    /// 没有鼠标也能走到链接、代码块，打开、复制
    @Test func tabReachesEverythingThatCanBeOpened() {
        let region = CodeRegion(text: "let a = 1", label: "", block: FrameBlock())
        let text = NSMutableAttributedString(string: "一 链接 二\n代码\n尾")
        text.addAttribute(.link, value: URL(string: "https://a.example")!, range: NSRange(location: 2, length: 2))
        text.addAttribute(.codeRegion, value: region, range: NSRange(location: 7, length: 2))
        page.textStorage?.setAttributedString(text)
        var copied = 0
        page.onCopyCode = { copied += 1 }

        #expect(!page.activateFocused(), "没走到哪里时，回车不归它管")
        #expect(page.moveFocus(forward: true))
        #expect(page.focused?.range.location == 2)
        #expect(page.moveFocus(forward: true))
        #expect(page.focused?.range.location == 7)
        #expect(page.activateFocused())
        #expect(copied == 1)
        #expect(page.moveFocus(forward: false))
        #expect(page.focused?.range.location == 2)
        #expect(!page.moveFocus(forward: false), "到头了交给系统，不困住焦点")
        #expect(page.focused == nil)
    }

    @Test func givesEverythingBackWithoutANote() {
        canvas.render()
        #expect(!canvas.surfaces.isEmpty)
        scroll.documentView = nil
        canvas.render()
        #expect(canvas.surfaces.isEmpty)
        #expect(canvas.layer?.contents == nil)
    }
}
