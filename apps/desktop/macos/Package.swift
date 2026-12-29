// swift-tools-version: 6.2
// 桌面版的界面（docs/25-desktop-client.md）。Generated/ 里的绑定和静态库由 build.sh 生成，先跑一次它再用 swift build。
import Foundation
import PackageDescription

let root = Context.packageDirectory
/// 量内存、截图用的入口（Sources/App/Dev）：只有 build.sh --dev 才编进去
let dev: [SwiftSetting] = Context.environment["SN_DEV_BUILD"] == "1" ? [.define("DEV_TOOLS")] : []

let package = Package(
    name: "SecureNoteDesktop",
    platforms: [.macOS(.v14)],
    dependencies: [
        // 公式。MIT；build.sh 只打包它带的一套字体
        .package(url: "https://github.com/mgriebling/SwiftMath.git", exact: "1.8.1")
    ],
    targets: [
        .systemLibrary(name: "securenote_ffiFFI", path: "Generated/CoreFFI"),
        // 生成的代码，按 Swift 5 的规则编译
        .target(
            name: "SecureNoteCore",
            dependencies: ["securenote_ffiFFI"],
            path: "Generated/Core",
            swiftSettings: [.swiftLanguageMode(.v5)],
            linkerSettings: [.unsafeFlags(["-L\(root)/../target/release"]), .linkedLibrary("securenote_ffi")]
        ),
        .target(name: "SecureNoteKit", dependencies: ["SecureNoteCore"], path: "Sources/Kit"),
        // 正文的原生排版
        .target(name: "SecureNoteReader", dependencies: ["SecureNoteKit", "SwiftMath"], path: "Sources/Reader"),
        .executableTarget(
            name: "SecureNote", dependencies: ["SecureNoteReader"], path: "Sources/App", swiftSettings: dev),
        // 两个单独的小进程：主程序不加载 WebKit
        .executableTarget(name: "HumanCheck", path: "Sources/HumanCheck"),
        .executableTarget(name: "Drawing", path: "Sources/Drawing"),
        .testTarget(name: "KitTests", dependencies: ["SecureNoteKit"], path: "Tests/KitTests"),
        .testTarget(name: "ReaderTests", dependencies: ["SecureNoteReader"], path: "Tests/ReaderTests"),
    ]
)
