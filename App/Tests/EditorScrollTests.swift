import AppKit
import NotaFixtures
import NotaModel
import NotaStore
import SwiftUI
import Testing

/// 編集画面のスクロール位置と本文の横位置
@MainActor
struct EditorScrollTests {
    private func withEditor(showing body: (NoteStore) async throws -> Body, width: CGFloat = 700,
                            verify: @MainActor (NSWindow, NSScrollView, BodyTextView) async throws -> Void) async throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "EditorScrollTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory)
        let id = NoteID()
        _ = try await store.save(try await body(store), for: id, basedOn: nil)
        let library = Library(store: store)
        let defaults = try #require(UserDefaults(suiteName: directory.lastPathComponent))
        defer { defaults.removePersistentDomain(forName: directory.lastPathComponent) }
        let host = NSHostingView(rootView: NoteEditor(library: library, id: id)
            .environment(AppSettings(defaults: defaults)))
        host.sizingOptions = []
        let window = NSWindow(contentRect: NSRect(x: -10000, y: -10000, width: width, height: 500),
                              styleMask: [.borderless], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = host
        defer { window.contentView = nil }
        let deadline = ContinuousClock.now.advanced(by: .seconds(5))
        while ContinuousClock.now < deadline {
            host.layoutSubtreeIfNeeded()
            if let textView = Self.textView(in: host), textView.isEditable, let scroll = textView.enclosingScrollView {
                try await verify(window, scroll, textView)
                return
            }
            try await Task.sleep(for: .milliseconds(10))
        }
        Issue.record("本文が表示されない")
    }

    private static func textView(in view: NSView) -> BodyTextView? {
        view as? BodyTextView ?? view.subviews.lazy.compactMap { textView(in: $0) }.first
    }

    @Test func movingTheCaretByLineAndTypingDoNotJump() async throws {
        try await withEditor(showing: { store in
            let image = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
            let paragraphs = (0..<150).map { "## 見出し \($0)\n本文の行 \($0) は折り返しが起きる長さの文章にして、行の高さを変えて並べる。\n- 項目 `code`\n\n" }
            return Body([.text(paragraphs[..<75].joined()), .image(image.id), .text("\n" + paragraphs[75...].joined())])
        }) { window, scroll, textView in
            window.makeFirstResponder(textView)
            let length = textView.string.utf16.count
            // why: カーソルが画面の外に出ると、NSTextView は画面の半分ほどを送る
            let limit = scroll.contentView.bounds.height * 0.6
            @MainActor func perform(_ label: String, _ action: () -> Void) async throws {
                let before = scroll.contentView.bounds.minY
                action()
                window.displayIfNeeded()
                try await Task.sleep(for: .milliseconds(5))
                let after = scroll.contentView.bounds.minY
                #expect(abs(after - before) < limit, "\(label): \(before) → \(after)")
            }
            for (start, selector) in [(length / 2, #selector(NSResponder.moveDown(_:))), (length / 2, #selector(NSResponder.moveUp(_:))),
                                      (length, #selector(NSResponder.moveUp(_:)))] {
                textView.setSelectedRange(NSRange(location: start, length: 0))
                textView.scrollRangeToVisible(textView.selectedRange())
                window.displayIfNeeded()
                for step in 0..<60 {
                    let caret = textView.selectedRange().location
                    try await perform("\(selector) \(step)") { textView.doCommand(by: selector) }
                    let moved = textView.selectedRange().location - caret
                    #expect(selector == #selector(NSResponder.moveDown(_:)) ? moved > 0 : moved < 0, "\(selector) \(step): \(moved)")
                }
                try await perform("入力") { textView.insertText("あ", replacementRange: textView.selectedRange()) }
            }
        }
    }

    @Test(arguments: [500, 700, 1200] as [CGFloat], [false, true])
    func textColumnIsCenteredAndLimitedInWidth(width: CGFloat, legacyScroller: Bool) async throws {
        try await withEditor(showing: { _ in Body([.text("題名\n本文")]) }, width: width) { window, scroll, textView in
            // why: 常に表示するスクロールバーは本文の領域を狭める。どちらの設定の Mac でも確かめる
            scroll.scrollerStyle = legacyScroller ? .legacy : .overlay
            window.contentView?.layoutSubtreeIfNeeded()
            let left = textView.textContainerOrigin.x
            let column = try #require(textView.textContainer).size.width
            #expect(abs(left - (textView.bounds.width - left - column)) <= 1)
            #expect(abs(column - min(textView.bounds.width - 32, BodyTextView.maxTextWidth)) <= 1)
        }
    }
}
