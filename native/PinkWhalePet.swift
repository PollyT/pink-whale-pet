import AppKit
import WebKit

// DSH 粉粉鱼桌宠的 macOS 透明悬浮窗。
// 与 DSH Host 插件通过 stdin / stdout 的 JSON 行通信；界面由本地 WKWebView 提供。

private let outQueue = DispatchQueue(label: "pink-whale-pet.stdout")

private func logError(_ message: String) {
    if let data = (message + "\n").data(using: .utf8) {
        FileHandle.standardError.write(data)
    }
}

private func sendHost(_ object: [String: Any]) {
    guard JSONSerialization.isValidJSONObject(object),
          let data = try? JSONSerialization.data(withJSONObject: object, options: []) else { return }
    var line = String(decoding: data, as: UTF8.self)
    line.append("\n")
    guard let encoded = line.data(using: .utf8) else { return }
    outQueue.sync {
        FileHandle.standardOutput.write(encoded)
    }
}

private func number(_ value: Any?) -> CGFloat? {
    if let n = value as? NSNumber { return CGFloat(truncating: n) }
    if let d = value as? Double { return CGFloat(d) }
    if let i = value as? Int { return CGFloat(i) }
    return nil
}

private final class PetWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

private final class PetWebView: WKWebView {
    override func mouseDown(with event: NSEvent) {
        NSApp.activate(ignoringOtherApps: true)
        window?.makeKey()
        super.mouseDown(with: event)
    }
}

private final class PetBridge: NSObject, WKScriptMessageHandler {
    weak var delegate: PetBridgeDelegate?

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        delegate?.petBridgeDidReceive(body)
    }
}

protocol PetBridgeDelegate: AnyObject {
    func petBridgeDidReceive(_ body: [String: Any])
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, PetBridgeDelegate {
    private var window: PetWindow?
    private var webView: PetWebView?
    private var bridge: PetBridge?
    private var webRoot: URL?
    private var interactiveRects: [CGRect] = []
    private var isDragging = false
    private var isTyping = false
    private var webReady = false
    private var pendingMessages: [[String: Any]] = []
    private var pollTimer: Timer?
    private var mouseMonitor: Any?
    private var dragTimer: Timer?
    private var dragStartMouse: NSPoint?
    private var dragStartOrigin: NSPoint?
    private var suppressPositionSave = true

    private let windowWidth: CGFloat = 432
    private let windowHeight: CGFloat = 270

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        webRoot = resolveWebRoot()
        installMainMenu()
        createWindow()
        loadInterface()
        readHostMessages()
        startClickThroughWatch()
        sendHost(["type": "booted", "pid": Int(ProcessInfo.processInfo.processIdentifier)])
    }

    func applicationWillTerminate(_ notification: Notification) {
        pollTimer?.invalidate()
        dragTimer?.invalidate()
        if let monitor = mouseMonitor {
            NSEvent.removeMonitor(monitor)
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }

    // MARK: - Paths & window

    private func resolveWebRoot() -> URL {
        let args = CommandLine.arguments
        if let index = args.firstIndex(of: "--web-root"), index + 1 < args.count {
            let candidate = URL(fileURLWithPath: args[index + 1], isDirectory: true)
            if FileManager.default.fileExists(atPath: candidate.appendingPathComponent("index.html").path) {
                return candidate
            }
        }
        let bundleRoot = Bundle.main.bundleURL
        let bundled = bundleRoot.appendingPathComponent("Contents/Resources/web", isDirectory: true)
        if FileManager.default.fileExists(atPath: bundled.appendingPathComponent("index.html").path) {
            return bundled
        }
        return URL(fileURLWithPath: FileManager.default.currentDirectoryPath, isDirectory: true)
    }

    private func createWindow() {
        let screens = NSScreen.screens
        let mainScreen = NSScreen.main ?? screens.first
        guard let screen = mainScreen else {
            logError("no screen available")
            NSApp.terminate(nil)
            return
        }

        let defaults = UserDefaults.standard
        let savedX = defaults.object(forKey: "petX") as? Double
        let savedY = defaults.object(forKey: "petY") as? Double
        var width = windowWidth
        var height = min(windowHeight, max(300, screen.visibleFrame.height - 12))
        width = min(width, screen.visibleFrame.width - 16)

        var frame = NSRect(
            x: screen.visibleFrame.maxX - width - 18,
            y: screen.visibleFrame.minY + 8,
            width: width,
            height: height
        )
        if let sx = savedX, let sy = savedY {
            let candidate = NSRect(x: sx, y: sy, width: width, height: height)
            if let owningScreen = screens.first(where: { $0.visibleFrame.intersects(candidate) }) {
                frame = clamp(candidate, to: owningScreen.visibleFrame)
            }
        } else {
            frame = clamp(frame, to: screen.visibleFrame)
        }
        height = frame.height
        width = frame.width

        let window = PetWindow(
            contentRect: frame,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        window.title = "DSH 粉粉鱼"
        let previewBackground = ProcessInfo.processInfo.environment["PINK_WHALE_PREVIEW_BG"] == "1"
        window.isOpaque = previewBackground
        window.backgroundColor = previewBackground
            ? NSColor(calibratedRed: 0.965, green: 0.925, blue: 0.94, alpha: 1)
            : .clear
        window.hasShadow = false
        window.level = .floating
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        window.acceptsMouseMovedEvents = true
        window.ignoresMouseEvents = false
        window.isReleasedWhenClosed = false
        window.isMovableByWindowBackground = false
        window.delegate = self
        window.animationBehavior = .none
        self.window = window
        suppressPositionSave = true
    }

    private func clamp(_ rect: NSRect, to visible: NSRect) -> NSRect {
        var result = rect
        result.size.width = min(result.width, visible.width)
        result.size.height = min(result.height, visible.height)
        result.origin.x = min(max(result.origin.x, visible.minX), visible.maxX - result.width)
        result.origin.y = min(max(result.origin.y, visible.minY), visible.maxY - result.height)
        return result
    }

    private func loadInterface() {
        guard let window, let root = webRoot else { return }
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let bridge = PetBridge()
        bridge.delegate = self
        configuration.userContentController.add(bridge, name: "pet")

        let webView = PetWebView(frame: window.contentView?.bounds ?? NSRect(x: 0, y: 0, width: windowWidth, height: windowHeight), configuration: configuration)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        webView.underPageBackgroundColor = .clear
        webView.allowsBackForwardNavigationGestures = false
        if #available(macOS 13.3, *) {
            webView.isInspectable = true
        }
        window.contentView = webView
        self.bridge = bridge
        self.webView = webView

        let index = root.appendingPathComponent("index.html")
        webView.loadFileURL(index, allowingReadAccessTo: root)
        window.makeKeyAndOrderFront(nil)
        window.orderFrontRegardless()
        suppressPositionSave = false
    }

    private func installMainMenu() {
        let mainMenu = NSMenu()
        let appItem = NSMenuItem()
        mainMenu.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "退出粉粉鱼", action: #selector(quitFromMenu), keyEquivalent: "q")
        appItem.submenu = appMenu

        let editItem = NSMenuItem()
        mainMenu.addItem(editItem)
        let editMenu = NSMenu(title: "编辑")
        editMenu.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "重做", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "复制", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu
        NSApp.mainMenu = mainMenu
    }

    @objc private func quitFromMenu() {
        NSApp.terminate(nil)
    }

    // MARK: - Window motion & click-through

    func windowDidMove(_ notification: Notification) {
        savePosition()
    }

    private func savePosition() {
        guard !suppressPositionSave, !isDragging, let window else { return }
        UserDefaults.standard.set(Double(window.frame.origin.x), forKey: "petX")
        UserDefaults.standard.set(Double(window.frame.origin.y), forKey: "petY")
    }

    // Drag in native screen coordinates instead of trusting DOM screenX/Y.
    // The page and the window can sit on displays with different origins and
    // backing scales (for example a Retina built-in screen plus a 1x monitor),
    // and WKWebView's pointer capture can drop while the window crosses a
    // display boundary. NSWindow motion and NSEvent.mouseLocation are already
    // in the same global point space, so the window follows the physical
    // pointer across every attached display.
    private func beginDragTracking() {
        guard let window else { return }
        dragTimer?.invalidate()
        dragStartMouse = NSEvent.mouseLocation
        dragStartOrigin = window.frame.origin
        let timer = Timer(timeInterval: 1.0 / 120.0, repeats: true) { [weak self] _ in
            self?.trackMouseDrag()
        }
        RunLoop.main.add(timer, forMode: .common)
        dragTimer = timer
        logError("drag started")
    }

    private func trackMouseDrag() {
        guard isDragging, let window,
              let startMouse = dragStartMouse,
              let startOrigin = dragStartOrigin else { return }
        guard NSEvent.pressedMouseButtons & 0x1 != 0 else {
            finishDragTracking()
            return
        }
        let mouse = NSEvent.mouseLocation
        let target = NSPoint(
            x: startOrigin.x + mouse.x - startMouse.x,
            y: startOrigin.y + mouse.y - startMouse.y
        )
        if abs(target.x - window.frame.origin.x) > 0.01 ||
            abs(target.y - window.frame.origin.y) > 0.01 {
            window.setFrameOrigin(target)
        }
    }

    private func finishDragTracking() {
        guard isDragging else { return }
        dragTimer?.invalidate()
        dragTimer = nil
        dragStartMouse = nil
        dragStartOrigin = nil
        isDragging = false
        savePosition()
        refreshClickThrough()
        logError("drag ended")
        // If WebKit stopped delivering mouse-up after crossing a display,
        // this lets the page drop its grabbing cursor and pointer capture.
        dispatchToWeb(["type": "drag-ended"])
    }

    // The page lives in a compact 300pt-tall dock. When a result bubble is
    // present it asks for extra height; grow/shrink upward while keeping the
    // bottom-left anchor (and therefore the pet) fixed on screen.
    private func resizeWindow(to desiredHeight: CGFloat) {
        guard let window else { return }
        var height = max(windowHeight, desiredHeight)
        if let screen = window.screen ?? NSScreen.main {
            let availableAboveBottom = screen.visibleFrame.maxY - window.frame.minY
            if availableAboveBottom >= windowHeight {
                height = min(height, availableAboveBottom)
            }
        }
        height = min(height, 1200)
        if abs(window.frame.height - height) < 0.5 { return }
        var frame = window.frame
        frame.size.height = height
        window.setFrame(frame, display: true, animate: false)
    }

    private func startClickThroughWatch() {
        let timer = Timer(timeInterval: 0.06, repeats: true) { [weak self] _ in
            self?.refreshClickThrough()
        }
        RunLoop.main.add(timer, forMode: .common)
        pollTimer = timer

        let mask: NSEvent.EventTypeMask = [.mouseMoved, .leftMouseDown, .rightMouseDown, .leftMouseDragged]
        mouseMonitor = NSEvent.addGlobalMonitorForEvents(matching: mask) { [weak self] _ in
            self?.refreshClickThrough()
        }
    }

    private func refreshClickThrough() {
        guard let window else { return }
        if isDragging || isTyping {
            if window.ignoresMouseEvents { window.ignoresMouseEvents = false }
            return
        }
        let mouse = NSEvent.mouseLocation
        let local = window.convertPoint(fromScreen: mouse)
        let isInside = interactiveRects.contains { $0.insetBy(dx: -2, dy: -2).contains(local) }
        let shouldIgnore = !isInside
        if window.ignoresMouseEvents != shouldIgnore {
            window.ignoresMouseEvents = shouldIgnore
        }
    }

    // MARK: - JS → native

    func petBridgeDidReceive(_ body: [String: Any]) {
        guard let type = body["type"] as? String else { return }
        switch type {
        case "ready":
            webReady = true
            sendHost(["type": "ready"])
            flushPending()
        case "log":
            if let message = body["message"] as? String {
                logError("[web] \(message)")
            }
        case "regions":
            updateRegions(body)
        case "typing":
            isTyping = (body["value"] as? Bool) == true
            refreshClickThrough()
        case "drag-start":
            if isDragging { return }
            isDragging = true
            window?.ignoresMouseEvents = false
            beginDragTracking()
        case "move-by":
            // Movement is driven by the native mouse tracker. Deltas from the
            // page are intentionally ignored so they cannot double-apply or
            // inject a scale change when the window enters another display.
            break
        case "drag-end":
            finishDragTracking()
        case "resize":
            if let height = number(body["height"]) {
                resizeWindow(to: height)
            }
        case "open-dsh", "reply", "create-session", "seen", "toggle-bubbles", "request-snapshot", "quit-pet":
            sendHost(body)
        case "ping":
            sendHost(["type": "pong"])
        default:
            // Unknown messages are ignored so a future web UI can add harmless hints.
            break
        }
    }

    private func updateRegions(_ body: [String: Any]) {
        guard let window else { return }
        let viewHeight = window.contentView?.bounds.height ?? windowHeight
        var rects: [CGRect] = []
        if let list = body["rects"] as? [[String: Any]] {
            for item in list {
                guard let x = number(item["x"]), let y = number(item["y"]),
                      let w = number(item["w"]), let h = number(item["h"]),
                      w > 0, h > 0 else { continue }
                rects.append(CGRect(x: x, y: viewHeight - (y + h), width: w, height: h))
            }
        }
        interactiveRects = rects
        refreshClickThrough()
    }

    // MARK: - Host → Web

    private func readHostMessages() {
        Thread.detachNewThread { [weak self] in
            while let line = readLine(strippingNewline: true) {
                if line.isEmpty { continue }
                guard let data = line.data(using: .utf8),
                      let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                    logError("invalid JSON from host")
                    continue
                }
                DispatchQueue.main.async {
                    self?.handleHostMessage(object)
                }
            }
            // The DSH host owns this process. EOF means DSH is gone.
            DispatchQueue.main.async {
                NSApp.terminate(nil)
            }
        }
    }

    private func handleHostMessage(_ object: [String: Any]) {
        if webReady {
            dispatchToWeb(object)
        } else {
            pendingMessages.append(object)
            if pendingMessages.count > 30 {
                pendingMessages.removeFirst(pendingMessages.count - 30)
            }
        }
    }

    private func flushPending() {
        let messages = pendingMessages
        pendingMessages.removeAll()
        for message in messages {
            dispatchToWeb(message)
        }
    }

    private func dispatchToWeb(_ object: [String: Any]) {
        guard let webView else { return }
        guard JSONSerialization.isValidJSONObject(object),
              let data = try? JSONSerialization.data(withJSONObject: object, options: []),
              let json = String(data: data, encoding: .utf8) else { return }
        guard let wrapped = try? JSONSerialization.data(withJSONObject: [json], options: []),
              let literal = String(data: wrapped, encoding: .utf8) else { return }
        let script = "window.petNative && window.petNative.receive(\(literal)[0]);"
        DispatchQueue.main.async {
            webView.evaluateJavaScript(script) { _, error in
                if let error {
                    logError("evaluateJavaScript failed: \(error.localizedDescription)")
                }
            }
        }
    }

    // MARK: - Navigation

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        logError("web interface loaded")
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        logError("navigation failed: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        logError("provisional navigation failed: \(error.localizedDescription)")
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        logError("web content process terminated; reloading")
        webReady = false
        if let root = webRoot {
            webView.loadFileURL(root.appendingPathComponent("index.html"), allowingReadAccessTo: root)
        }
    }
}

// MARK: - Entry point

let application = NSApplication.shared
let delegate = AppDelegate()
application.delegate = delegate
application.run()
