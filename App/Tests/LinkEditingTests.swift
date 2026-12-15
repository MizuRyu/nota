import AppKit
import NotaModel
import NotaStore
import Testing

/// X URL の貼り付け、Markdown リンクの変換、別名の編集が、本文の `.link(text:url:)` になること
@MainActor
struct LinkEditingTests {
    private let directory = FileManager.default.temporaryDirectory.appending(path: "LinkEditingTests-\(UUID().uuidString)")
    private let url = URL(string: "https://x.com/alice/status/123")!

    private func open(title: @escaping (XPost, URL) async -> String?) async throws -> (EditorController, NSTextView) {
        let library = Library(store: try NoteStore(directory: directory))
        try await library.newNote()
        let session = library.openSession(for: try #require(library.selection))
        let controller = EditorController(library: library, session: session)
        controller.linkTitle = title
        let textView = NSTextView(frame: NSRect(x: 0, y: 0, width: 320, height: 200))
        textView.isRichText = true
        textView.delegate = controller
        await controller.load(into: textView)
        return (controller, textView)
    }

    private func runs(_ textView: NSTextView) -> [Run] {
        BodyText.body(from: textView.textStorage!).runs
    }

    @Test func pastedPostURLBecomesANamedLinkImmediately() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await open { _, _ in nil }
        #expect(controller.pasteLink(url.absoluteString, in: textView))
        #expect(runs(textView) == [.link(text: "@alice のポスト", url: url)])
    }

    @Test func fetchedTitleReplacesTheLink() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await open { _, _ in "@alice: こんにちは" }
        #expect(controller.pasteLink(url.absoluteString, in: textView))
        await Task.yield()
        for _ in 0..<50 where runs(textView) != [.link(text: "@alice: こんにちは", url: url)] { await Task.yield() }
        #expect(runs(textView) == [.link(text: "@alice: こんにちは", url: url)])
    }

    @Test func failedFetchKeepsTheDefaultTitle() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await open { _, _ in nil }
        #expect(controller.pasteLink(url.absoluteString, in: textView))
        for _ in 0..<20 { await Task.yield() }
        #expect(runs(textView) == [.link(text: "@alice のポスト", url: url)])
    }

    @Test func editedLinkIsNotReplaced() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        var release: CheckedContinuation<Void, Never>?
        let (controller, textView) = try await open { _, _ in
            await withCheckedContinuation { release = $0 }
            return "@alice: 本文"
        }
        #expect(controller.pasteLink(url.absoluteString, in: textView))
        for _ in 0..<20 where release == nil { await Task.yield() }
        let target = try #require(controller.linkTarget(at: 0, in: textView))
        controller.setLinkTitle("私の別名", at: target.range, in: textView)
        release?.resume()
        for _ in 0..<20 { await Task.yield() }
        #expect(runs(textView) == [.link(text: "私の別名", url: url)])
    }

    @Test func nonPostTextIsNotHandled() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await open { _, _ in nil }
        #expect(!controller.pasteLink("https://example.com/", in: textView))
        #expect(!controller.pasteLink("メモ https://x.com/alice/status/123", in: textView))
    }

    @Test func markdownLinkIsConvertedWhenTheClosingParenthesisIsInserted() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (_, textView) = try await open { _, _ in nil }
        textView.insertText("[別名](https://example.com/a)", replacementRange: NSRange(location: NSNotFound, length: 0))
        #expect(runs(textView) == [.link(text: "別名", url: URL(string: "https://example.com/a")!)])
        textView.insertText("続き", replacementRange: NSRange(location: NSNotFound, length: 0))
        #expect(runs(textView) == [.link(text: "別名", url: URL(string: "https://example.com/a")!), .text("続き")])
    }

    @Test func editedAliasBecomesTheLinkText() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await open { _, _ in nil }
        textView.insertText("[a](https://example.com/a)", replacementRange: NSRange(location: NSNotFound, length: 0))
        let target = try #require(controller.linkTarget(at: 0, in: textView))
        controller.setLinkTitle("新しい別名", at: target.range, in: textView)
        #expect(runs(textView) == [.link(text: "新しい別名", url: target.url)])
    }

    @Test func emptyAliasShowsTheURL() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await open { _, _ in nil }
        textView.insertText("[a](https://example.com/a)", replacementRange: NSRange(location: NSNotFound, length: 0))
        let target = try #require(controller.linkTarget(at: 0, in: textView))
        controller.setLinkTitle("  ", at: target.range, in: textView)
        #expect(runs(textView) == [.link(text: "https://example.com/a", url: target.url)])
    }
}
