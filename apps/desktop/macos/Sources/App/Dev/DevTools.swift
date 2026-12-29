#if DEV_TOOLS
    import AppKit
    import SecureNoteCore
    import SecureNoteKit

    /// 量内存、截图用的入口，只在 `build.sh --dev` 里有：数据放在 SN_DEV_DIR，机密存成文件、不碰钥匙串。
    /// SN_DEV_URL、SN_DEV_PASSWORD 都有时自动登录。标准输入一行一条命令，做完打印一行 `ok`。
    @MainActor
    enum DevTools {
        private static var root: URL {
            URL(filePath: ProcessInfo.processInfo.environment["SN_DEV_DIR"] ?? "/tmp/sn-dev")
        }

        static func environment() throws -> (directory: DataDirectory, secrets: SecretStore) {
            try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
            return (DataDirectory(url: root), FileSecrets(root: root))
        }

        static func start(_ app: AppDelegate, accounts: AccountController, sync: SyncController) {
            let environment = ProcessInfo.processInfo.environment
            if let appearance = environment["SN_DEV_APPEARANCE"] {
                NSApp.appearance = NSAppearance(named: appearance == "dark" ? .darkAqua : .aqua)
            }
            // 量的时候不一定在最前面
            sync.setActive(true)
            if accounts.account == nil, let url = environment["SN_DEV_URL"],
                let password = environment["SN_DEV_PASSWORD"]
            {
                Task {
                    do {
                        let found = try await accounts.probe(address: url, access: nil)
                        try await accounts.login(found, access: nil, password: password, turnstileToken: nil)
                    } catch {
                        print("login failed: \(error)")
                    }
                }
            }
            Thread.detachNewThread {
                while let line = readLine() {
                    DispatchQueue.main.async { MainActor.assumeIsolated { run(line, app, sync) } }
                }
            }
            report("ready")
        }

        private static func run(_ line: String, _ app: AppDelegate, _ sync: SyncController) {
            let words = line.split(separator: " ", maxSplits: 1).map(String.init)
            let argument = words.count > 1 ? words[1] : ""
            let list = app.mainWindow?.list
            switch words.first {
            case "status":
                return report(
                    "ok main=\(app.mainWindow != nil) running=\(sync.isRunning) problem=\(sync.problem.map { "\($0)" } ?? "none")"
                )
            case "row": list?.select(row: Int(argument) ?? 0)
            case "read":
                // 等这篇排完再答复
                list?.select(row: Int(argument) ?? 0)
                return whenRendered(app)
            case "scroll": app.mainWindow?.reader.scroll(toFraction: Double(argument) ?? 0)
            case "search": app.mainWindow?.search(argument)
            case "select":
                app.mainWindow?.reader.selectForTest(Int(argument) ?? 0)
            case "find": app.mainWindow?.reader.findForTest(argument)
            case "loop":
                // 从列表开始往后走一圈，记下焦点依次到了哪里
                guard let window = app.mainWindow?.window else { return report("ok none") }
                var seen: [String] = []
                for _ in 0..<8 {
                    seen.append(window.firstResponder.map { "\(type(of: $0))" } ?? "-")
                    window.selectNextKeyView(nil)
                }
                return report("ok " + seen.joined(separator: " > "))
            case "tab": app.mainWindow?.reader.tabForTest(Int(argument) ?? 1)
            case "size":
                let side = argument.split(separator: "x").compactMap { Double($0) }
                if side.count == 2 { app.mainWindow?.window?.setContentSize(NSSize(width: side[0], height: side[1])) }
            case "place":
                // recent、root，或者最外层文件夹的名称
                app.mainWindow?.openForTest(argument)
            case "sync": app.syncNow(nil)
            case "signout": app.signOutNow()
            case "windows":
                return report(NSApp.windows.filter(\.isVisible).map { "\($0.windowNumber)" }.joined(separator: " "))
            case "shot":
                // 截自己的窗口不要录屏权限；这个函数从 macOS 15 的 SDK 里拿掉了，系统里还有
                typealias Capture = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
                guard let symbol = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGWindowListCreateImage") else {
                    return report("ok none")
                }
                for (index, window) in NSApp.windows.filter(\.isVisible).enumerated() {
                    let image = unsafeBitCast(symbol, to: Capture.self)(.null, 8, UInt32(window.windowNumber), 1)?
                        .takeRetainedValue()
                    let data = image.flatMap {
                        NSBitmapImageRep(cgImage: $0).representation(using: .png, properties: [:])
                    }
                    try? data?.write(to: URL(filePath: index == 0 ? "\(argument).png" : "\(argument)-\(index).png"))
                }
            case "draw":
                // 让窗口自己画成图片：锁屏、息屏时也能用，但没有系统合成的毛玻璃
                if let view = app.mainWindow?.window?.contentView?.superview,
                    let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds)
                {
                    view.cacheDisplay(in: view.bounds, to: bitmap)
                    try? bitmap.representation(using: .png, properties: [:])?.write(
                        to: URL(filePath: argument + ".png"))
                }
            case "ax":
                // 读屏看得到的内容，写成一份文本
                var lines: [String] = []
                for window in NSApp.windows where window.isVisible { describe(window, 0, &lines) }
                try? lines.joined(separator: "\n").write(toFile: argument, atomically: true, encoding: .utf8)
            case "hover": app.mainWindow?.reader.hoverFirstCode()
            case "fill": app.connectWindow?.devSubmit(argument)
            case "form": return report("ok \(app.connectWindow?.devState ?? "none")")
            case "signin": app.mainWindow?.onSignIn?()
            case "quit": NSApp.terminate(nil)
            default: return report("unknown command")
            }
            report("ok")
        }

        private static func describe(_ item: Any, _ depth: Int, _ lines: inout [String]) {
            guard let element = item as? any NSAccessibilityProtocol, depth < 30 else { return }
            let isElement = element.isAccessibilityElement()
            if isElement {
                let texts = [
                    element.accessibilityLabel(), element.accessibilityTitle(),
                    element.accessibilityValue().map { "\($0)" }, element.accessibilityHelp(),
                ].map { $0.map { String($0.prefix(300)).debugDescription } ?? "-" }
                let role = "\(element.accessibilityRole()?.rawValue ?? "?") \(element.accessibilityFrame().integral)"
                lines.append(String(repeating: "  ", count: depth) + ([role] + texts).joined(separator: " | "))
            }
            for child in (element.accessibilityRows() ?? element.accessibilityChildren()) ?? [] {
                describe(child, depth + (isElement ? 1 : 0), &lines)
            }
        }

        private static func whenRendered(_ app: AppDelegate) {
            guard app.mainWindow?.reader.isRendering == true else { return report("ok") }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.005) { MainActor.assumeIsolated { whenRendered(app) } }
        }

        private static func report(_ text: String) {
            print(text)
            fflush(stdout)
        }

        private struct FileSecrets: SecretStore {
            let root: URL

            private func file(_ id: String) -> URL { root.appending(path: "secrets-\(id).json") }

            func load(_ id: String) throws -> Secrets? {
                guard let data = try? Data(contentsOf: file(id)) else { return nil }
                return try JSONDecoder().decode(Secrets.self, from: data)
            }

            func save(_ secrets: Secrets, for id: String) throws {
                try JSONEncoder().encode(secrets).write(to: file(id), options: .atomic)
            }

            func delete(_ id: String) throws { try? FileManager.default.removeItem(at: file(id)) }
        }
    }
#endif
