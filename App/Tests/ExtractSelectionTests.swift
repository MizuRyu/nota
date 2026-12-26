import AppKit
import NotaFixtures
import NotaModel
import NotaStore
import Testing

/// 選択範囲の切り出し（子メモの作成と、親へのリンクの置換）と、`;` の握りつぶし
@MainActor
struct ExtractSelectionTests {
    let directory = FileManager.default.temporaryDirectory.appending(path: "ExtractSelectionTests-\(UUID().uuidString)")

    /// `body` を保存した親メモを表示した編集画面
    private func openEditor(showing body: Body, in store: NoteStore? = nil) async throws -> (NoteStore, NoteID, EditorController, NSTextView) {
        let store = try store ?? NoteStore(directory: directory)
        let library = Library(store: store)
        let id = NoteID()
        _ = try await store.save(body, for: id, basedOn: nil)
        let controller = EditorController(library: library, session: library.openSession(for: id))
        let textView = NSTextView(frame: NSRect(x: 0, y: 0, width: 320, height: 200))
        textView.isRichText = true
        textView.delegate = controller
        await controller.load(into: textView)
        return (store, id, controller, textView)
    }

    @Test func extractingMovesTheSelectionAndImageToAChildAndLeavesALink() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory)
        let image = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
        let (_, parent, controller, textView) = try await openEditor(
            showing: Body([.text("前 "), .image(image.id), .text("選ぶ 文\n後")]), in: store)
        // 画像（1 文字）から「選ぶ 文」の末尾まで
        textView.setSelectedRange(NSRange(location: 2, length: 5))

        await controller.extractSelection()

        let storage = try #require(textView.textStorage)
        let rest = BodyText.body(from: storage)
        guard rest.runs.count == 3, case .link(let text, let url) = rest.runs[1] else {
            Issue.record("リンクが 1 つ残らない: \(rest.runs)")
            return
        }
        #expect(rest.runs[0] == .text("前 ") && rest.runs[2] == .text("\n後"))
        #expect(text == "選ぶ 文")
        let childID = try #require(NoteLink.noteID(from: url))
        let child = try #require(try await store.note(childID))
        #expect(child.body == Body([.image(image.id), .text("選ぶ 文")]))
        #expect(child.parentID == parent)
        #expect(textView.selectedRange() == NSRange(location: 2 + text.utf16.count, length: 0))
    }

    @Test func theLinkTitleIsTheFirstTwentyCharactersOfTheTitle() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let long = String(repeating: "あ", count: 30)
        let (_, _, controller, textView) = try await openEditor(showing: Body([.text(long)]))
        textView.setSelectedRange(NSRange(location: 0, length: 30))

        await controller.extractSelection()

        guard case .link(let text, _)? = BodyText.body(from: try #require(textView.textStorage)).runs.first else {
            Issue.record("リンクが無い")
            return
        }
        #expect(text == String(repeating: "あ", count: 20))
    }

    @Test func blankOrEmptySelectionsCannotBeExtracted() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (_, _, controller, textView) = try await openEditor(showing: Body([.text("a  \n b")]))
        textView.setSelectedRange(NSRange(location: 1, length: 0))
        #expect(!controller.canExtractSelection(in: textView))
        textView.setSelectedRange(NSRange(location: 1, length: 3))
        #expect(!controller.canExtractSelection(in: textView))
        let before = BodyText.body(from: try #require(textView.textStorage))

        await controller.extractSelection()

        #expect(BodyText.body(from: try #require(textView.textStorage)) == before)
    }

    @Test func triggerOnANonEmptySelectionOpensThePaletteAndKeepsTheSelection() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (_, _, controller, textView) = try await openEditor(showing: Body([.text("選ぶ 他")]))
        textView.setSelectedRange(NSRange(location: 0, length: 2))

        #expect(controller.interceptsTrigger(replacing: NSRange(location: 0, length: 2), with: ";", in: textView))

        #expect(controller.quickCommandState?.commands.contains { $0.action == .extractSelection } == true)
        #expect(textView.selectedRange() == NSRange(location: 0, length: 2))
    }

    @Test func triggerIsTypedNormallyWithoutAnExtractableSelection() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (_, _, controller, textView) = try await openEditor(showing: Body([.text("選ぶ  他")]))
        let blank = NSRange(location: 2, length: 2)
        textView.setSelectedRange(NSRange(location: 0, length: 2))
        // 選択以外の範囲、別の文字、空の選択
        #expect(!controller.interceptsTrigger(replacing: NSRange(location: 1, length: 1), with: ";", in: textView))
        #expect(!controller.interceptsTrigger(replacing: NSRange(location: 0, length: 2), with: "a", in: textView))
        textView.setSelectedRange(NSRange(location: 1, length: 0))
        #expect(!controller.interceptsTrigger(replacing: NSRange(location: 1, length: 0), with: ";", in: textView))
        // 空白だけの選択
        textView.setSelectedRange(blank)
        #expect(!controller.interceptsTrigger(replacing: blank, with: ";", in: textView))
        #expect(controller.quickCommandState == nil)
    }

    @Test func extractCommandIsOfferedOnlyWithAnExtractableSelection() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (_, _, controller, textView) = try await openEditor(showing: Body([.text("選ぶ 他")]))
        textView.setSelectedRange(NSRange(location: 1, length: 0))
        controller.openQuickCommandPalette()
        #expect(controller.quickCommandState?.commands.contains { $0.action == .extractSelection } == false)
        _ = controller.dismissQuickCommand()

        textView.setSelectedRange(NSRange(location: 0, length: 2))
        controller.openQuickCommandPalette()
        #expect(controller.quickCommandState?.commands.contains { $0.action == .extractSelection } == true)
    }

    /// BodyTextView に本文を読み込んだ編集画面
    private func openBodyTextView(showing text: String) async throws -> (EditorController, BodyTextView) {
        let store = try NoteStore(directory: directory)
        let library = Library(store: store)
        let id = NoteID()
        _ = try await store.save(Body([.text(text)]), for: id, basedOn: nil)
        let controller = EditorController(library: library, session: library.openSession(for: id))
        let scrollView = BodyTextView.scrollableTextView()
        let textView = try #require(scrollView.documentView as? BodyTextView)
        textView.frame = NSRect(x: 0, y: 0, width: 320, height: 200)
        // ウィンドウが無いので、文字の位置を測れるよう、コンテナの幅と余白を決めて、レイアウトを済ませる
        textView.textContainer?.containerSize = NSSize(width: 288, height: CGFloat.greatestFiniteMagnitude)
        textView.textContainerInset = NSSize(width: 16, height: 16)
        textView.isRichText = true
        textView.delegate = controller
        await controller.load(into: textView)
        if let layoutManager = textView.layoutManager, let textContainer = textView.textContainer {
            layoutManager.ensureLayout(for: textContainer)
        }
        return (controller, textView)
    }

    @Test func selectionToolbarAppearsForAMouseSelectionAndGoesAwayOnEveryChange() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await openBodyTextView(showing: "選ぶ 文\n次の行")
        withExtendedLifetime(controller) {}
        textView.setSelectedRange(NSRange(location: 0, length: 3))
        #expect(textView.selectionToolbar == nil, "キーボード等の選択では出さない")

        textView.showSelectionToolbar()
        #expect(textView.selectionToolbar != nil)

        textView.setSelectedRange(NSRange(location: 1, length: 0))
        #expect(textView.selectionToolbar == nil)

        textView.setSelectedRange(NSRange(location: 0, length: 3))
        textView.showSelectionToolbar()
        #expect(textView.hideSelectionToolbar())
        #expect(textView.selectionToolbar == nil)
    }

    @Test func selectionToolbarIsNotShownForASelectionThatCannotBeExtracted() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await openBodyTextView(showing: "a   b")
        withExtendedLifetime(controller) {}
        textView.setSelectedRange(NSRange(location: 1, length: 3))
        textView.showSelectionToolbar()
        #expect(textView.selectionToolbar == nil)
    }

    /// アプリと同じ BodyTextView で `body` を表示した編集画面。取り消しの記録はウィンドウの UndoManager に入る。
    /// 画面に出さず、前面にもしない
    private func openUndoableEditor(showing body: Body, in store: NoteStore) async throws
        -> (EditorController, BodyTextView, NSWindow, UndoManager) {
        let library = Library(store: store)
        let id = NoteID()
        _ = try await store.save(body, for: id, basedOn: nil)
        let controller = EditorController(library: library, session: library.openSession(for: id))
        // why: 素の NSTextView は取り消しとやり直しで textDidChange を通知しないので、アプリの保存の経路を再現できない
        let scrollView = BodyTextView.scrollableTextView()
        let textView = try #require(scrollView.documentView as? BodyTextView)
        textView.isRichText = true
        textView.allowsUndo = true
        textView.delegate = controller
        let window = NSWindow(contentRect: CGRect(x: -10000, y: -10000, width: 320, height: 200),
                              styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = scrollView
        await controller.load(into: textView)
        let undo = try #require(textView.undoManager)
        undo.groupsByEvent = false
        return (controller, textView, window, undo)
    }

    /// エージェントや同期が、開いている親の画面の外で子メモのタイトルを変える。アプリでは差し替えをイベントの単位で記録する
    private func retitle(_ child: NoteID, to title: String, in store: NoteStore, controller: EditorController,
                         textView: NSTextView, undo: UndoManager) async throws {
        let revision = try #require(try await store.note(child)).revision
        _ = try await store.save(Body([.text(title)]), for: child, basedOn: revision)
        undo.beginUndoGrouping()
        await controller.library.syncDidApply()
        for _ in 0..<50 where !textView.string.contains(title) { await Task.yield() }
        undo.endUndoGrouping()
    }

    @Test func undoAfterTheLinkTitleFollowsTheChildRemovesOnlyTheTypedText() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory)
        let child = NoteID()
        _ = try await store.save(Body([.text("子")]), for: child, basedOn: nil)
        let link = NoteLink.url(for: child)
        let before = Body([.text("前 "), .link(text: "子", url: link), .text(" 後")])
        let (controller, textView, window, undo) = try await openUndoableEditor(showing: before, in: store)
        undo.beginUndoGrouping()
        textView.setSelectedRange(NSRange(location: textView.string.utf16.count, length: 0))
        textView.insertText("追記", replacementRange: NSRange(location: NSNotFound, length: 0))
        undo.endUndoGrouping()

        try await retitle(child, to: "長くなった子のタイトル", in: store, controller: controller, textView: textView, undo: undo)
        #expect(textView.string == "前 長くなった子のタイトル 後追記")

        while undo.canUndo && textView.string.hasSuffix("追記") { undo.undo() }
        let expected = [before, Body([.text("前 "), .link(text: "長くなった子のタイトル", url: link), .text(" 後")])]
        let shown = BodyText.body(from: try #require(textView.textStorage))
        #expect(expected.contains(shown), "入力した文字だけを取り消し、リンク先と表示名を壊さない")
        #expect(controller.session.shown == shown, "取り消した後の本文を下書きにする")
        withExtendedLifetime(window) {}
    }

    @Test func markdownLinkPastedAfterTheLinkTitleShrinksIsConverted() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory)
        let child = NoteID()
        _ = try await store.save(Body([.text("とても長い子のタイトル")]), for: child, basedOn: nil)
        let link = NoteLink.url(for: child)
        let long = Run.link(text: "とても長い子のタイトル", url: link)
        // 表示名は 20 文字までなので、縮む文字数が貼り付けるリンクより多くなるようリンクを 3 つ並べる
        let body = Body([long, .text(" "), long, .text(" "), long])
        let (controller, textView, window, undo) = try await openUndoableEditor(showing: body, in: store)
        try await retitle(child, to: "短", in: store, controller: controller, textView: textView, undo: undo)

        textView.setSelectedRange(NSRange(location: textView.string.utf16.count, length: 0))
        undo.beginUndoGrouping()
        textView.insertText("[b](https://e.com/b)", replacementRange: NSRange(location: NSNotFound, length: 0))
        undo.endUndoGrouping()
        #expect(BodyText.body(from: try #require(textView.textStorage)).runs
                == [.link(text: "短", url: link), .text(" "), .link(text: "短", url: link), .text(" "), .link(text: "短", url: link),
                    .link(text: "b", url: URL(string: "https://e.com/b")!)])
        withExtendedLifetime(window) {}
    }

    @Test func undoAndRedoOfTheLinkTitleFollowingTheChildDoNotCreateADraft() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory)
        let child = NoteID()
        _ = try await store.save(Body([.text("子")]), for: child, basedOn: nil)
        let link = NoteLink.url(for: child)
        let before = Body([.text("前 "), .link(text: "子", url: link), .text(" 後")])
        let (controller, textView, window, undo) = try await openUndoableEditor(showing: before, in: store)
        let storage = try #require(textView.textStorage)

        try await retitle(child, to: "新しい題", in: store, controller: controller, textView: textView, undo: undo)
        let after = Body([.text("前 "), .link(text: "新しい題", url: link), .text(" 後")])
        #expect(BodyText.body(from: storage) == after)
        #expect(controller.session.draft == nil, "差し替えは保存しない")

        undo.undo()
        #expect(BodyText.body(from: storage) == before)
        #expect(controller.session.draft == nil, "差し替えの取り消しも保存しない")
        undo.redo()
        #expect(BodyText.body(from: storage) == after)
        #expect(controller.session.draft == nil, "差し替えのやり直しも保存しない")
        withExtendedLifetime(window) {}
    }

    @Test func shorteningTheTitleOfALinkInsideTheSelectionKeepsTheSameTextSelected() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory)
        let child = NoteID()
        _ = try await store.save(Body([.text("とても長い子のタイトル")]), for: child, basedOn: nil)
        let body = Body([.text("前 "), .link(text: "とても長い子のタイトル", url: NoteLink.url(for: child)), .text(" 後 残り")])
        let (controller, textView, window, undo) = try await openUndoableEditor(showing: body, in: store)
        textView.setSelectedRange((textView.string as NSString).range(of: "前 とても長い子のタイトル 後"))

        try await retitle(child, to: "短", in: store, controller: controller, textView: textView, undo: undo)

        #expect(textView.string == "前 短 後 残り")
        #expect(textView.selectedRange() == (textView.string as NSString).range(of: "前 短 後"))
        withExtendedLifetime(window) {}
    }

    @Test func undoOfAnExtractionRestoresTheParentAndKeepsTheChild() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory)
        let before = Body([.text("前 選ぶ 後")])
        let (controller, textView, window, undo) = try await openUndoableEditor(showing: before, in: store)
        let storage = try #require(textView.textStorage)
        textView.setSelectedRange(NSRange(location: 2, length: 2))

        undo.beginUndoGrouping()
        await controller.extractSelection()
        undo.endUndoGrouping()
        let linked = BodyText.body(from: storage)
        let child = try #require(linked.runs.lazy.compactMap { run -> NoteID? in
            if case .link(_, let url) = run { NoteLink.noteID(from: url) } else { nil }
        }.first)

        undo.undo()
        #expect(BodyText.body(from: storage) == before, "リンクを残さず、切り出す前の本文に戻る")
        #expect(controller.session.shown == before, "取り消した後の本文を下書きにする")
        #expect(await controller.library.note(child)?.body == Body([.text("選ぶ")]), "子メモは残る")
        undo.redo()
        #expect(BodyText.body(from: storage) == linked)
        #expect(controller.session.shown == linked)
        withExtendedLifetime(window) {}
    }

    @Test(arguments: [("選ぶ 文", 2, 1), ("   ", 3, 0)])
    func contextMenuOffersExtractionOnlyForAnExtractableSelection(text: String, length: Int, count: Int) async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await openBodyTextView(showing: text)
        textView.setSelectedRange(NSRange(location: 0, length: length))
        for _ in 0..<2 {
            // 投稿しない合成の右クリック。クリック位置が選択の外なら、NSTextView はその位置の単語を選択してからメニューを作る
            let click = try #require(NSEvent.mouseEvent(with: .rightMouseDown, location: .zero, modifierFlags: [], timestamp: 0,
                                                        windowNumber: 0, context: nil, eventNumber: 0, clickCount: 1, pressure: 1))
            let titles = textView.menu(for: click)?.items.map(\.title) ?? []
            #expect(titles.filter { $0 == "新規メモへ切り出す" }.count == count, "右クリックのたびに項目が増えない")
        }
        withExtendedLifetime(controller) {}
    }

    @Test func escapeHidesTheSelectionToolbarAndKeepsTheSelection() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await openBodyTextView(showing: "選ぶ 文")
        textView.setSelectedRange(NSRange(location: 0, length: 2))
        textView.showSelectionToolbar()
        #expect(textView.selectionToolbar != nil)
        textView.doCommand(by: #selector(NSResponder.cancelOperation(_:)))
        #expect(textView.selectionToolbar == nil)
        #expect(textView.selectedRange() == NSRange(location: 0, length: 2))
        withExtendedLifetime(controller) {}
    }
}
