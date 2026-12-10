// The Mac app: starts Furphy's engine, shows the dashboard in a window, and
// keeps an icon in the menu bar so it can carry on with the window closed.
import AppKit
import ServiceManagement
import WebKit

let dashboard = URL(string: "http://127.0.0.1:4817/")!

final class App: NSObject, NSApplicationDelegate, NSMenuDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    var engine: Process?
    var window: NSWindow!
    var web: WKWebView!
    var statusItem: NSStatusItem!
    var loginItem: NSMenuItem!
    var quitting = false

    func applicationDidFinishLaunching(_ note: Notification) {
        // `open -a Furphy --args --open-at-login` turns on the menu's Open at Login.
        if CommandLine.arguments.contains("--open-at-login") {
            try? SMAppService.mainApp.register()
            UserDefaults.standard.set(SMAppService.mainApp.status == .enabled, forKey: "openAtLoginResult")
        }
        buildMenus()
        buildWindow()
        startEngine()
        web.load(URLRequest(url: dashboard))
        // Started at login: stay quietly in the menu bar.
        let event = NSAppleEventManager.shared().currentAppleEvent
        let atLogin = event?.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
        if !atLogin { show() }
    }

    func startEngine() {
        let resources = Bundle.main.resourceURL!
        let home = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Furphy")
        let data = home.appendingPathComponent("data")
        try? FileManager.default.createDirectory(at: data, withIntermediateDirectories: true)
        let logFile = data.appendingPathComponent("furphy.log")
        FileManager.default.createFile(atPath: logFile.path, contents: nil)

        let process = Process()
        process.executableURL = Bundle.main.executableURL!.deletingLastPathComponent().appendingPathComponent("node")
        process.arguments = [resources.appendingPathComponent("engine/server.mjs").path]
        var env = ProcessInfo.processInfo.environment
        env["FURPHY_HOME"] = home.path
        env["FURPHY_APP"] = "1"
        process.environment = env
        if let log = try? FileHandle(forWritingTo: logFile) {
            process.standardOutput = log
            process.standardError = log
        }
        process.terminationHandler = { [weak self] p in
            DispatchQueue.main.async {
                // A clean exit means another copy is already running; we just show it.
                guard let self, !self.quitting, p.terminationStatus != 0 else { return }
                self.tell("Furphy’s engine stopped", "Quit Furphy and open it again.\n\nDetails are in \(logFile.path)")
            }
        }
        do { try process.run() } catch {
            tell("Furphy couldn’t start", error.localizedDescription)
        }
        engine = process
    }

    func applicationWillTerminate(_ note: Notification) {
        quitting = true
        guard let engine, engine.isRunning else { return }
        engine.terminate()
        engine.waitUntilExit() // gives it time to close the browser
    }

    func tell(_ title: String, _ detail: String) {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = detail
        alert.runModal()
    }

    // MARK: Window

    func buildWindow() {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1060, height: 780),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Furphy"
        window.isReleasedWhenClosed = false
        window.minSize = NSSize(width: 420, height: 400)
        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "furphy")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        window.contentView = web
        window.center()
        window.setFrameAutosaveName("dashboard")
    }

    @objc func show() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        show()
        return false
    }

    // The setup screen's "start when I turn on my Mac" tick box.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.body as? String == "openAtLogin", SMAppService.mainApp.status != .enabled else { return }
        do { try SMAppService.mainApp.register() } catch {
            tell("Couldn’t set Furphy to start by itself", error.localizedDescription)
        }
    }

    // The engine takes a moment to start: keep trying.
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { webView.load(URLRequest(url: dashboard)) }
    }

    // Links that want a new window open in your own browser.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, ["http", "https"].contains(url.scheme) { NSWorkspace.shared.open(url) }
        return nil
    }

    // MARK: Menus

    func buildMenus() {
        let main = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) {
            let menu = NSMenu(title: title)
            items.forEach(menu.addItem)
            let top = NSMenuItem()
            top.submenu = menu
            main.addItem(top)
        }
        func item(_ title: String, _ action: Selector, _ key: String) -> NSMenuItem {
            NSMenuItem(title: title, action: action, keyEquivalent: key)
        }
        add("Furphy", [
            item("About Furphy", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""),
            .separator(),
            item("Hide Furphy", #selector(NSApplication.hide(_:)), "h"),
            .separator(),
            item("Quit Furphy", #selector(NSApplication.terminate(_:)), "q"),
        ])
        add("Edit", [
            item("Undo", Selector(("undo:")), "z"),
            item("Redo", Selector(("redo:")), "Z"),
            .separator(),
            item("Cut", #selector(NSText.cut(_:)), "x"),
            item("Copy", #selector(NSText.copy(_:)), "c"),
            item("Paste", #selector(NSText.paste(_:)), "v"),
            item("Select All", #selector(NSText.selectAll(_:)), "a"),
        ])
        add("Window", [
            item("Minimise", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Zoom", #selector(NSWindow.performZoom(_:)), ""),
            item("Close", #selector(NSWindow.performClose(_:)), "w"),
        ])
        NSApp.mainMenu = main

        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        statusItem.button?.image = NSImage(systemSymbolName: "theatermasks.fill", accessibilityDescription: "Furphy")
        let menu = NSMenu()
        menu.delegate = self
        let open = item("Open Furphy", #selector(show), "")
        open.target = self
        loginItem = item("Open at Login", #selector(toggleLogin), "")
        loginItem.target = self
        menu.addItem(open)
        menu.addItem(loginItem)
        menu.addItem(.separator())
        menu.addItem(item("Quit Furphy", #selector(NSApplication.terminate(_:)), ""))
        statusItem.menu = menu
    }

    func menuWillOpen(_ menu: NSMenu) {
        loginItem.state = SMAppService.mainApp.status == .enabled ? .on : .off
    }

    @objc func toggleLogin() {
        do {
            if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() }
            else { try SMAppService.mainApp.register() }
        } catch {
            tell("Couldn’t change Open at Login", error.localizedDescription)
        }
    }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
