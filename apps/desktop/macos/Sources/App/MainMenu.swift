import AppKit
import SecureNoteKit

@MainActor
enum MainMenu {
    static func make(_ texts: Texts) -> NSMenu {
        let main = NSMenu()
        add(
            to: main, title: "SecureNote",
            [
                item(texts.about, #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
                .separator(),
                item(texts.sync, #selector(AppDelegate.syncNow), "r"),
                item(texts.signOut, #selector(AppDelegate.signOut)),
                .separator(),
                item(texts.hide, #selector(NSApplication.hide(_:)), "h"),
                item(texts.hideOthers, #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
                item(texts.showAll, #selector(NSApplication.unhideAllApplications(_:))),
                .separator(),
                item(texts.quit, #selector(NSApplication.terminate(_:)), "q"),
            ])
        add(
            to: main, title: texts.edit,
            [
                item(texts.undo, Selector(("undo:")), "z"),
                item(texts.redo, Selector(("redo:")), "z", [.command, .shift]),
                .separator(),
                item(texts.cut, #selector(NSText.cut(_:)), "x"),
                item(texts.copy, #selector(NSText.copy(_:)), "c"),
                item(texts.paste, #selector(NSText.paste(_:)), "v"),
                item(texts.selectAll, #selector(NSText.selectAll(_:)), "a"),
                .separator(),
                item(texts.findInNote, #selector(AppDelegate.findInNote), "f"),
                item(texts.findNext, #selector(AppDelegate.findNext), "g"),
                item(texts.findPrevious, #selector(AppDelegate.findPrevious), "g", [.command, .shift]),
                item(texts.find, #selector(AppDelegate.find), "f", [.command, .option]),
            ])
        add(
            to: main, title: texts.view,
            [
                item(
                    texts.toggleSidebar, #selector(NSSplitViewController.toggleSidebar(_:)), "s", [.command, .control])
            ])
        let window = add(
            to: main, title: texts.window,
            [
                item(texts.minimize, #selector(NSWindow.performMiniaturize(_:)), "m"),
                item(texts.zoom, #selector(NSWindow.performZoom(_:))),
                item(texts.close, #selector(NSWindow.performClose(_:)), "w"),
            ])
        NSApp.windowsMenu = window
        return main
    }

    @discardableResult
    private static func add(to main: NSMenu, title: String, _ items: [NSMenuItem]) -> NSMenu {
        let menu = NSMenu(title: title)
        items.forEach(menu.addItem)
        let holder = NSMenuItem()
        holder.submenu = menu
        main.addItem(holder)
        return menu
    }

    private static func item(
        _ title: String, _ action: Selector, _ key: String = "", _ modifiers: NSEvent.ModifierFlags = .command
    ) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
        item.keyEquivalentModifierMask = modifiers
        return item
    }
}
