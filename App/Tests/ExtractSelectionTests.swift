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

    @Test func undoRestoresOnlyTheParentTextAndKeepsTheChild() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        // why: 素の NSTextView は取り消しとやり直しで textDidChange を通知しないので、アプリと同じ BodyTextView で確かめる
        let (controller, textView) = try await openBodyTextView(showing: "前 選ぶ 後")
        // 取り消しの記録はウィンドウの UndoManager に入る。画面に出さず、前面にもしない
        let window = NSWindow(contentRect: CGRect(x: -10000, y: -10000, width: 320, height: 200),
                              styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = textView
        textView.allowsUndo = true
        let undo = try #require(textView.undoManager)
        undo.groupsByEvent = false
        let storage = try #require(textView.textStorage)
        let before = BodyText.body(from: storage)
        textView.setSelectedRange(NSRange(location: 2, length: 2))

        undo.beginUndoGrouping()
        await controller.extractSelection()
        undo.endUndoGrouping()
        let linked = BodyText.body(from: storage)
        let child = try #require(linked.runs.lazy.compactMap { run -> NoteID? in
            if case .link(_, let url) = run { NoteLink.noteID(from: url) } else { nil }
        }.first)
        #expect(undo.canUndo, "親の置換は取り消しの記録に入る")
        undo.undo()

        #expect(BodyText.body(from: storage) == before, "リンクを残さず、切り出す前の本文に戻る")
        #expect(controller.session.shown == before, "取り消した後の本文を下書きにする")
        #expect(await controller.library.note(child)?.body == Body([.text("選ぶ")]), "子メモは残る")
        #expect(undo.canRedo)
        undo.redo()
        #expect(BodyText.body(from: storage) == linked)
        #expect(controller.session.shown == linked)
        withExtendedLifetime(window) {}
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

    @Test func extractButtonAppearsForAMouseSelectionBelowItAndGoesAwayOnEveryChange() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await openBodyTextView(showing: "選ぶ 文\n次の行")
        withExtendedLifetime(controller) {}
        textView.setSelectedRange(NSRange(location: 0, length: 3))
        #expect(textView.extractButton == nil, "キーボード等の選択では出さない")

        textView.showExtractButton()
        let button = try #require(textView.extractButton)
        let layoutManager = try #require(textView.layoutManager)
        let selected = layoutManager.boundingRect(
            forGlyphRange: layoutManager.glyphRange(forCharacterRange: NSRange(location: 0, length: 3), actualCharacterRange: nil),
            in: try #require(textView.textContainer))
        #expect(button.frame.minY >= selected.maxY + textView.textContainerOrigin.y)

        textView.setSelectedRange(NSRange(location: 1, length: 0))
        #expect(textView.extractButton == nil)

        textView.setSelectedRange(NSRange(location: 0, length: 3))
        textView.showExtractButton()
        #expect(textView.hideExtractButton())
        #expect(textView.extractButton == nil)
    }

    @Test func contextMenuOffersExtractionOnceWithoutLeakingIntoOtherTextViews() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await openBodyTextView(showing: "選ぶ 文")
        textView.setSelectedRange(NSRange(location: 0, length: 2))

        #expect(textView.menu(for: try rightClick())?.items.first?.title == "新規メモへ切り出す")
        #expect(extractItems(in: textView.menu(for: try rightClick())) == 1, "右クリックのたびに項目が増えない")
        #expect(extractItems(in: NSTextView().menu(for: try rightClick())) == 0, "ほかのテキストビューのメニューに混ざらない")
        withExtendedLifetime(controller) {}
    }

    @Test func contextMenuDoesNotOfferExtractionForBlankText() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await openBodyTextView(showing: "   ")
        textView.setSelectedRange(NSRange(location: 0, length: 3))
        #expect(extractItems(in: textView.menu(for: try rightClick())) == 0)
        withExtendedLifetime(controller) {}
    }

    /// 投稿しない合成の右クリック。NSTextView はクリック位置が選択の外なら、その位置の単語を選択してからメニューを作る
    private func rightClick() throws -> NSEvent {
        try #require(NSEvent.mouseEvent(with: .rightMouseDown, location: .zero, modifierFlags: [], timestamp: 0,
                                        windowNumber: 0, context: nil, eventNumber: 0, clickCount: 1, pressure: 1))
    }

    private func extractItems(in menu: NSMenu?) -> Int {
        menu?.items.filter { $0.title == "新規メモへ切り出す" }.count ?? 0
    }

    @Test func escapeHidesTheExtractButton() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await openBodyTextView(showing: "選ぶ 文")
        textView.setSelectedRange(NSRange(location: 0, length: 2))
        textView.showExtractButton()
        #expect(textView.extractButton != nil)

        textView.doCommand(by: #selector(NSResponder.cancelOperation(_:)))

        #expect(textView.extractButton == nil)
        #expect(textView.selectedRange() == NSRange(location: 0, length: 2), "Esc はボタンだけを消し、選択は保つ")
        withExtendedLifetime(controller) {}
    }

    @Test func extractButtonIsNotShownForASelectionThatCannotBeExtracted() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await openBodyTextView(showing: "a   b")
        withExtendedLifetime(controller) {}
        textView.setSelectedRange(NSRange(location: 1, length: 3))
        textView.showExtractButton()
        #expect(textView.extractButton == nil)
    }
}
