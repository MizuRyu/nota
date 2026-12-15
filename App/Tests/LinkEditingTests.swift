import AppKit
import NotaModel
import NotaStore
import Testing

/// X URL の貼り付け、Markdown リンクの変換、別名の編集が、本文の `.link(text:url:)` になること
@MainActor
struct LinkEditingTests {
    private let directory = FileManager.default.temporaryDirectory.appending(path: "LinkEditingTests-\(UUID().uuidString)")
    private let url = URL(string: "https://x.com/alice/status/123")!

    private func open(textView: NSTextView = NSTextView(frame: NSRect(x: 0, y: 0, width: 320, height: 200)),
                      title: @escaping (XPost, URL) async -> String?) async throws -> (EditorController, NSTextView) {
        let library = Library(store: try NoteStore(directory: directory))
        try await library.newNote()
        let session = library.openSession(for: try #require(library.selection))
        let controller = EditorController(library: library, session: session)
        controller.linkTitle = title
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
        withExtendedLifetime(controller) {}
    }

    @Test func failedFetchKeepsTheDefaultTitle() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await open { _, _ in nil }
        #expect(controller.pasteLink(url.absoluteString, in: textView))
        for _ in 0..<20 { await Task.yield() }
        #expect(runs(textView) == [.link(text: "@alice のポスト", url: url)])
        withExtendedLifetime(controller) {}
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
        withExtendedLifetime(controller) {}
    }

    @Test func nonPostTextIsNotHandled() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await open { _, _ in nil }
        #expect(!controller.pasteLink("https://example.com/", in: textView))
        #expect(!controller.pasteLink("メモ https://x.com/alice/status/123", in: textView))
    }

    @Test func markdownLinkIsConvertedWhenTheClosingParenthesisIsInserted() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await open { _, _ in nil }
        textView.insertText("[別名](https://example.com/a)", replacementRange: NSRange(location: NSNotFound, length: 0))
        #expect(runs(textView) == [.link(text: "別名", url: URL(string: "https://example.com/a")!)])
        textView.insertText("続き", replacementRange: NSRange(location: NSNotFound, length: 0))
        #expect(runs(textView) == [.link(text: "別名", url: URL(string: "https://example.com/a")!), .text("続き")])
        withExtendedLifetime(controller) {}
    }

    @Test func undoAndRedoStepThroughTheMarkdownLinkConversion() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        // 取り消しの記録はウィンドウの UndoManager に入る。画面に出さず、前面にもしない
        let window = NSWindow(contentRect: CGRect(x: -10000, y: -10000, width: 320, height: 200),
                              styleMask: [.borderless], backing: .buffered, defer: false)
        // why: 素の NSTextView は取り消しとやり直しで textDidChange を通知しないので、アプリと同じ BodyTextView で確かめる
        let scrollView = BodyTextView.scrollableTextView()
        window.contentView = scrollView
        let (controller, textView) = try await open(textView: try #require(scrollView.documentView as? BodyTextView)) { _, _ in nil }
        textView.allowsUndo = true
        let undo = try #require(textView.undoManager)
        undo.groupsByEvent = false
        let link = Run.link(text: "別名", url: URL(string: "https://example.com/a")!)
        // 閉じ括弧の打鍵は別のイベントなので、別の取り消しの単位にする
        for typed in ["[別名](https://example.com/a", ")"] {
            undo.beginUndoGrouping()
            textView.insertText(typed, replacementRange: NSRange(location: NSNotFound, length: 0))
            undo.endUndoGrouping()
        }
        #expect(runs(textView) == [link])

        var undone: [String] = []
        while undo.canUndo {
            undo.undo()
            undone.append(textView.string)
        }
        #expect(undone.first?.hasPrefix("[別名](https://example.com/a") == true, "取り消した変換を変換し直さない")
        #expect(textView.string.isEmpty)
        #expect(controller.session.shown?.runs.isEmpty == true, "取り消した後の本文を下書きにする")
        var redone: [String] = []
        while undo.canRedo {
            undo.redo()
            redone.append(textView.string)
        }
        #expect(redone.dropLast() == undone.dropLast().reversed())
        #expect(runs(textView) == [link])
        #expect(controller.session.shown?.runs == [link], "やり直した後の本文を下書きにする")
        withExtendedLifetime((controller, window)) {}
    }

    @Test func shortMarkdownLinkPastedAfterALongOneIsConverted() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await open { _, _ in nil }
        let long = URL(string: "https://example.com/a/very/long/path/that/shrinks/when/converted")!
        let short = URL(string: "https://e.com/b")!
        textView.insertText("[長い](\(long.absoluteString))", replacementRange: NSRange(location: NSNotFound, length: 0))
        textView.insertText("[b](\(short.absoluteString))", replacementRange: NSRange(location: NSNotFound, length: 0))
        #expect(runs(textView) == [.link(text: "長い", url: long), .link(text: "b", url: short)])
        withExtendedLifetime(controller) {}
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
