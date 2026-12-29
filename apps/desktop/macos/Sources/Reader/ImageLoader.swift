import AppKit
import ImageIO
import SecureNoteKit

/// 笔记里的图片：画到哪张取哪张，按显示的大小解码，总共只留这么多，滚走的先丢
@MainActor
public final class ImageLoader {
    /// 取图片原来的内容。策略不让取时不会调
    var fetch: ((Media.Source) async throws -> Data)?
    /// 图片的大小刚知道，或者内容到了：重新排或者重新画这一格
    var onChange: ((MediaCell, _ sizeChanged: Bool) -> Void)?
    var onFailure: ((MediaCell, Error) -> Void)?

    private struct Entry {
        let image: CGImage
        let pixels: CGFloat
        var used: Int
        var cost: Int { image.bytesPerRow * image.height }
    }

    private var images: [Media.Source: Entry] = [:]
    private var running: [Media.Source: Task<Void, Never>] = [:]
    /// 等着同一张图的几处
    private var waiting: [Media.Source: [MediaCell]] = [:]
    private var clock = 0
    /// 这一帧开始时的 clock：在它之后用过的就是正在屏幕上的
    private var frame = 0
    var count: Int { images.count }

    func beginFrame() { frame = clock }

    /// 解码后的图片最多占多少内存。正在屏幕上的不算在内、也不丢：两张很长的截图挨着时会超过，
    /// 丢了就会互相挤，没完没了地解码
    static let budget = 24 << 20
    /// 边长超过这么多像素的不解码：防的是故意做的小文件大图
    private nonisolated static let maxPixels = 100_000_000

    struct Undecodable: Error {}

    /// 解码好的图片。没有时去取，到了通过 `onChange` 告诉；`pixels` 是显示出来的长边
    func image(for cell: MediaCell, pixels: CGFloat) -> CGImage? {
        let source = cell.media.source
        clock += 1
        if var entry = images[source] {
            entry.used = clock
            images[source] = entry
            // 窗口拉大了很多才重新解码，等的时候先用小的
            if pixels <= entry.pixels * 1.3 { return entry.image }
            load(cell, pixels)
            return entry.image
        }
        load(cell, pixels)
        return nil
    }

    func reset() {
        running.values.forEach { $0.cancel() }
        running.removeAll()
        waiting.removeAll()
        images.removeAll()
    }

    private func load(_ cell: MediaCell, _ pixels: CGFloat) {
        let source = cell.media.source
        guard let fetch else { return }
        if waiting[source]?.contains(where: { $0 === cell }) != true { waiting[source, default: []].append(cell) }
        guard running[source] == nil else { return }
        running[source] = Task { [weak self] in
            let result: Result<Decoded, Error>
            do {
                let data = try await fetch(source)
                result = .success(try await Self.decode(data, pixels))
            } catch {
                result = .failure(error)
            }
            guard !Task.isCancelled, let self else { return }
            running[source] = nil
            let cells = waiting.removeValue(forKey: source) ?? []
            logged("load image") { try result.get() }
            if case .success(let decoded) = result { keep(decoded, for: source, pixels) }
            for cell in cells {
                let decoded: Decoded
                switch result {
                case .success(let image): decoded = image
                case .failure(let error):
                    onFailure?(cell, error)
                    continue
                }
                let isNew = cell.natural == nil
                if isNew { cell.natural = decoded.natural }
                onChange?(cell, isNew)
            }
        }
    }

    private func keep(_ decoded: Decoded, for source: Media.Source, _ pixels: CGFloat) {
        images[source] = Entry(image: decoded.image, pixels: pixels, used: clock)
        var total = images.values.reduce(0) { $0 + $1.cost }
        for (key, entry) in images.sorted(by: { $0.value.used < $1.value.used })
        where total > Self.budget && key != source && entry.used <= frame {
            images[key] = nil
            total -= entry.cost
        }
    }

    struct Decoded: @unchecked Sendable {
        let image: CGImage
        /// 按 1 倍算的大小
        let natural: NSSize
    }

    /// 只解码到要显示的大小
    nonisolated static func decode(_ data: Data, _ pixels: CGFloat) async throws -> Decoded {
        try autoreleasepool {
            let options = [kCGImageSourceShouldCache: false] as CFDictionary
            guard let source = CGImageSourceCreateWithData(data as CFData, options),
                let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, options) as? [CFString: Any],
                let width = properties[kCGImagePropertyPixelWidth] as? Int,
                let height = properties[kCGImagePropertyPixelHeight] as? Int,
                width > 0, height > 0, width <= maxPixels / height
            else { throw Undecodable() }
            let thumbnail =
                [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceCreateThumbnailWithTransform: true,
                    kCGImageSourceShouldCacheImmediately: true,
                    kCGImageSourceThumbnailMaxPixelSize: min(Int(pixels.rounded(.up)), max(width, height)),
                ] as CFDictionary
            guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbnail) else { throw Undecodable() }
            // 方向 5–8 是转了 90 度的
            let isTurned = (properties[kCGImagePropertyOrientation] as? Int ?? 1) >= 5
            let natural = isTurned ? NSSize(width: height, height: width) : NSSize(width: width, height: height)
            return Decoded(image: image, natural: natural)
        }
    }
}
