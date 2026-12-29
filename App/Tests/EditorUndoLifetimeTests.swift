import AppKit
import NotaModel
import NotaStore
import Observation
import SwiftUI
import Testing

/// メモを切り替えて編集画面を作り直した後の、ウィンドウの取り消しの記録
@MainActor
struct EditorUndoLifetimeTests {
    @Observable final class Shown {
        var id: NoteID
        init(_ id: NoteID) { self.id = id }
    }

    private struct Host: View {
        let library: Library
        let shown: Shown
        // LibraryView と同じく、メモごとに編集画面を作り直す
        var body: some View { NoteEditor(library: library, id: shown.id).id(shown.id) }
    }

    private static func textView(in view: NSView) -> BodyTextView? {
        view as? BodyTextView ?? view.subviews.lazy.compactMap { textView(in: $0) }.first
    }

    private func wait(_ host: NSView, _ condition: () -> Bool) async throws {
        let deadline = ContinuousClock.now.advanced(by: .seconds(5))
        while !condition() {
            try #require(ContinuousClock.now < deadline, "条件を満たさない")
            host.layoutSubtreeIfNeeded()
            try await Task.sleep(for: .milliseconds(10))
        }
    }

    private func switchNote(after edit: (NoteStore, NoteID, Library, NSWindow, NSView) async throws -> Void,
                            parentBody: (NoteStore) async throws -> (Body, NoteID)) async throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "EditorUndoLifetimeTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory)
        let (body, child) = try await parentBody(store)
        let first = NoteID(), second = NoteID()
        _ = try await store.save(body, for: first, basedOn: nil)
        _ = try await store.save(Body([.text("別のメモ")]), for: second, basedOn: nil)
        let library = Library(store: store)
        await library.syncDidApply()
        let defaults = try #require(UserDefaults(suiteName: directory.lastPathComponent))
        defer { defaults.removePersistentDomain(forName: directory.lastPathComponent) }
        let shown = Shown(first)
        let host = NSHostingView(rootView: Host(library: library, shown: shown).environment(AppSettings(defaults: defaults)))
        host.sizingOptions = []
        let window = NSWindow(contentRect: NSRect(x: -10000, y: -10000, width: 700, height: 500),
                              styleMask: [.borderless], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = host
        defer { window.contentView = nil }
        try await wait(host) { Self.textView(in: host)?.isEditable == true }
        try await edit(store, child, library, window, host)

        // why: 記録の対象は保持されないので、旧画面を保持して、記録が実行されないことを解放の有無に依存せず確かめる
        let old = try #require(Self.textView(in: host))
        let controller = old.delegate
        let undo = try #require(window.undoManager)
        shown.id = second
        try await wait(host) { Self.textView(in: host).map { $0 !== old && $0.string == "別のメモ" } == true }
        let before = old.string
        undo.undo()
        #expect(old.string == before, "閉じた編集画面の記録を実行しない: \(before) → \(old.string)")
        #expect(Self.textView(in: host)?.string == "別のメモ")
        withExtendedLifetime(controller) {}

        // 開いている画面の入力は、メニューの「取り消す」と同じ undo: の経路で取り消せる
        let current = try #require(Self.textView(in: host))
        window.makeFirstResponder(current)
        current.insertText("追記", replacementRange: current.selectedRange())
        #expect(current.string != "別のメモ")
        #expect(current.tryToPerform(Selector(("undo:")), with: nil))
        #expect(current.string == "別のメモ")
    }

    @Test func switchingNotesDropsTheTypingUndoOfTheOldEditor() async throws {
        try await switchNote(after: { _, _, _, window, host in
            autoreleasepool {
                let textView = Self.textView(in: host)!
                window.makeFirstResponder(textView)
                textView.insertText("追記", replacementRange: textView.selectedRange())
                textView.breakUndoCoalescing()
            }
        }, parentBody: { _ in (Body([.text("本文")]), NoteID()) })
    }

    /// 打鍵がなくても、リンク先の題の追従が controller を対象にした記録を積む
    @Test func switchingNotesDropsTheLinkTitleUndoOfTheOldEditor() async throws {
        try await switchNote(after: { store, child, library, _, host in
            let revision = try #require(try await store.note(child)).revision
            _ = try await store.save(Body([.text("新しい題")]), for: child, basedOn: revision)
            await library.syncDidApply()
            try await wait(host) { Self.textView(in: host)?.string.contains("新しい題") == true }
        }, parentBody: { store in
            let child = NoteID()
            _ = try await store.save(Body([.text("古い題")]), for: child, basedOn: nil)
            return (Body([.text("参照 "), .link(text: "古い題", url: NoteLink.url(for: child)), .text(" 後")]), child)
        })
    }
}
