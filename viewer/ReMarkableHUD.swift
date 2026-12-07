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
    var image: NSImage?
    var showHint = true

    override func draw(_ dirtyRect: NSRect) {
        let rect = bounds.insetBy(dx: 0.5, dy: 0.5)
        let card = NSBezierPath(roundedRect: rect, xRadius: 10, yRadius: 10)
        NSColor(calibratedRed: 0.984, green: 0.98, blue: 0.969, alpha: 1).setFill()
        card.fill()

        if let image {
            image.draw(in: bounds, from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
        }

        NSColor(calibratedWhite: 0.1, alpha: 0.18).setStroke()
        card.lineWidth = 1
        card.stroke()

        guard showHint else { return }

        let text = "Click two times to fix"
        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 11, weight: .semibold),
            .foregroundColor: NSColor.white,
        ]
        let textSize = (text as NSString).size(withAttributes: attrs)
        let pillWidth = textSize.width + 20
        let pillHeight = textSize.height + 10
        let pillRect = NSRect(
            x: (bounds.width - pillWidth) / 2,
            y: bounds.height - pillHeight - 10,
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
}

@MainActor
final class NoteWindow {
    private let panel: NSPanel
    private let card: NoteCardView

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

        let screen = NSScreen.main ?? NSScreen.screens.first
        let visible = screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        panel.setFrameOrigin(
            NSPoint(x: visible.midX - size.width / 2, y: visible.midY - size.height / 2)
        )
        panel.orderFrontRegardless()
    }

    func move(by dx: CGFloat, dy: CGFloat) {
        let screen = panel.screen ?? NSScreen.main ?? NSScreen.screens.first
        let visible = screen?.visibleFrame ?? panel.frame
        var origin = panel.frame.origin
        origin.x += dx
        origin.y -= dy
        origin.x = min(max(visible.minX, origin.x), max(visible.minX, visible.maxX - panel.frame.width))
        origin.y = min(max(visible.minY, origin.y), max(visible.minY, visible.maxY - panel.frame.height))
        panel.setFrameOrigin(origin)
    }

    func pin() {
        card.showHint = false
        card.needsDisplay = true
    }

    func close() {
        panel.orderOut(nil)
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler {
    private var panel: FloatingPanel!
    private var webView: WKWebView!
    private var statusItem: NSStatusItem!
    private var noteWindow: NoteWindow?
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
        panel.orderFrontRegardless()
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
        let toggleItem = NSMenuItem(title: "Mostrar / Ocultar", action: #selector(togglePanel), keyEquivalent: "")
        toggleItem.target = self
        menu.addItem(toggleItem)

        let snapItem = NSMenuItem(title: "Colocar a la derecha", action: #selector(snapRightAction), keyEquivalent: "")
        snapItem.target = self
        menu.addItem(snapItem)

        let reloadItem = NSMenuItem(title: "Recargar", action: #selector(reloadAction), keyEquivalent: "r")
        reloadItem.target = self
        menu.addItem(reloadItem)

        menu.addItem(NSMenuItem.separator())

        let quitItem = NSMenuItem(title: "Salir", action: #selector(quitApp), keyEquivalent: "q")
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

    private func rightEdgeFrame(width: CGFloat, height: CGFloat) -> NSRect {
        let screen = NSScreen.main ?? NSScreen.screens.first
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
        if panel.isMiniaturized {
            panel.deminiaturize(nil)
        }
        panel.orderFrontRegardless()
    }

    func hideWindow() {
        panel.orderOut(nil)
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
            noteWindow?.close()
            noteWindow = NoteWindow(image: image, size: NSSize(width: width, height: height))
        case "fixMove":
            let dx = (body["dx"] as? NSNumber)?.doubleValue ?? 0
            let dy = (body["dy"] as? NSNumber)?.doubleValue ?? 0
            noteWindow?.move(by: dx, dy: dy)
        case "fixPin":
            noteWindow?.pin()
        case "fixClose":
            noteWindow?.close()
            noteWindow = nil
        default:
            break
        }
    }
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

let rawURL = CommandLine.arguments.dropFirst().first ?? "http://127.0.0.1:3789"
let url = URL(string: rawURL) ?? URL(string: "http://127.0.0.1:3789")!

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = AppDelegate(url: url)
    app.delegate = delegate
    app.run()
}
