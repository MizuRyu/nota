import AppKit
import ImageIO
import NotaModel
import NotaStore
import SwiftUI
import UniformTypeIdentifiers
import XCTest
import zlib

// SwiftUI combines accessibility elements. Background probes measure each part independently.
struct LayoutProbe: NSViewRepresentable {
    enum Part: Equatable { case title, chevron, button, noteTitle, noteLabel(String), searchBar }
    let part: Part
    init(_ part: Part) { self.part = part }

    final class Marker: NSView {
        var part: Part?
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
    }

    func makeNSView(context: Context) -> Marker {
        Marker()
    }
    func updateNSView(_ view: Marker, context: Context) { view.part = part }
}

private extension NSView {
    func descendants<T: NSView>(_ type: T.Type) -> [T] {
        subviews.flatMap { view in
            [view as? T].compactMap { $0 } + view.descendants(type)
        }
    }

    func marker(_ part: LayoutProbe.Part) throws -> LayoutProbe.Marker {
        try XCTUnwrap(descendants(LayoutProbe.Marker.self).first { $0.part == part }, "Missing layout marker: \(part)")
    }

    var windowRect: CGRect { convert(bounds, to: nil) }
}

@MainActor
final class UIVerificationTests: XCTestCase {
    private struct Layout {
        let name: String
        let sidebar: CGFloat
        let size: CGSize
        static let narrow = Self(name: "narrow", sidebar: 180, size: CGSize(width: 720, height: 560))
        static let standard = Self(name: "standard", sidebar: 260, size: CGSize(width: 960, height: 640))
        static let wide = Self(name: "wide", sidebar: 480, size: CGSize(width: 1200, height: 720))
    }

    private func withScreen(_ layout: Layout, dark: Bool = false, agentLog: String? = nil,
                            verify: (NSView, NSTextView) throws -> Void) async throws {
        let token = UUID().uuidString
        let directory = FileManager.default.temporaryDirectory.appending(path: token)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: token))
        defer {
            defaults.removePersistentDomain(forName: token)
            try? FileManager.default.removeItem(at: directory)
        }
        defaults.set(layout.sidebar, forKey: "nota.sidebarWidth")
        let settings = AppSettings(defaults: defaults)
        settings.dateFormat = .iso
        let store = try NoteStore(directory: directory)
        let date = Date(timeIntervalSince1970: 946_728_000)
        let longTitle = "狭いサイドバーで日本語の長いメモのタイトルとラベルが隣接する場合の表示を確認する"
        let contents = [Body([.text(longTitle + "\n折り返しと省略表示")]), Library.viewerSampleBody]
        for (index, body) in contents.enumerated() {
            let identifier = "00000000-0000-4000-8000-00000000000\(index)"
            let note = Note(id: try XCTUnwrap(NoteID(identifier)), body: body,
                            revision: try XCTUnwrap(RevisionID(identifier)), createdAt: date, modifiedAt: date,
                            isPinned: index == 0, agentFlag: index == 0 ? "label1" : nil,
                            agentLog: index == 1 ? agentLog : nil)
            _ = try await store.applyServer(note, systemFields: Data())
        }
        let library = Library(store: store)
        let clock = ContinuousClock()
        let deadline = clock.now.advanced(by: .seconds(5))
        while library.notes.count != 2 && clock.now < deadline { try await Task.sleep(for: .milliseconds(10)) }
        XCTAssertEqual(library.notes.count, 2)
        library.selection = try XCTUnwrap(library.notes.first { !$0.isPinned }?.id)

        let screen = LibraryView(library: library, settings: settings)
            .environment(settings)
            .defaultAppStorage(defaults)
            .environment(\.locale, Locale(identifier: "ja_JP"))
            .environment(\.colorScheme, dark ? .dark : .light)
            .tint(.notaAmber)
            .transaction { $0.disablesAnimations = true }
        let host = NSHostingView(rootView: screen)
        host.sizingOptions = []
        let window = NSWindow(contentRect: CGRect(origin: CGPoint(x: -10000, y: -10000), size: layout.size),
                              styleMask: [.borderless], backing: .buffered, defer: false)
        window.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
        window.contentView = host
        defer { window.contentView = nil }
        let readyBy = clock.now.advanced(by: .seconds(5))
        repeat {
            host.layoutSubtreeIfNeeded()
            window.displayIfNeeded()
            if let editor = host.descendants(NSTextView.self).first(where: { $0.isEditable && $0.string.contains("書式サンプル") }),
               host.descendants(LayoutProbe.Marker.self).contains(where: { $0.part == .button }) {
                editor.layoutManager?.ensureLayout(for: try XCTUnwrap(editor.textContainer))
                XCTAssertEqual(host.bounds.size, layout.size)
                try verify(host, editor)
                return
            }
            try await Task.sleep(for: .milliseconds(10))
        } while clock.now < readyBy
        XCTFail("Editor or pinned header did not load at \(layout.name)")
    }

    func testPaneAndPinnedHeaderGeometry() async throws {
        for layout in [Layout.narrow, .standard, .wide] {
            try await withScreen(layout) { host, editor in
                let table = try XCTUnwrap(host.descendants(NSTableView.self).first)
                let sidebar = try XCTUnwrap(table.enclosingScrollView).windowRect
                let handle = try XCTUnwrap(host.descendants(ResizeDragNSView.HandleNSView.self).first).windowRect
                let document = try XCTUnwrap(editor.enclosingScrollView).windowRect
                XCTAssertEqual(handle.minX, layout.sidebar, accuracy: 1)
                XCTAssertEqual(handle.width, 8, accuracy: 0.5)
                XCTAssertGreaterThanOrEqual(sidebar.width, layout.sidebar - 2)
                XCTAssertLessThanOrEqual(sidebar.maxX, handle.minX)
                XCTAssertGreaterThanOrEqual(document.minX, handle.maxX)
                XCTAssertGreaterThanOrEqual(document.width, layout.size.width - layout.sidebar - 9)
                for rect in [sidebar, handle, document] {
                    XCTAssertGreaterThan(rect.height, layout.size.height / 2)
                    XCTAssertTrue(host.windowRect.contains(rect), "\(layout.name): \(rect)")
                }

                let button = try host.marker(.button).windowRect
                let title = try host.marker(.title).windowRect
                let chevron = try host.marker(.chevron).windowRect
                let searchBar = try host.marker(.searchBar).windowRect
                for rect in [button, title, chevron, searchBar] {
                    XCTAssertFalse(rect.isEmpty)
                }
                // 検索バーとリストのスクロール領域が物理的に分離され、スクロール時に文字被りしないことを検証する
                XCTAssertLessThanOrEqual(sidebar.maxY, searchBar.minY + 1)
                let row = try XCTUnwrap(host.descendants(NSTableRowView.self).first { $0.windowRect.contains(CGPoint(x: button.midX, y: button.midY)) })
                XCTAssertTrue(row.windowRect.contains(button))
                XCTAssertTrue(sidebar.contains(button))
                XCTAssertTrue(button.contains(title))
                XCTAssertTrue(button.contains(chevron))
                XCTAssertLessThan(title.maxX, chevron.minX)
                XCTAssertGreaterThanOrEqual(button.maxX - chevron.maxX, 5)

                if layout.sidebar == Layout.narrow.sidebar {
                    let label = try host.marker(.noteLabel("label1"))
                    let noteRow = try XCTUnwrap(host.descendants(NSTableRowView.self).first { label.isDescendant(of: $0) })
                    let noteTitle = try noteRow.marker(.noteTitle).windowRect
                    XCTAssertFalse(noteTitle.isEmpty)
                    XCTAssertFalse(label.windowRect.isEmpty)
                    XCTAssertTrue(noteRow.windowRect.contains(noteTitle))
                    XCTAssertTrue(noteRow.windowRect.contains(label.windowRect))
                    XCTAssertTrue(sidebar.contains(label.windowRect))
                    XCTAssertLessThanOrEqual(noteTitle.maxX, label.windowRect.minX)
                }
            }
        }
    }

    func testActivityPanelStartsCollapsedBelowTheEditor() async throws {
        for layout in [Layout.narrow, .wide] {
            try await withScreen(layout, agentLog: String(repeating: "- 済：確認\n", count: 20)) { host, editor in
                let document = try XCTUnwrap(editor.enclosingScrollView).windowRect
                let height = document.minY - host.windowRect.minY
                XCTAssertGreaterThan(height, 32)
                XCTAssertLessThan(height, 80)
            }
        }
    }

    func testHandleReceivesClicksAcrossItsWidth() async throws {
        for layout in [Layout.narrow, .standard, .wide] {
            try await withScreen(layout) { host, _ in
                let handle = try XCTUnwrap(host.descendants(ResizeDragNSView.HandleNSView.self).first)
                let root = try XCTUnwrap(host.superview)
                for dx in [-3.0, 0, 3.0] {
                    let point = NSPoint(x: handle.windowRect.midX + dx, y: handle.windowRect.midY)
                    let hit = root.hitTest(root.superview?.convert(point, from: nil) ?? point)
                    XCTAssertTrue(hit === handle, "\(layout.name) dx=\(dx) hit \(String(describing: hit))")
                }
            }
        }
    }

    private var snapshotFolder: URL {
        URL(fileURLWithPath: #filePath).deletingLastPathComponent().appending(path: "Snapshots")
    }

    private func snapshotURL(_ layout: Layout, dark: Bool) -> URL {
        snapshotFolder.appending(path: "\(layout.name)-\(dark ? "dark" : "light").png")
    }

    // ImageIO can return a complete image even when IDAT data or the end of the file is missing.
    private func hasIntactPNGChunks(_ data: Data) -> Bool {
        data.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) in
            func word(at offset: Int) -> UInt32 {
                UInt32(bigEndian: bytes.loadUnaligned(fromByteOffset: offset, as: UInt32.self))
            }
            var offset = 8 // PNG signature; ImageIO verifies the file type separately.
            while offset <= bytes.count - 12 {
                let length = Int(word(at: offset))
                guard length <= bytes.count - offset - 12 else { return false }
                let type = offset + 4
                let checksum = type + 4 + length
                let payload = bytes.bindMemory(to: UInt8.self).baseAddress!.advanced(by: type)
                guard crc32_z(0, payload, 4 + length) == word(at: checksum) else { return false }
                offset = checksum + 4
                if bytes[type..<type + 4].elementsEqual("IEND".utf8) {
                    return length == 0 && offset == bytes.count
                }
            }
            return false
        }
    }

    func testBaselinePNGsDecodeAtExpectedSize() throws {
        for layout in [Layout.narrow, .standard] {
            for dark in [false, true] {
                let url = snapshotURL(layout, dark: dark)
                let data = try Data(contentsOf: url)
                XCTAssertTrue(hasIntactPNGChunks(data), "Invalid PNG chunk or checksum: \(url.lastPathComponent)")
                let source = try XCTUnwrap(CGImageSourceCreateWithData(data as CFData, nil), url.lastPathComponent)
                XCTAssertEqual(CGImageSourceGetType(source) as String?, UTType.png.identifier, url.lastPathComponent)
                let options = [kCGImageSourceShouldCacheImmediately: true] as CFDictionary
                let image = try XCTUnwrap(CGImageSourceCreateImageAtIndex(source, 0, options), url.lastPathComponent)
                XCTAssertEqual(CGImageSourceGetStatusAtIndex(source, 0), .statusComplete, url.lastPathComponent)
                XCTAssertEqual(image.width, Int(layout.size.width), url.lastPathComponent)
                XCTAssertEqual(image.height, Int(layout.size.height), url.lastPathComponent)
            }
        }
    }

    func testWindowSnapshots() async throws {
        for layout in [Layout.narrow, .standard] {
            for dark in [false, true] {
                try await withScreen(layout, dark: dark) { host, editor in
                    let url = snapshotURL(layout, dark: dark)
                    for scroll in host.descendants(NSScrollView.self) {
                        scroll.scrollerStyle = .overlay
                    }
                    host.layoutSubtreeIfNeeded()
                    // why: 初回レイアウトで挿入位置に追従したスクロール量は一定しない。比較する範囲を本文の先頭に揃える
                    editor.scroll(.zero)
                    host.window?.displayIfNeeded()
                    let chevron = try host.marker(.chevron).windowRect
                    // PNG rows run from the top. AppKit window coordinates run from the bottom.
                    let region = CGRect(x: chevron.minX - host.windowRect.minX, y: host.windowRect.maxY - chevron.maxY,
                                        width: chevron.width, height: chevron.height).integral
                    let image = try XCTUnwrap(NSBitmapImageRep(bitmapDataPlanes: nil,
                        pixelsWide: Int(layout.size.width), pixelsHigh: Int(layout.size.height),
                        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0))
                    host.cacheDisplay(in: host.bounds, to: image)
                    let png = try XCTUnwrap(image.representation(using: .png, properties: [:]))
                    if ProcessInfo.processInfo.environment["RECORD_SNAPSHOTS"] == "1" {
                        try FileManager.default.createDirectory(at: snapshotFolder, withIntermediateDirectories: true)
                        try png.write(to: url, options: .atomic)
                    } else {
                        try compare(png, to: Data(contentsOf: url), name: url.lastPathComponent, chevron: region)
                    }
                }
            }
        }
    }

    // Decode both PNGs into the same 8-bit premultiplied sRGB byte layout.
    private func pixels(_ png: Data) throws -> (CGSize, [UInt8]) {
        let image = try XCTUnwrap(NSBitmapImageRep(data: png)?.cgImage)
        var bytes = [UInt8](repeating: 0, count: image.width * image.height * 4)
        try bytes.withUnsafeMutableBytes { data in
            let context = try XCTUnwrap(CGContext(data: data.baseAddress, width: image.width, height: image.height,
                bitsPerComponent: 8, bytesPerRow: image.width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue))
            context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        }
        return (CGSize(width: image.width, height: image.height), bytes)
    }

    private func compare(_ actual: Data, to expected: Data, name: String, chevron: CGRect) throws {
        let (size, observed) = try pixels(actual)
        let (referenceSize, reference) = try pixels(expected)
        guard size == referenceSize else {
            XCTFail("\(name) expected \(referenceSize), got \(size)")
            return
        }
        guard !chevron.isEmpty, CGRect(origin: .zero, size: size).contains(chevron) else {
            return XCTFail("\(name): invalid chevron frame \(chevron)")
        }
        var chevronChanges = 0
        let count = observed.count / 4
        var changed = 0
        let diff = try XCTUnwrap(NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width),
            pixelsHigh: Int(size.height), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true,
            isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: Int(size.width) * 4, bitsPerPixel: 32))
        let output = try XCTUnwrap(diff.bitmapData)
        for i in stride(from: 0, to: observed.count, by: 4) {
            let differs = (0..<4).contains { abs(Int(observed[i + $0]) - Int(reference[i + $0])) > 8 }
            if differs { changed += 1 }
            output[i] = differs ? 255 : observed[i] / 3
            output[i + 1] = differs ? 0 : observed[i + 1] / 3
            output[i + 2] = differs ? 255 : observed[i + 2] / 3
            output[i + 3] = 255
        }
        for y in Int(chevron.minY)..<Int(chevron.maxY) {
            let start = (y * Int(size.width) + Int(chevron.minX)) * 4
            for i in stride(from: start, to: start + Int(chevron.width) * 4, by: 4) {
                if observed[i..<i + 4] != reference[i..<i + 4] {
                    chevronChanges += 1
                    output[i] = 255
                    output[i + 1] = 0
                    output[i + 2] = 255
                }
            }
        }
        let fraction = Double(changed) / Double(count)
        if fraction > 0.0005 || chevronChanges > 0 {
            let attachment = XCTAttachment(data: try XCTUnwrap(diff.representation(using: .png, properties: [:])), uniformTypeIdentifier: "public.png")
            attachment.name = "\(name)-diff.png"
            attachment.lifetime = .keepAlways
            add(attachment)
            XCTFail("\(name): \(changed)/\(count) pixels changed (limit 0.05%); chevron: \(chevronChanges) pixels changed (limit 0)")
        }
    }

    func testNoteRowDragExportsReferenceText() async throws {
        try await withScreen(.standard) { root, _ in
            let tableView = try XCTUnwrap(root.descendants(NSTableView.self).first, "Missing sidebar NSTableView")
            let pasteboard = NSPasteboard(name: .init("nota-drag-test-\(UUID().uuidString)"))
            defer { pasteboard.releaseGlobally() }

            var exportedStrings: [String] = []
            var debugInfo: [String] = ["class=\(type(of: tableView)) rows=\(tableView.numberOfRows)"]
            if let outlineView = tableView as? NSOutlineView, let outlineDS = outlineView.dataSource {
                for row in 0..<outlineView.numberOfRows {
                    guard let item = outlineView.item(atRow: row),
                          let writer = outlineDS.outlineView?(outlineView, pasteboardWriterForItem: item) else { continue }
                    pasteboard.clearContents()
                    let ok = pasteboard.writeObjects([writer])
                    let types = pasteboard.types?.map(\.rawValue) ?? []
                    let text = pasteboard.string(forType: .string)
                    debugInfo.append("row \(row): ok=\(ok) types=\(types) text=\(String(describing: text))")
                    if let text { exportedStrings.append(text) }
                }
            } else if let dataSource = tableView.dataSource {
                for row in 0..<tableView.numberOfRows {
                    guard let writer = dataSource.tableView?(tableView, pasteboardWriterForRow: row) else { continue }
                    pasteboard.clearContents()
                    let ok = pasteboard.writeObjects([writer])
                    let types = pasteboard.types?.map(\.rawValue) ?? []
                    let text = pasteboard.string(forType: .string)
                    debugInfo.append("row \(row): ok=\(ok) types=\(types) text=\(String(describing: text))")
                    if let text { exportedStrings.append(text) }
                }
            }
            XCTAssertFalse(exportedStrings.isEmpty, "No draggable note row exported plain text: \(debugInfo.joined(separator: " | "))")
            XCTAssertTrue(
                exportedStrings.contains { $0.hasPrefix("Nota のメモ「") && $0.contains("uri: nota://notes/") },
                "Unexpected exported drag texts: \(exportedStrings)"
            )
        }
    }
}
