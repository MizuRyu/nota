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

    @Test func extractButtonIsNotShownForASelectionThatCannotBeExtracted() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (controller, textView) = try await openBodyTextView(showing: "a   b")
        withExtendedLifetime(controller) {}
        textView.setSelectedRange(NSRange(location: 1, length: 3))
        textView.showExtractButton()
        #expect(textView.extractButton == nil)
    }

    @Test func undoAfterTheLinkTitleFollowsTheChildRemovesOnlyTheTypedText() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory)
        let child = NoteID()
        _ = try await store.save(Body([.text("子")]), for: child, basedOn: nil)
        let (_, _, controller, textView) = try await openEditor(
            showing: Body([.text("前 "), .link(text: "子", url: NoteLink.url(for: child)), .text(" 後")]), in: store)
        // 取り消しの記録はウィンドウの UndoManager に入る。画面に出さず、前面にもしない
        let window = NSWindow(contentRect: CGRect(x: -10000, y: -10000, width: 320, height: 200),
                              styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = textView
        textView.allowsUndo = true
        let undo = try #require(textView.undoManager)
        undo.groupsByEvent = false
        undo.beginUndoGrouping()
        textView.setSelectedRange(NSRange(location: textView.string.utf16.count, length: 0))
        textView.insertText("追記", replacementRange: NSRange(location: NSNotFound, length: 0))
        undo.endUndoGrouping()

        // エージェントや同期が、開いている親の画面の外で子メモのタイトルを変える。アプリでは差し替えをイベントの単位で記録する
        let revision = try #require(try await store.note(child)).revision
        _ = try await store.save(Body([.text("長くなった子のタイトル")]), for: child, basedOn: revision)
        undo.beginUndoGrouping()
        await controller.library.syncDidApply()
        for _ in 0..<50 where !textView.string.contains("長くなった") { await Task.yield() }
        undo.endUndoGrouping()
        #expect(textView.string == "前 長くなった子のタイトル 後追記")

        while undo.canUndo && textView.string.hasSuffix("追記") { undo.undo() }
        #expect(textView.string.hasSuffix(" 後"), "入力した文字だけを取り消し、リンクの表示名を壊さない")
        #expect(!textView.string.contains("長くなった") || textView.string == "前 長くなった子のタイトル 後")
        withExtendedLifetime(window) {}
    }
}
