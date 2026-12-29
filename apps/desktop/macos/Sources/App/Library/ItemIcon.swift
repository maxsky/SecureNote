import AppKit

/// 列表和侧栏里的图标：文件夹黄色，富文本蓝色，Markdown 青色带 M，「最新」蓝色的钟。
/// 和网页同一套（packages/shared/brand/items，build.sh 拷进 Resources/items）
@MainActor
enum ItemIcon: String {
    case folder, rich, markdown, recent

    private static var loaded: [ItemIcon: NSImage] = [:]

    var image: NSImage? {
        if let image = Self.loaded[self] { return image }
        let url = Bundle.main.url(forResource: rawValue, withExtension: "svg", subdirectory: "items")
        let image = url.flatMap(NSImage.init(contentsOf:))
        image?.size = NSSize(width: 18, height: 18)
        Self.loaded[self] = image
        return image
    }
}
