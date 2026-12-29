import AppKit
import SecureNoteKit

/// 决定显示连接窗口还是主窗口，处理菜单里的命令
@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuItemValidation {
    private var accounts: AccountController!
    private var sync: SyncController!
    private(set) var connectWindow: ConnectWindowController?
    private(set) var mainWindow: MainWindowController?

    var texts: Texts { .forLanguage(accounts?.record?.language) }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSWindow.allowsAutomaticWindowTabbing = false
        // 上次没来得及删的
        MediaStore.removeOpened()
        do {
            #if DEV_TOOLS
                let environment = try DevTools.environment()
            #else
                let environment = (directory: try DataDirectory.standard(), secrets: KeychainStore() as SecretStore)
            #endif
            accounts = AccountController(directory: environment.directory, secrets: environment.secrets)
            sync = SyncController(accounts: accounts)
            accounts.onAccountChange = { [weak self] in self?.accountChanged() }
            accounts.onRecordChange = { [weak self] in self?.recordChanged() }
            NSApp.mainMenu = MainMenu.make(texts)
            _ = try accounts.restore()
            followLanguage()
        } catch {
            return fatal(error)
        }
        show()
        NSApp.activate()
        #if DEV_TOOLS
            DevTools.start(self, accounts: accounts, sync: sync)
        #endif
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        guard let accounts else { return }
        let before = accounts.account?.record.id
        logged("purge lapsed") { try accounts.purgeLapsed() }
        if before != nil, accounts.account == nil { show() }
        sync.setActive(true)
    }

    func applicationDidResignActive(_ notification: Notification) { sync?.setActive(false) }

    func applicationWillTerminate(_ notification: Notification) { MediaStore.removeOpened() }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if !hasVisibleWindows { show() }
        return true
    }

    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

    private func accountChanged() {
        NSApp.mainMenu = MainMenu.make(texts)
        sync.reset()
        show()
    }

    /// 语言、标题在别处改了：当场换，不用重开
    private func recordChanged() {
        followLanguage()
        NSApp.mainMenu = MainMenu.make(texts)
        if let account = accounts.account { mainWindow?.show(account, texts: texts) }
    }

    private func followLanguage() {
        // 实测用的包和正式的同一个标识，不去改它的设置
        #if !DEV_TOOLS
            guard let domain = Bundle.main.bundleIdentifier else { return }
            SystemLanguage.follow(accounts.record?.language, domain: domain)
        #endif
    }

    /// 有本机笔记时是主窗口，没有时是连接窗口
    private func show() {
        guard let account = accounts.account else {
            mainWindow?.close()
            mainWindow = nil
            return showConnect()
        }
        connectWindow?.close()
        connectWindow = nil
        if mainWindow == nil {
            mainWindow = MainWindowController(sync: sync)
            mainWindow?.onSignIn = { [weak self] in self?.showConnect() }
        }
        mainWindow?.show(account, texts: texts)
        mainWindow?.showWindow(nil)
    }

    private func showConnect() {
        if connectWindow == nil { connectWindow = ConnectWindowController(accounts: accounts, texts: texts) }
        connectWindow?.showWindow(nil)
        connectWindow?.window?.makeKeyAndOrderFront(nil)
    }

    // MARK: 菜单

    @objc func syncNow(_ sender: Any?) { sync.syncNow(refreshPreferences: true) }

    @objc func find(_ sender: Any?) { mainWindow?.focusSearch() }

    @objc func findInNote(_ sender: Any?) { mainWindow?.reader.find(.showFindInterface) }

    @objc func findNext(_ sender: Any?) { mainWindow?.reader.find(.nextMatch) }

    @objc func findPrevious(_ sender: Any?) { mainWindow?.reader.find(.previousMatch) }

    @objc func signOut(_ sender: Any?) {
        let alert = NSAlert()
        alert.messageText = texts.signOutTitle
        alert.informativeText = texts.signOutMessage
        alert.addButton(withTitle: texts.signOut.trimmingCharacters(in: ["…"])).hasDestructiveAction = true
        alert.addButton(withTitle: texts.cancel)
        if alert.runModal() == .alertFirstButtonReturn { signOutNow() }
    }

    func signOutNow() {
        let texts = texts
        Task {
            do {
                if try await !accounts.logout() { Self.tell(texts.signOutOffline, ok: texts.ok) }
            } catch {
                Self.tell(error.localizedDescription, ok: texts.ok)
            }
        }
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        switch item.action {
        case #selector(syncNow): accounts?.account?.record.needsLogin == false && !sync.isRunning
        case #selector(signOut), #selector(find): accounts?.account != nil
        case #selector(findInNote), #selector(findNext), #selector(findPrevious): mainWindow?.reader.hasNote == true
        default: true
        }
    }

    private static func tell(_ text: String, ok: String) {
        let alert = NSAlert()
        alert.messageText = text
        alert.addButton(withTitle: ok)
        alert.runModal()
    }

    /// 钥匙串读不了、本地库是更新的版本建的：说清楚原因再退出，不动数据
    private func fatal(_ error: Error) {
        let alert = NSAlert()
        alert.alertStyle = .critical
        alert.messageText = texts.openFailed
        alert.informativeText = String(describing: error)
        alert.addButton(withTitle: texts.quit)
        alert.runModal()
        NSApp.terminate(nil)
    }
}
