import AppKit
import CoreText
import Foundation
import Vision
import WebKit

nonisolated func recognizeStrokesWithVision(_ strokes: [[(CGFloat, CGFloat)]]) -> [[String: Any]] {
    let allPts = strokes.flatMap { $0 }
    guard allPts.count >= 2 else { return [] }

    let width = 480
    let height = 180
    let cs = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil,
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: 0,
        space: cs,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { return [] }

    ctx.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))

    // Draw printed anchor "A" on the left at baseline y = 56 (cap height ~66px -> y = 56..122)
    let font = CTFontCreateWithName("Helvetica" as CFString, 92, nil)
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: NSColor.black.cgColor,
    ]
    let attrStr = NSAttributedString(string: "A", attributes: attrs)
    let ctLine = CTLineCreateWithAttributedString(attrStr)
    ctx.saveGState()
    ctx.textPosition = CGPoint(x: 110, y: 56)
    CTLineDraw(ctLine, ctx)
    ctx.restoreGState()

    // Draw user strokes to the right of "A"
    let minX = allPts.map(\.0).min() ?? 0
    let maxX = allPts.map(\.0).max() ?? 1
    let minY = allPts.map(\.1).min() ?? 0
    let maxY = allPts.map(\.1).max() ?? 1
    let w = max(maxX - minX, 0.001)
    let h = max(maxY - minY, 0.001)

    let targetH: CGFloat = 68.0
    let maxW: CGFloat = 96.0
    let scale = min(targetH / h, maxW / w)
    let cx = (minX + maxX) / 2
    let cy = (minY + maxY) / 2
    let originX: CGFloat = 245.0
    let originY: CGFloat = 90.0

    ctx.setStrokeColor(red: 0, green: 0, blue: 0, alpha: 1)
    ctx.setFillColor(red: 0, green: 0, blue: 0, alpha: 1)
    ctx.setLineWidth(5.5)
    ctx.setLineCap(.round)
    ctx.setLineJoin(.round)

    for stroke in strokes where !stroke.isEmpty {
        if stroke.count == 1 {
            let p = stroke[0]
            let x = originX + (p.0 - cx) * scale
            let y = originY - (p.1 - cy) * scale
            ctx.fillEllipse(in: CGRect(x: x - 2.75, y: y - 2.75, width: 5.5, height: 5.5))
            continue
        }
        ctx.beginPath()
        for (i, p) in stroke.enumerated() {
            let x = originX + (p.0 - cx) * scale
            let y = originY - (p.1 - cy) * scale
            if i == 0 {
                ctx.move(to: CGPoint(x: x, y: y))
            } else {
                ctx.addLine(to: CGPoint(x: x, y: y))
            }
        }
        ctx.strokePath()
    }

    guard let img = ctx.makeImage() else { return [] }

    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = false
    req.recognitionLanguages = ["en-US"]

    let handler = VNImageRequestHandler(cgImage: img, options: [:])
    try? handler.perform([req])

    guard let obs = req.results else { return [] }
    var out: [[String: Any]] = []
    for item in obs {
        for cand in item.topCandidates(10) {
            let compact = cand.string.trimmingCharacters(in: .whitespacesAndNewlines)
                .replacingOccurrences(of: " ", with: "")
            let extracted: String
            if compact.count >= 2 && (compact.hasPrefix("A") || compact.hasPrefix("a")) {
                extracted = String(compact.dropFirst())
            } else {
                extracted = compact
            }
            out.append([
                "text": extracted,
                "confidence": Double(cand.confidence),
            ])
        }
    }
    return out
}

nonisolated func runVisionSelfTest() {
    let samples: [(String, [[(CGFloat, CGFloat)]])] = [
        ("H 3-stroke", [[(0.2, 0.2), (0.2, 0.8)], [(0.7, 0.2), (0.7, 0.8)], [(0.2, 0.5), (0.7, 0.5)]]),
        ("H messy", [[(0.22, 0.18), (0.19, 0.82)], [(0.68, 0.24), (0.73, 0.79)], [(0.16, 0.47), (0.76, 0.53)]]),
        ("M 1-stroke", [[(0.2, 0.8), (0.2, 0.2), (0.45, 0.55), (0.7, 0.2), (0.7, 0.8)]]),
        ("M messy", [[(0.2, 0.82), (0.24, 0.22), (0.48, 0.48), (0.68, 0.25), (0.75, 0.78)]]),
        ("N 1-stroke", [[(0.25, 0.8), (0.25, 0.2), (0.65, 0.8), (0.65, 0.2)]]),
        ("N messy", [[(0.22, 0.78), (0.28, 0.22), (0.62, 0.82), (0.7, 0.18)]]),
        ("S cursive", [[(0.7, 0.22), (0.48, 0.18), (0.28, 0.3), (0.35, 0.45), (0.68, 0.56), (0.72, 0.74), (0.48, 0.82), (0.24, 0.76)]]),
        ("S angular", [[(0.7, 0.2), (0.3, 0.2), (0.3, 0.5), (0.7, 0.5), (0.7, 0.8), (0.3, 0.8)]]),
    ]
    for (name, st) in samples {
        let res = recognizeStrokesWithVision(st)
        print("\(name) -> \(res)")
    }
}

final class FloatingPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

final class DragStripView: NSView {
    override func mouseDown(with event: NSEvent) {
        window?.performDrag(with: event)
    }

    override func resetCursorRects() {
        addCursorRect(bounds, cursor: .openHand)
    }
}

final class NoteCardView: NSView {
    static let inset: CGFloat = 4
    static let cornerRadius: CGFloat = 16
    static let closeSize: CGFloat = 24

    var image: NSImage?
    var showHint = true
    var onClose: (() -> Void)?
    var showsClose = false {
        didSet {
            guard showsClose != oldValue else { return }
            needsDisplay = true
            window?.invalidateCursorRects(for: self)
        }
    }

    var cardRect: NSRect { bounds.insetBy(dx: Self.inset, dy: Self.inset) }

    var closeRect: NSRect {
        NSRect(
            x: cardRect.maxX - Self.closeSize - 8,
            y: cardRect.maxY - Self.closeSize - 8,
            width: Self.closeSize,
            height: Self.closeSize
        )
    }

    override func draw(_ dirtyRect: NSRect) {
        let card = NSBezierPath(
            roundedRect: cardRect,
            xRadius: Self.cornerRadius,
            yRadius: Self.cornerRadius
        )
        NSColor(calibratedRed: 0.984, green: 0.98, blue: 0.969, alpha: 1).setFill()
        card.fill()

        if let image {
            NSGraphicsContext.saveGraphicsState()
            card.addClip()
            image.draw(
                in: cardRect,
                from: .zero,
                operation: .sourceOver,
                fraction: 1,
                respectFlipped: true,
                hints: nil
            )
            NSGraphicsContext.restoreGraphicsState()
        }

        NSColor(calibratedWhite: 0.1, alpha: 0.16).setStroke()
        card.lineWidth = 1
        card.stroke()

        if showHint {
            drawHint()
        }
        if showsClose {
            drawClose()
        }
    }

    private func drawHint() {
        let text = "Tap twice to pin"
        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 11, weight: .semibold),
            .foregroundColor: NSColor.white,
        ]
        let textSize = (text as NSString).size(withAttributes: attrs)
        let pillWidth = textSize.width + 20
        let pillHeight = textSize.height + 10
        let pillRect = NSRect(
            x: cardRect.midX - pillWidth / 2,
            y: cardRect.maxY - pillHeight - 10,
            width: pillWidth,
            height: pillHeight
        )
        let pill = NSBezierPath(roundedRect: pillRect, xRadius: pillHeight / 2, yRadius: pillHeight / 2)
        NSColor(calibratedRed: 0.145, green: 0.388, blue: 0.922, alpha: 0.94).setFill()
        pill.fill()
        (text as NSString).draw(
            in: NSRect(x: pillRect.minX + 10, y: pillRect.minY + 5, width: textSize.width, height: textSize.height),
            withAttributes: attrs
        )
    }

    private func drawClose() {
        let rect = closeRect
        NSColor(calibratedWhite: 0.08, alpha: 0.78).setFill()
        NSBezierPath(ovalIn: rect).fill()

        let cross = rect.insetBy(dx: 8, dy: 8)
        let path = NSBezierPath()
        path.lineWidth = 1.9
        path.lineCapStyle = .round
        path.move(to: NSPoint(x: cross.minX, y: cross.minY))
        path.line(to: NSPoint(x: cross.maxX, y: cross.maxY))
        path.move(to: NSPoint(x: cross.minX, y: cross.maxY))
        path.line(to: NSPoint(x: cross.maxX, y: cross.minY))
        NSColor.white.setStroke()
        path.stroke()
    }

    override func resetCursorRects() {
        super.resetCursorRects()
        if showsClose {
            addCursorRect(closeRect, cursor: .pointingHand)
        }
    }

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func mouseDown(with event: NSEvent) {
        guard showsClose else { return }
        let point = convert(event.locationInWindow, from: nil)
        if closeRect.contains(point) {
            onClose?()
        }
    }
}

@MainActor
final class NoteWindow {
    private let panel: NSPanel
    private let card: NoteCardView
    private(set) var isPinned = false
    var onClose: (() -> Void)?

    private var targetOrigin: NSPoint?
    private var motionTimer: Timer?
    private var isHovered = false
    private var isClosing = false

    var frame: NSRect { panel.frame }

    init(image: NSImage, size: NSSize) {
        card = NoteCardView(frame: NSRect(origin: .zero, size: size))
        card.image = image

        panel = NSPanel(
            contentRect: NSRect(origin: .zero, size: size),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.level = .floating
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.ignoresMouseEvents = true
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.contentView = card
        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true

        card.onClose = { [weak self] in
            self?.onClose?()
        }

        let screen = NSScreen.main ?? NSScreen.screens.first
        let visible = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        panel.setFrameOrigin(
            NSPoint(x: visible.midX - size.width / 2, y: visible.midY - size.height / 2)
        )
        let targetFrame = panel.frame
        let reduceMotion = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        if !reduceMotion {
            panel.setFrame(Self.scaled(targetFrame, by: 0.97), display: false)
            panel.alphaValue = 0
        }
        panel.orderFrontRegardless()
        if !reduceMotion {
            NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.26
                context.timingFunction = CAMediaTimingFunction(name: .easeOut)
                panel.animator().alphaValue = 1
                panel.animator().setFrame(targetFrame, display: true)
            }
        }
    }

    deinit {
        motionTimer?.invalidate()
    }

    /// Receives normalized pen deltas (0...1 across the tablet).
    /// The window eases towards the target so bursts of events look smooth.
    func move(by dx: CGFloat, dy: CGFloat) {
        guard !isPinned else { return }

        let usable = Self.usableBounds()
        let gainX = usable.width * 1.3
        let gainY = usable.height * 1.3

        var target = targetOrigin ?? panel.frame.origin
        target.x += dx * gainX
        target.y -= dy * gainY

        let maxX = max(usable.minX, usable.maxX - panel.frame.width)
        let maxY = max(usable.minY, usable.maxY - panel.frame.height)
        target.x = min(max(usable.minX, target.x), maxX)
        target.y = min(max(usable.minY, target.y), maxY)

        targetOrigin = target
        startMotionTimer()
    }

    private static func usableBounds() -> NSRect {
        let frames = NSScreen.screens.map(\.visibleFrame)
        guard let first = frames.first else {
            return NSRect(x: 0, y: 0, width: 1440, height: 900)
        }
        return frames.dropFirst().reduce(first) { $0.union($1) }
    }

    private func startMotionTimer() {
        guard motionTimer == nil else { return }
        let timer = Timer(
            timeInterval: 1.0 / 120.0,
            target: self,
            selector: #selector(stepMotion),
            userInfo: nil,
            repeats: true
        )
        RunLoop.main.add(timer, forMode: .common)
        motionTimer = timer
    }

    private func stopMotion() {
        motionTimer?.invalidate()
        motionTimer = nil
    }

    @objc private func stepMotion() {
        guard let target = targetOrigin else {
            stopMotion()
            return
        }

        let current = panel.frame.origin
        let nextX = current.x + (target.x - current.x) * 0.55
        let nextY = current.y + (target.y - current.y) * 0.55

        if abs(target.x - nextX) < 0.5 && abs(target.y - nextY) < 0.5 {
            panel.setFrameOrigin(target)
            targetOrigin = nil
            stopMotion()
        } else {
            panel.setFrameOrigin(NSPoint(x: nextX, y: nextY))
        }
    }

    func pin() {
        guard !isPinned else { return }
        isPinned = true
        targetOrigin = nil
        stopMotion()
        card.showHint = false
        card.needsDisplay = true
    }

    /// Called periodically while pinned: only shows the close button (and accepts
    /// mouse events) while the mouse cursor is over the window.
    func setHover(_ inside: Bool) {
        guard isPinned, inside != isHovered else { return }
        isHovered = inside
        panel.ignoresMouseEvents = !inside
        card.showsClose = inside
        if inside {
            panel.orderFrontRegardless()
        }
    }

    func close() {
        guard !isClosing else { return }
        isClosing = true
        stopMotion()
        targetOrigin = nil
        card.showsClose = false
        panel.ignoresMouseEvents = true
        guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else {
            panel.orderOut(nil)
            return
        }

        let closeFrame = Self.scaled(panel.frame, by: 0.975)
        NSAnimationContext.runAnimationGroup({ context in
            context.duration = 0.17
            context.timingFunction = CAMediaTimingFunction(name: .easeIn)
            panel.animator().alphaValue = 0
            panel.animator().setFrame(closeFrame, display: true)
        }, completionHandler: { [panel] in
            panel.orderOut(nil)
            panel.alphaValue = 1
        })
    }

    private static func scaled(_ frame: NSRect, by scale: CGFloat) -> NSRect {
        let size = NSSize(width: frame.width * scale, height: frame.height * scale)
        return NSRect(
            x: frame.midX - size.width / 2,
            y: frame.midY - size.height / 2,
            width: size.width,
            height: size.height
        )
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler {
    private var panel: FloatingPanel!
    private var webView: WKWebView!
    private var statusItem: NSStatusItem!
    private var previewNote: NoteWindow?
    private var pinnedNotes: [NoteWindow] = []
    private var hoverTimer: Timer?
    private var isHidingPanel = false
    private var visibilityGeneration = 0
    private let targetURL: URL

    init(url: URL) {
        self.targetURL = url
        super.init()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)

        setupMenuBarItem()
        setupPanel()
        setupStdinListener()

        webView.load(URLRequest(url: targetURL))
        if !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            panel.alphaValue = 0
        }
        panel.orderFrontRegardless()
        // Ordering the window front lets macOS (or Stage Manager) re-place it,
        // so dock it after the window is actually on screen.
        positionDocked()
        animatePanelIn()
    }

    /// Right edge of the active screen, vertically centred.
    private func positionDocked() {
        let size = panel.frame.size
        panel.setFrame(rightEdgeFrame(width: size.width, height: size.height), display: true)
    }

    private func setupMenuBarItem() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let button = statusItem.button {
            if let image = NSImage(systemSymbolName: "pencil.tip", accessibilityDescription: "reMarkable") {
                image.isTemplate = true
                button.image = image
            } else {
                button.title = "rM"
            }
        }

        let menu = NSMenu()
        let toggleItem = NSMenuItem(title: "Show / Hide", action: #selector(togglePanel), keyEquivalent: "")
        toggleItem.target = self
        menu.addItem(toggleItem)

        let snapItem = NSMenuItem(title: "Snap to right", action: #selector(snapRightAction), keyEquivalent: "")
        snapItem.target = self
        menu.addItem(snapItem)

        let reloadItem = NSMenuItem(title: "Reload", action: #selector(reloadAction), keyEquivalent: "r")
        reloadItem.target = self
        menu.addItem(reloadItem)

        menu.addItem(NSMenuItem.separator())

        let quitItem = NSMenuItem(title: "Quit", action: #selector(quitApp), keyEquivalent: "q")
        quitItem.target = self
        menu.addItem(quitItem)

        statusItem.menu = menu
    }

    private func setupPanel() {
        let width: CGFloat = 300
        let height: CGFloat = 400
        let initialFrame = rightEdgeFrame(width: width, height: height)

        panel = FloatingPanel(
            contentRect: initialFrame,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )

        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true
        panel.isMovableByWindowBackground = true
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false
        panel.hasShadow = true
        panel.backgroundColor = NSColor(calibratedRed: 251.0 / 255.0, green: 250.0 / 255.0, blue: 247.0 / 255.0, alpha: 1.0)
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        panel.minSize = NSSize(width: 210, height: 280)
        panel.maxSize = NSSize(width: 600, height: 800)
        panel.contentAspectRatio = NSSize(width: 3, height: 4)

        for buttonType: NSWindow.ButtonType in [.closeButton, .miniaturizeButton, .zoomButton] {
            panel.standardWindowButton(buttonType)?.isHidden = true
        }

        let contentController = WKUserContentController()
        contentController.add(self, name: "hud")

        let config = WKWebViewConfiguration()
        config.userContentController = contentController

        webView = WKWebView(frame: .zero, configuration: config)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.setValue(false, forKey: "drawsBackground")

        let dragStrip = DragStripView(frame: .zero)
        dragStrip.translatesAutoresizingMaskIntoConstraints = false

        let container = NSView(frame: initialFrame)
        container.wantsLayer = true
        container.layer?.backgroundColor = NSColor(calibratedRed: 251.0 / 255.0, green: 250.0 / 255.0, blue: 247.0 / 255.0, alpha: 1.0).cgColor
        panel.contentView = container

        container.addSubview(webView)
        container.addSubview(dragStrip)

        NSLayoutConstraint.activate([
            webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            webView.topAnchor.constraint(equalTo: container.topAnchor),
            webView.bottomAnchor.constraint(equalTo: container.bottomAnchor),

            dragStrip.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            dragStrip.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            dragStrip.topAnchor.constraint(equalTo: container.topAnchor),
            dragStrip.heightAnchor.constraint(equalToConstant: 22),
        ])
    }

    /// The screen the mouse pointer is on, so multi-display setups open on the
    /// display the user is actually looking at.
    private func activeScreen() -> NSScreen? {
        let mouse = NSEvent.mouseLocation
        return NSScreen.screens.first { $0.frame.contains(mouse) }
            ?? NSScreen.main
            ?? NSScreen.screens.first
    }

    private func rightEdgeFrame(width: CGFloat, height: CGFloat) -> NSRect {
        let screen = activeScreen()
        let vf = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let x = vf.maxX - width - 16
        let y = vf.midY - (height / 2)
        return NSRect(x: x, y: y, width: width, height: height)
    }

    private func setupStdinListener() {
        DispatchQueue.global(qos: .background).async { [weak self] in
            while let line = readLine(strippingNewline: true) {
                let cmd = line.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
                Task { @MainActor [weak self] in
                    guard let self else { return }
                    switch cmd {
                    case "WAKE":
                        self.wakeWindow()
                    case "HIDE":
                        self.hideWindow()
                    case "QUIT":
                        NSApp.terminate(nil)
                    case "RELOAD":
                        self.reloadPage()
                    default:
                        break
                    }
                }
            }
            Task { @MainActor in
                NSApp.terminate(nil)
            }
        }
    }

    func wakeWindow() {
        // A pending hide-fade must not order the window out after it is shown again.
        visibilityGeneration &+= 1
        let wasHidden = !panel.isVisible || isHidingPanel
        isHidingPanel = false
        if panel.isMiniaturized {
            panel.deminiaturize(nil)
        }
        if wasHidden && !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            panel.alphaValue = 0
        } else {
            panel.alphaValue = 1
        }
        panel.orderFrontRegardless()
        // Re-ordering a hidden window lets the OS re-place it (Stage Manager,
        // display changes), so restore the docked position only in that case.
        if wasHidden {
            positionDocked()
            animatePanelIn()
            playWindowTransition("open")
        }
    }

    func hideWindow() {
        guard panel.isVisible, !isHidingPanel else { return }
        guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else {
            panel.orderOut(nil)
            return
        }

        isHidingPanel = true
        visibilityGeneration &+= 1
        let generation = visibilityGeneration
        playWindowTransition("close")
        animatePanelLayer(translation: -6, duration: 0.18)
        NSAnimationContext.runAnimationGroup({ context in
            context.duration = 0.18
            context.timingFunction = CAMediaTimingFunction(name: .easeIn)
            panel.animator().alphaValue = 0
        }, completionHandler: { [weak self] in
            MainActor.assumeIsolated {
                guard let self, self.visibilityGeneration == generation else { return }
                self.isHidingPanel = false
                self.panel.orderOut(nil)
                self.panel.alphaValue = 1
            }
        })
    }

    private func animatePanelIn() {
        guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else {
            panel.alphaValue = 1
            return
        }
        animatePanelLayer(translation: -6, duration: 0.24, rising: true)
        NSAnimationContext.runAnimationGroup { context in
            context.duration = 0.24
            context.timingFunction = CAMediaTimingFunction(name: .easeOut)
            panel.animator().alphaValue = 1
        }
    }

    /// Slides the web content a few points to give the window a sense of
    /// settling, without touching the panel frame (Stage Manager may re-place it).
    private func animatePanelLayer(translation: CGFloat, duration: CFTimeInterval, rising: Bool = false) {
        guard let layer = panel.contentView?.layer else { return }
        let move = CABasicAnimation(keyPath: "transform.translation.y")
        move.fromValue = translation
        move.toValue = 0
        move.duration = duration
        move.timingFunction = CAMediaTimingFunction(name: rising ? .easeOut : .easeIn)
        layer.add(move, forKey: "window-transition")
    }

    private func playWindowTransition(_ transition: String) {
        webView.evaluateJavaScript(
            "window.__playWindowSound && window.__playWindowSound('\(transition)')",
            completionHandler: nil
        )
    }

    func reloadPage() {
        webView.reload()
    }

    @objc private func reloadAction() {
        reloadPage()
    }

    @objc private func togglePanel() {
        if panel.isVisible && !panel.isMiniaturized {
            hideWindow()
        } else {
            wakeWindow()
        }
    }

    @objc private func snapRightAction() {
        let size = panel.frame.size
        panel.setFrame(rightEdgeFrame(width: size.width, height: size.height), display: true, animate: true)
        wakeWindow()
    }

    @objc private func quitApp() {
        NSApp.terminate(nil)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }

        switch action {
        case "minimize":
            hideWindow()
        case "focusForInput":
            NSApp.activate(ignoringOtherApps: true)
            panel.makeKeyAndOrderFront(nil)
        case "wake":
            wakeWindow()
        case "recognize":
            let reqId = (body["reqId"] as? NSNumber)?.intValue ?? 0
            let rawStrokes = body["strokes"] as? [[[NSNumber]]] ?? []
            let strokes: [[(CGFloat, CGFloat)]] = rawStrokes.map { stroke in
                stroke.compactMap { pt in
                    guard pt.count >= 2 else { return nil }
                    return (CGFloat(pt[0].doubleValue), CGFloat(pt[1].doubleValue))
                }
            }
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                let candidates = recognizeStrokesWithVision(strokes)
                let jsonData = try? JSONSerialization.data(withJSONObject: candidates, options: [])
                let json = jsonData.flatMap { String(data: $0, encoding: .utf8) } ?? "[]"
                Task { @MainActor [weak self] in
                    _ = try? await self?.webView.evaluateJavaScript("window.__onVisionRecognize && window.__onVisionRecognize(\(reqId), \(json))")
                }
            }
        case "fixWindow":
            guard let dataUrl = body["image"] as? String,
                  let image = imageFromDataUrl(dataUrl) else { break }
            let sourceWidth = max(1, (body["width"] as? NSNumber)?.doubleValue ?? 320)
            let sourceHeight = max(1, (body["height"] as? NSNumber)?.doubleValue ?? 420)
            let screen = NSScreen.main ?? NSScreen.screens.first
            let visible = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
            var width = min(340, visible.width * 0.4)
            var height = width * (sourceHeight / sourceWidth)
            let maxHeight = visible.height * 0.82
            if height > maxHeight {
                height = maxHeight
                width = height * (sourceWidth / sourceHeight)
            }
            previewNote?.close()
            previewNote = nil
            let note = NoteWindow(image: image, size: NSSize(width: width, height: height))
            note.onClose = { [weak self, weak note] in
                guard let self, let note else { return }
                self.webView.evaluateJavaScript(
                    "window.__playNoteWindowSound && window.__playNoteWindowSound('close')",
                    completionHandler: nil
                )
                self.dismiss(note)
            }
            previewNote = note
        case "fixMove":
            let dx = (body["dx"] as? NSNumber)?.doubleValue ?? 0
            let dy = (body["dy"] as? NSNumber)?.doubleValue ?? 0
            previewNote?.move(by: dx, dy: dy)
        case "fixPin":
            guard let note = previewNote else { break }
            previewNote = nil
            note.pin()
            pinnedNotes.append(note)
            startHoverMonitor()
        case "fixClose":
            previewNote?.close()
            previewNote = nil
        default:
            break
        }
    }

    private func dismiss(_ note: NoteWindow) {
        note.close()
        if previewNote === note {
            previewNote = nil
        }
        pinnedNotes.removeAll { $0 === note }
        if pinnedNotes.isEmpty {
            stopHoverMonitor()
        }
    }

    private func startHoverMonitor() {
        guard hoverTimer == nil else { return }
        let timer = Timer(
            timeInterval: 0.12,
            target: self,
            selector: #selector(updateNoteHover),
            userInfo: nil,
            repeats: true
        )
        RunLoop.main.add(timer, forMode: .common)
        hoverTimer = timer
    }

    private func stopHoverMonitor() {
        hoverTimer?.invalidate()
        hoverTimer = nil
    }

    @objc private func updateNoteHover() {
        guard !pinnedNotes.isEmpty else {
            stopHoverMonitor()
            return
        }
        let mouse = NSEvent.mouseLocation
        for note in pinnedNotes {
            note.setHover(note.frame.contains(mouse))
        }
    }
}

@MainActor func sampleNoteImage(size: NSSize) -> NSImage {
    let image = NSImage(size: size)
    image.lockFocus()
    NSColor(calibratedRed: 0.984, green: 0.98, blue: 0.969, alpha: 1).setFill()
    NSRect(origin: .zero, size: size).fill()
    let ink = NSBezierPath()
    ink.lineWidth = 3
    ink.lineCapStyle = .round
    ink.move(to: NSPoint(x: 40, y: size.height - 90))
    ink.curve(
        to: NSPoint(x: size.width - 40, y: size.height - 160),
        controlPoint1: NSPoint(x: 120, y: size.height - 20),
        controlPoint2: NSPoint(x: 200, y: size.height - 230)
    )
    NSColor.black.setStroke()
    ink.stroke()
    ("pinned note" as NSString).draw(
        at: NSPoint(x: 40, y: 40),
        withAttributes: [
            .font: NSFont.systemFont(ofSize: 18),
            .foregroundColor: NSColor.darkGray,
        ]
    )
    image.unlockFocus()
    return image
}

/// Debug helper: `ReMarkableHUD --render-card out.png` renders a pinned note
/// card offscreen so the rounded corners and close button can be checked.
@MainActor func renderNoteCardPreview(to path: String) {
    let size = NSSize(width: 340, height: 447)
    let card = NoteCardView(frame: NSRect(origin: .zero, size: size))
    card.image = sampleNoteImage(size: size)
    card.showHint = true
    card.showsClose = true

    guard let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: Int(size.width),
        pixelsHigh: Int(size.height),
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    ) else { return }

    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    NSColor(calibratedWhite: 0.55, alpha: 1).setFill()
    NSRect(origin: .zero, size: size).fill()
    card.draw(card.bounds)
    NSGraphicsContext.restoreGraphicsState()

    guard let data = rep.representation(using: .png, properties: [:]) else { return }
    try? data.write(to: URL(fileURLWithPath: path))
    print("wrote \(path)")
}

private func imageFromDataUrl(_ value: String) -> NSImage? {
    guard let comma = value.firstIndex(of: ",") else { return nil }
    let encoded = String(value[value.index(after: comma)...])
    guard let data = Data(base64Encoded: encoded) else { return nil }
    return NSImage(data: data)
}

if CommandLine.arguments.contains("--test-vision") {
    runVisionSelfTest()
    exit(0)
}

if let flagIndex = CommandLine.arguments.firstIndex(of: "--render-card") {
    let path = CommandLine.arguments.dropFirst(flagIndex + 1).first ?? "/tmp/remarkable-note-card.png"
    MainActor.assumeIsolated {
        renderNoteCardPreview(to: path)
    }
    exit(0)
}

let rawURL = CommandLine.arguments.dropFirst().first ?? "http://127.0.0.1:3789"
let url = URL(string: rawURL) ?? URL(string: "http://127.0.0.1:3789")!

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = AppDelegate(url: url)
    app.delegate = delegate
    app.run()
}
