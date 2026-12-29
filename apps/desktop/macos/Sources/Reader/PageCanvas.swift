import AppKit
import IOSurface

/// 正文的画布：只有看得见的一屏，由 CPU 画。交给系统画文字会走显卡，翻看时要多占一百多 MB
final class PageCanvas: NSView {
    weak var page: ReaderTextView?
    /// 要画新的一帧了
    var willDraw: (() -> Void)?
    /// 一块在屏幕上，一块在画；停下来只留屏幕上的
    private(set) var surfaces: [IOSurface] = []
    private let space = CGColorSpace(name: CGColorSpace.sRGB)!
    private var isWaiting = false
    private var trim: DispatchWorkItem?

    override var isFlipped: Bool { true }
    override var wantsUpdateLayer: Bool { true }
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    override func updateLayer() { render() }
    override func setFrameSize(_ size: NSSize) {
        super.setFrameSize(size)
        needsDisplay = true
    }
    override func viewDidChangeBackingProperties() {
        super.viewDidChangeBackingProperties()
        needsDisplay = true
    }

    func release() {
        trim?.cancel()
        trim = nil
        surfaces.removeAll()
        layer?.contents = nil
    }

    func render() {
        guard let page, page.enclosingScrollView != nil, let layer, let window else { return release() }
        let scale = window.backingScaleFactor
        let width = Int((bounds.width * scale).rounded(.up))
        let height = Int((bounds.height * scale).rounded(.up))
        guard width > 0, height > 0 else { return }
        guard let surface = next(width, height) else {
            // 两块都还在屏幕上：等下一帧再画
            guard !isWaiting else { return }
            isWaiting = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.004) { [weak self] in
                self?.isWaiting = false
                self?.needsDisplay = true
            }
            return
        }
        willDraw?()
        surface.lock(options: [], seed: nil)
        if let context = CGContext(
            data: surface.baseAddress, width: width, height: height, bitsPerComponent: 8,
            bytesPerRow: surface.bytesPerRow, space: space,
            bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        {
            let visible = page.convert(bounds, from: self)
            context.translateBy(x: 0, y: CGFloat(height))
            context.scaleBy(x: scale, y: -scale)
            let graphics = NSGraphicsContext(cgContext: context, flipped: true)
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = graphics
            effectiveAppearance.performAsCurrentDrawingAppearance {
                NSColor.textBackgroundColor.setFill()
                bounds.fill()
                context.translateBy(x: -visible.minX, y: -visible.minY)
                page.draw(visible)
            }
            NSGraphicsContext.restoreGraphicsState()
        }
        surface.unlock(options: [], seed: nil)
        layer.contentsScale = scale
        layer.contents = surface
        // 停下来就只留正在显示的那一块
        trim?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self else { return }
            // 不要捕获画布：取消了的任务到点才放手，拖动改窗口大小时会攒下一串
            let shown = self.layer?.contents as? IOSurface
            surfaces.removeAll { $0 !== shown }
        }
        trim = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1, execute: work)
    }

    private func next(_ width: Int, _ height: Int) -> IOSurface? {
        surfaces.removeAll { $0.width != width || $0.height != height }
        let shown = layer?.contents as? IOSurface
        if let free = surfaces.first(where: { $0 !== shown && !$0.isInUse }) { return free }
        guard surfaces.count < 2 else { return nil }
        let made = IOSurface(properties: [
            .width: width, .height: height, .bytesPerElement: 4, .pixelFormat: kCVPixelFormatType_32BGRA,
        ])
        if let made {
            // 注明颜色按 sRGB 算，不然广色域的屏幕上会偏艳
            if let profile = space.copyPropertyList() {
                IOSurfaceSetValue(unsafeBitCast(made, to: IOSurfaceRef.self), kIOSurfaceColorSpace, profile)
            }
            surfaces.append(made)
        }
        return made
    }
}
