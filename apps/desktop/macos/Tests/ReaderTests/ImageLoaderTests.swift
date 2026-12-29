import AppKit
import Testing

@testable import SecureNoteKit
@testable import SecureNoteReader

@Suite("图片的缓存", .serialized)
@MainActor
struct ImageLoaderTests {
    /// 两张长截图同时在屏幕上，加起来超过了上限：都留着，不能互相挤掉、没完没了地解码
    @Test func picturesOnScreenDoNotEvictEachOther() async throws {
        let png = try #require(Self.png(width: 1000, height: 4000))
        let loader = ImageLoader()
        var fetched = 0
        loader.fetch = { _ in
            fetched += 1
            return png
        }
        let cells = ["a", "b"].map {
            MediaCell(
                media: Media(kind: .image, source: .attachment($0), name: nil, width: nil, size: nil), content: .image,
                natural: nil, loader: loader)
        }
        // 每到一张就整屏重画一次，和正文的画布一样
        for _ in 0..<12 {
            loader.beginFrame()
            for cell in cells { _ = loader.image(for: cell, pixels: 4000) }
            try await Task.sleep(for: .milliseconds(60))
        }
        #expect(fetched == 2)

        // 滚走之后，再来新的就让位
        loader.beginFrame()
        let other = MediaCell(
            media: Media(kind: .image, source: .attachment("c"), name: nil, width: nil, size: nil), content: .image,
            natural: nil, loader: loader)
        _ = loader.image(for: other, pixels: 4000)
        try await Task.sleep(for: .milliseconds(200))
        #expect(loader.count == 1)
    }

    private static func png(width: Int, height: Int) -> Data? {
        NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height, bitsPerSample: 8, samplesPerPixel: 4,
            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
        )?.representation(using: .png, properties: [:])
    }
}
