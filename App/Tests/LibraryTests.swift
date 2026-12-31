import AppKit
import CloudKit
import Foundation
import NotaCloud
import NotaFixtures
import NotaModel
import NotaStore
import Testing

/// 編集画面の読み込み、同期の適用、編集画面の保存の順序。編集画面は Library のセッションを開き、
/// content で読み込み、edit で入力を渡す
@MainActor
struct LibraryTests {
    let directory = FileManager.default.temporaryDirectory.appending(path: "LibraryTests-\(UUID().uuidString)")

    /// 送信が受理されたメモを選択した状態
    private func acceptedNote() async throws -> (Library, NoteStore, Note) {
        let store = try NoteStore(directory: directory)
        let library = Library(store: store)
        try await library.newNote()
        let id = try #require(library.selection)
        guard case .note(let sent, _)? = try await store.beginSend(.note(id)) else {
            Issue.record("新規のメモが送信待ちでない")
            throw CancellationError()
        }
        #expect(try await store.applyServer(sent, systemFields: Data("system-fields-1".utf8)) == .tookServer)
        return (library, store, try #require(await library.note(id)))
    }

    /// 編集画面を開き、本文を表示した状態
    private func openEditor(of id: NoteID, in library: Library) async -> (EditSession, EditorController, NSTextView) {
        let session = library.openSession(for: id)
        let editor = EditorController(library: library, session: session)
        let textView = NSTextView()
        await editor.load(into: textView)
        return (session, editor, textView)
    }

    /// 他の端末の編集を同期が適用する
    private func applyServerEdit(of note: Note, _ text: String, in store: NoteStore) async throws -> Note {
        let server = Note(id: note.id, body: Body([.text(text)]), revision: RevisionID(), createdAt: note.createdAt,
                          modifiedAt: note.modifiedAt.addingTimeInterval(60))
        #expect(try await store.applyServer(server, systemFields: Data("system-fields-2".utf8)) == .tookServer)
        return server
    }

    @Test func todosStaySeparateDuringSearchAndReopenWithNoStatus() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let library = Library(store: try NoteStore(directory: directory))
        library.query = "検索対象外"
        library.folderFilter = .folder("仕事")
        library.showTodos()
        try await library.addTodo("  ")
        try await library.addTodo(" ゴミ袋を買う ")
        await library.written()
        #expect(library.selection == nil && library.showsTodos)
        #expect(library.folders.isEmpty && library.sections.isEmpty)
        #expect(library.openTodos.map(\.body.title) == ["ゴミ袋を買う"])
        let note = try #require(library.openTodos.first)
        #expect(note.folder == "ToDo")
        library.selection = note.id
        let session = library.openSession(for: note.id)
        _ = await library.content(of: session)
        library.edit(Body([.text("ゴミ袋を買う\n大きいサイズ")]), in: session)
        library.showTodos()
        library.close(session)
        library.setTodoDone(true, for: note.id)
        await library.written()
        #expect(library.openTodos.isEmpty && library.todos.first?.agentStatus == .done)
        library.setTodoDone(false, for: note.id)
        await library.written()
        let reopened = try #require(library.openTodos.first)
        #expect(reopened.agentStatus == nil && reopened.createdAt == note.createdAt)
        #expect(reopened.body.plainText == "ゴミ袋を買う\n大きいサイズ")
        try await library.newNote()
        #expect(!library.showsTodos)
    }

    @Test func importedImageIsSavedWithoutWaitingForTheAutosaveDelay() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, note) = try await acceptedNote()
        let (session, _, _) = await openEditor(of: note.id, in: library)
        library.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier, in: session) { attachment, _ in
            Body([.text("画像\n"), .image(attachment.id)])
        }
        await library.written()
        let saved = try #require(try await store.note(note.id))
        #expect(saved.body.attachmentIDs.count == 1)
    }

    @Test func switchingAwayDiscardsAnUnopenedEmptyNote() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let library = Library(store: try NoteStore(directory: directory))
        try await library.newNote()
        let first = try #require(library.selection)
        try await library.newNote()
        await library.written()
        #expect(library.selection != first)
        #expect(library.notes.map(\.id) == [library.selection])
    }

    @Test func onlyClosingTheLastViewDiscardsWhitespace() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, _, note) = try await acceptedNote()
        let session = library.openSession(for: note.id)
        library.didLoad(note, in: session)
        let other = library.openSession(for: note.id)
        library.edit(Body([.text("　 \n\t")]), in: session)
        library.close(session)
        await library.written()
        #expect(library.notes.count == 1)
        library.close(other)
        await library.written()
        #expect(library.notes.isEmpty && library.selection == nil)
    }

    @Test func deactivationKeepsTextAndImagesButDiscardsAnEmptyDraft() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, note) = try await acceptedNote()
        let session = library.openSession(for: note.id)
        library.didLoad(note, in: session)
        for body in [Body([.text("本文")]), Body([.image(AttachmentID(contentOf: SampleNote.image))])] {
            library.edit(body, in: session)
            library.deactivate()
            await library.written()
            #expect(try await store.notes().first?.body == body && library.selection == note.id)
        }
        library.edit(.empty, in: session)
        library.deactivate()
        await library.written()
        #expect(library.notes.isEmpty && library.selection == nil)
    }

    @Test func metadataAndDraftAdvanceTogetherWithoutForking() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, note) = try await acceptedNote()
        let session = library.openSession(for: note.id)
        library.didLoad(note, in: session)
        let draft = Body([.text("編集中")])
        library.edit(draft, in: session)
        library.updateMetadata(for: note.id, isPinned: true, folder: "作業", agentFlag: "memo-night")
        library.flush()
        await library.written()
        let saved = try #require(try await store.note(note.id))
        #expect(saved.body == draft && saved.isPinned && saved.folder == "作業" && saved.agentFlag == "memo-night")
        #expect(library.notes == [saved] && library.folders == ["作業"])
        library.updateMetadata(for: note.id, folder: .some(nil), agentFlag: .some(nil))
        await library.written()
        #expect(library.folders.isEmpty && session.agentFlag == nil && session.revision != saved.revision)
    }

    @Test func humanCanSetChangeAndClearAgentStatusWithoutTouchingSessionLink() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, note) = try await acceptedNote()
        let link = "https://example.com/s/1"
        try await store.updateMetadata(for: note.id, agentStatus: .some(.working), sessionLink: .some(link))
        library.updateMetadata(for: note.id, agentStatus: .some(.needsAnswer))
        await library.written()
        var saved = try #require(try await store.note(note.id))
        #expect(saved.agentStatus == .needsAnswer && saved.sessionLink == link)
        library.updateMetadata(for: note.id, agentStatus: .some(nil))
        await library.written()
        saved = try #require(try await store.note(note.id))
        #expect(saved.agentStatus == nil && saved.sessionLink == link)
        library.updateMetadata(for: note.id, agentStatus: .some(.done))
        await library.written()
        saved = try #require(try await store.note(note.id))
        #expect(saved.agentStatus == .done && saved.sessionLink == link)
    }

    @Test func savingAnEditOfAVersionReplacedBySyncKeepsTheServerBodyAndSelectsACopy() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, loaded) = try await acceptedNote()
        let session = library.openSession(for: loaded.id)
        library.didLoad(loaded, in: session)
        let server = try await applyServerEdit(of: loaded, "他の端末の編集", in: store)

        library.edit(Body([.text("端末の編集")]), in: session)
        library.flush()
        await library.written()

        #expect(try await store.note(loaded.id) == server)
        let copyID = try #require(library.selection)
        #expect(copyID != loaded.id)
        let copy = try #require(try await store.note(copyID))
        #expect(copy.body == Body([.text("端末の編集")]))
        #expect(copy.conflict?.originalID == loaded.id)

        // 同じ編集画面の続きの入力は、別の複製を作らずに同じ複製に保存する
        library.edit(Body([.text("端末の編集の続き")]), in: session)
        library.flush()
        await library.written()
        #expect(try await store.note(copyID)?.body == Body([.text("端末の編集の続き")]))
        #expect(try await store.note(loaded.id) == server)
        #expect(library.notes.count == 2)
    }

    @Test func syncThatReplacesTheLoadedVersionReloadsTheEditorOnlyWithoutUnsavedInput() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        var reloads = 0
        let (library, store, loaded) = try await acceptedNote()
        let session = library.openSession(for: loaded.id)
        library.didLoad(loaded, in: session)
        session.reload = { _ in reloads += 1 }

        await library.syncDidApply()
        #expect(reloads == 0)

        let server = try await applyServerEdit(of: loaded, "他の端末の編集", in: store)
        await library.syncDidApply()
        #expect(reloads == 1)

        // 読み直した編集画面に未保存の入力がある間は、読み直さない
        library.didLoad(server, in: session)
        _ = try await applyServerEdit(of: server, "他の端末の 2 回目の編集", in: store)
        library.edit(Body([.text("端末の編集")]), in: session)
        await library.syncDidApply()
        #expect(reloads == 1)
        library.flush()
        await library.written()
    }

    @Test func aCopyThatSyncMadeOfTheSavedVersionReceivesTheRestOfTheDraft() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, loaded) = try await acceptedNote()
        let sync = Sync(store: store, library: library)
        let session = library.openSession(for: loaded.id)
        library.didLoad(loaded, in: session)
        library.edit(Body([.text("端末の編集")]), in: session)
        library.flush()
        await library.written()
        library.edit(Body([.text("端末の編集の続き")]), in: session)

        // 自動保存した版の送信より先に、他の端末の版を受信する
        let remote = Note(id: loaded.id, body: Body([.text("他の端末の編集")]), revision: RevisionID(),
                          createdAt: loaded.createdAt, modifiedAt: loaded.modifiedAt.addingTimeInterval(60))
        try await sync.applyFetched([try NoteRecord.record(for: remote, systemFields: nil, zoneID: Sync.zoneID)], deleted: [])
        await library.syncDidApply()
        library.flush()
        await library.written()

        #expect(try await store.notes().count == 2)
        #expect(try await store.note(loaded.id)?.body == remote.body)
        let copyID = try #require(library.selection)
        #expect(copyID != loaded.id)
        #expect(try await store.note(copyID)?.body == Body([.text("端末の編集の続き")]))
    }

    @Test func aReloadReservedBySyncKeepsInputThatArrivedBeforeTheReloadStarted() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, loaded) = try await acceptedNote()
        let (session, editor, textView) = await openEditor(of: loaded.id, in: library)
        // 読み直しの Task の開始を、入力の後まで遅らせる
        var reserved: Int?
        session.reload = { reserved = $0 }
        _ = try await applyServerEdit(of: loaded, "他の端末の編集", in: store)
        await library.syncDidApply()
        let generation = try #require(reserved)

        textView.textStorage?.setAttributedString(NSAttributedString(string: "消えてはいけない入力"))
        editor.didEdit(textView)
        await editor.reload(since: generation)

        #expect(textView.string == "消えてはいけない入力")
        library.flush()
        await library.written()
        let copyID = try #require(library.selection)
        #expect(try await store.note(copyID)?.body == Body([.text("消えてはいけない入力")]))
    }

    @Test func aDraftThatCannotBeSavedIsKeptAndShownByTheNextEditorOfTheNote() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, loaded) = try await acceptedNote()
        let session = library.openSession(for: loaded.id)
        library.didLoad(loaded, in: session)
        let large = Body([.text(String(repeating: "a", count: Body.maxEncodedBytes))])

        library.edit(large, in: session)
        #expect(session.failure != nil)
        library.flush()
        await library.written()
        #expect(session.draft == large)
        #expect(session.failure != nil)

        // 別のメモへ移動する
        library.close(session)
        try await library.newNote()
        await library.written()
        #expect(library.failure != nil)

        let (reopened, _, textView) = await openEditor(of: loaded.id, in: library)
        #expect(BodyText.body(from: try #require(textView.textStorage)) == large)
        #expect(reopened.failure != nil)
        #expect(try await store.note(loaded.id) == loaded)
    }

    @Test func reopeningANoteBeforeTheClosedEditorSavesContinuesWithoutACopy() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, loaded) = try await acceptedNote()
        let closed = library.openSession(for: loaded.id)
        library.didLoad(loaded, in: closed)
        library.edit(Body([.text("閉じる前の入力")]), in: closed)
        library.close(closed)

        let (session, editor, textView) = await openEditor(of: loaded.id, in: library)
        #expect(textView.string == "閉じる前の入力")
        textView.textStorage?.append(NSAttributedString(string: "の続き"))
        editor.didEdit(textView)
        library.close(session)
        await library.written()

        #expect(try await store.notes().map(\.body) == [Body([.text("閉じる前の入力の続き")])])
    }

    @Test func aClosedEditorsLateLoadDoesNotChangeTheBaseOfTheVisibleEditor() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, loaded) = try await acceptedNote()
        // 開き直す前の画面。読み込みが完了する前に閉じる
        let closed = library.openSession(for: loaded.id)
        let closedEditor = EditorController(library: library, session: closed)
        library.close(closed)
        let (_, visibleEditor, visibleView) = await openEditor(of: loaded.id, in: library)
        let remote = try await applyServerEdit(of: loaded, "表示していない他の端末の編集", in: store)
        await closedEditor.load(into: NSTextView())

        visibleView.textStorage?.setAttributedString(NSAttributedString(string: "古い版からの編集"))
        visibleEditor.didEdit(visibleView)
        library.flush()
        await library.written()

        #expect(try await store.note(loaded.id) == remote)
        let copyID = try #require(library.selection)
        let copy = try #require(try await store.note(copyID))
        #expect(copy.body == Body([.text("古い版からの編集")]))
        #expect(copy.conflict?.originalID == loaded.id)
    }

    @Test func aDraftSavedBeforeTheKeepBothNotificationGoesToTheCopyThatSyncMade() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, loaded) = try await acceptedNote()
        let (session, _, _) = await openEditor(of: loaded.id, in: library)
        library.edit(Body([.text("端末の編集")]), in: session)
        library.flush()
        await library.written()
        let local = try #require(try await store.note(loaded.id))
        library.edit(Body([.text("端末の編集の続き")]), in: session)

        // 同期が端末の版を複製にした通知より先に、自動保存が元の ID と端末の版で保存する
        let copyID = conflictCopyID(of: loaded.id, localRevision: local.revision)
        let remote = Note(id: loaded.id, body: Body([.text("他の端末の編集")]), revision: RevisionID(),
                          createdAt: loaded.createdAt, modifiedAt: loaded.modifiedAt.addingTimeInterval(60))
        #expect(try await store.applyServer(remote, systemFields: Data("system-fields-2".utf8)) == .keptBoth(copy: copyID))
        library.flush()
        await library.written()

        #expect(try await store.notes().count == 2)
        #expect(try await store.note(copyID)?.body == Body([.text("端末の編集の続き")]))
        #expect(try await store.note(loaded.id)?.body == remote.body)
        #expect(session.note == copyID)
        #expect(library.selection == copyID)
    }

    @Test func reopeningANoteWhileItsSaveIsInFlightShowsAndContinuesTheLatestInputWithoutACopy() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, loaded) = try await acceptedNote()
        let (closed, _, _) = await openEditor(of: loaded.id, in: library)
        // 保存の層を止めて、保存を発行した後に画面を閉じて開き直す
        let resume = await hold(store)
        library.edit(Body([.text("保存中の入力")]), in: closed)
        library.flush()
        try await Task.sleep(for: .milliseconds(50))
        library.edit(Body([.text("閉じる前の入力")]), in: closed)
        library.close(closed)
        let reopened = library.openSession(for: loaded.id)
        await resume()
        let editor = EditorController(library: library, session: reopened)
        let textView = NSTextView()
        await editor.load(into: textView)

        #expect(textView.string == "閉じる前の入力")
        textView.textStorage?.append(NSAttributedString(string: "の続き"))
        editor.didEdit(textView)
        library.flush()
        await library.written()
        #expect(try await store.notes().map(\.body) == [Body([.text("閉じる前の入力の続き")])])
    }

    @Test(arguments: [false, true])
    func theEditorOfTheCopyThatSyncMadeShowsTheDraftThatCouldNotBeSaved(copyAppearsFirst: Bool) async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, loaded) = try await acceptedNote()
        let sync = Sync(store: store, library: library)
        let (original, _, _) = await openEditor(of: loaded.id, in: library)
        library.edit(Body([.text("端末の編集")]), in: original)
        library.flush()
        await library.written()
        let large = Body([.text(String(repeating: "a", count: Body.maxEncodedBytes))])
        library.edit(large, in: original)
        let remote = Note(id: loaded.id, body: Body([.text("他の端末の編集")]), revision: RevisionID(),
                          createdAt: loaded.createdAt, modifiedAt: loaded.modifiedAt.addingTimeInterval(60))
        try await sync.applyFetched([try NoteRecord.record(for: remote, systemFields: nil, zoneID: Sync.zoneID)], deleted: [])
        let copyID = try #require(library.selection)
        try #require(copyID != loaded.id)

        // 選択が複製に移ると、元のメモの画面が閉じて複製の画面が開く。2 つの通知の順序は決まっていない
        let copy: EditSession
        if copyAppearsFirst {
            copy = library.openSession(for: copyID)
            library.close(original)
        } else {
            library.close(original)
            copy = library.openSession(for: copyID)
        }
        let textView = NSTextView()
        await EditorController(library: library, session: copy).load(into: textView)

        #expect(BodyText.body(from: try #require(textView.textStorage)) == large)
        #expect(copy.failure != nil)
        #expect(try await store.note(copyID)?.body == Body([.text("端末の編集")]))
    }

    @Test func anImagePastedJustBeforeClosingTheEditorIsShownAndSavedAfterReopening() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, loaded) = try await acceptedNote()
        let (closed, editor, textView) = await openEditor(of: loaded.id, in: library)
        let pasted = NSTextAttachment(data: SampleNote.image, ofType: SampleNote.imageTypeIdentifier)
        textView.textStorage?.append(NSAttributedString(attachment: pasted))
        editor.didEdit(textView)
        // 画像の取り込みの完了より先に画面を閉じて、開き直す
        library.close(closed)
        let (reopened, _, reopenedView) = await openEditor(of: loaded.id, in: library)

        let withImage = Body([.image(AttachmentID(contentOf: SampleNote.image))])
        #expect(BodyText.body(from: try #require(reopenedView.textStorage)) == withImage)
        library.close(reopened)
        await library.written()
        #expect(try await store.note(loaded.id)?.body == withImage)
    }

    @Test func anImagePastedJustBeforeClosingTheEditorIsSavedWithoutReopening() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, loaded) = try await acceptedNote()
        let (closed, editor, textView) = await openEditor(of: loaded.id, in: library)
        let pasted = NSTextAttachment(data: SampleNote.image, ofType: SampleNote.imageTypeIdentifier)
        textView.textStorage?.append(NSAttributedString(attachment: pasted))
        editor.didEdit(textView)
        library.close(closed)
        await library.written()

        #expect(try await store.note(loaded.id)?.body == Body([.image(AttachmentID(contentOf: SampleNote.image))]))
    }

    @Test func clickingAnImageOpensPreviewWithOriginalDataAndRightMarginDoesNot() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory)
        let attachment = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
        let id = NoteID()
        _ = try await store.save(Body([.text("タイトル\n"), .image(attachment.id)]), for: id, basedOn: nil)
        let library = Library(store: store)

        let session = library.openSession(for: id)
        let editor = EditorController(library: library, session: session)
        let scrollView = BodyTextView.scrollableTextView()
        let textView = try #require(scrollView.documentView as? BodyTextView)
        textView.frame = NSRect(x: 0, y: 0, width: 480, height: 480)
        textView.textContainer?.containerSize = NSSize(width: 448, height: CGFloat.greatestFiniteMagnitude)
        textView.textContainerInset = NSSize(width: 16, height: 16)
        await editor.load(into: textView)
        let layoutManager = try #require(textView.layoutManager)
        let textContainer = try #require(textView.textContainer)
        layoutManager.ensureLayout(for: textContainer)

        var previewed: [Data] = []
        editor.onImageClick = { previewed.append($0) }

        let storage = try #require(textView.textStorage)
        var imageCharIndex: Int?
        storage.enumerateAttribute(.attachment, in: NSRange(location: 0, length: storage.length)) { value, range, stop in
            if value is ImageAttachment {
                imageCharIndex = range.location
                stop.pointee = true
            }
        }
        let targetIndex = try #require(imageCharIndex)
        let glyphIndex = layoutManager.glyphIndexForCharacter(at: targetIndex)
        var imageRect = layoutManager.boundingRect(forGlyphRange: NSRange(location: glyphIndex, length: 1), in: textContainer)
        imageRect.origin.x += textView.textContainerOrigin.x
        imageRect.origin.y += textView.textContainerOrigin.y

        let centerPoint = NSPoint(x: imageRect.midX, y: imageRect.midY)
        let hitIndex = try #require(textView.imageCharacterIndex(at: centerPoint))
        #expect(hitIndex == targetIndex)
        #expect(editor.handleImageClick(at: hitIndex, in: textView) == true)
        #expect(previewed == [SampleNote.image])

        // 画像の右側余白クリックでは拡大表示を開かない（カーソル配置や削除を妨げない）
        let rightMarginPoint = NSPoint(x: imageRect.maxX + 24, y: imageRect.midY)
        #expect(textView.imageCharacterIndex(at: rightMarginPoint) == nil)
        // 本文テキスト文字に対しては false を返す
        #expect(editor.handleImageClick(at: 0, in: textView) == false)
        #expect(previewed.count == 1)
        library.close(session)
    }

    @Test func noteReferenceCopyTextMatchesExpectedURIFormat() {
        let id = NoteID()
        let titled = Note(id: id, body: Body([.text("テスト見出し\n本文")]), revision: RevisionID(),
                          createdAt: .now, modifiedAt: .now)
        #expect(NoteReference.copyText(for: titled) == "Nota のメモ「テスト見出し」(id: \(id), uri: nota://notes/\(id))")

        let empty = Note(id: id, body: Body([]), revision: RevisionID(), createdAt: .now, modifiedAt: .now)
        #expect(NoteReference.copyText(for: empty) == "Nota のメモ「新規メモ」(id: \(id), uri: nota://notes/\(id))")
    }

    @Test func startupPrunesIdenticalConflictCopiesAndResolutionActionsSync() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory)
        let originalID = NoteID()
        _ = try await store.save(Body([.text("共通本文")]), for: originalID, basedOn: nil)
        let original = try #require(try await store.note(originalID))

        let identicalRev = RevisionID()
        let identicalCopy = Note(
            id: conflictCopyID(of: originalID, localRevision: identicalRev),
            body: Body([.text("共通本文")]), revision: identicalRev, createdAt: original.createdAt, modifiedAt: original.modifiedAt,
            conflict: ConflictOrigin(originalID: originalID, baseRevision: nil, serverRevision: original.revision, localRevision: identicalRev),
            agentLog: "複製にだけ残ったログ"
        )
        let diffRev = RevisionID()
        let diffCopy = Note(
            id: conflictCopyID(of: originalID, localRevision: diffRev),
            body: Body([.text("異なる本文")]), revision: diffRev, createdAt: original.createdAt, modifiedAt: original.modifiedAt,
            conflict: ConflictOrigin(originalID: originalID, baseRevision: nil, serverRevision: original.revision, localRevision: diffRev)
        )
        _ = try await store.applyServer(identicalCopy, systemFields: Data("sf1".utf8))
        _ = try await store.applyServer(diffCopy, systemFields: Data("sf2".utf8))

        let library = Library(store: store)
        for _ in 0..<20 where library.notes.count != 2 {
            try await Task.sleep(for: .milliseconds(25))
        }
        #expect(Set(library.notes.map(\.id)) == [originalID, diffCopy.id])
        #expect(try await store.note(identicalCopy.id)?.deletedAt != nil)
        #expect(try await store.note(originalID)?.agentLog == "複製にだけ残ったログ")

        library.clearConflict(for: diffCopy.id)
        await library.written()
        #expect(try await store.note(diffCopy.id)?.conflict == nil)

        let secondRev = RevisionID()
        let secondCopy = Note(
            id: conflictCopyID(of: originalID, localRevision: secondRev),
            body: Body([.text("消す複製")]), revision: secondRev, createdAt: original.createdAt, modifiedAt: original.modifiedAt,
            conflict: ConflictOrigin(originalID: originalID, baseRevision: nil, serverRevision: original.revision, localRevision: secondRev),
            agentLog: "統合されるログ"
        )
        _ = try await store.applyServer(secondCopy, systemFields: Data("sf3".utf8))
        library.selection = secondCopy.id
        library.deleteConflictCopy(secondCopy.id, openOriginal: originalID)
        await library.written()
        #expect(library.selection == originalID)
        #expect(try await store.note(secondCopy.id)?.deletedAt != nil)
        #expect(try await store.note(originalID)?.agentLog == mergeAgentLog("複製にだけ残ったログ", "統合されるログ"))
    }

    @Test func conflictDiffComputesLineChangesForTextLinksAndImages() {
        let img = AttachmentID(contentOf: SampleNote.image)
        let original = Body([.text("共通行\n原本だけの行\n末尾")])
        let copy = Body([.text("共通行\n複製だけの行\n"), .image(img), .text("\n末尾")])
        let lines = ConflictDiff.lines(original: original, copy: copy)
        #expect(lines.map(\.kind) == [.unchanged, .removed, .added, .added, .unchanged])
        #expect(lines[1].text == "原本だけの行")
        #expect(lines[2].text == "複製だけの行")
        #expect(lines[3].text.hasPrefix("[画像: "))
    }

    /// 保存の層の実行を止める。戻り値を呼ぶと再開し、停止の終了を待つ
    private func hold(_ store: NoteStore) async -> () async -> Void {
        let (started, signal) = AsyncStream<Void>.makeStream()
        let release = DispatchSemaphore(value: 0)
        let held = Task.detached { await store.block(until: release, started: signal) }
        var iterator = started.makeAsyncIterator()
        _ = await iterator.next()
        return {
            release.signal()
            await held.value
        }
    }
}

extension NoteStore {
    // why: 保存の層の actor の実行を止め、Library が発行した保存を保存の層の中で待たせる
    fileprivate func block(until release: DispatchSemaphore, started: AsyncStream<Void>.Continuation) {
        started.yield()
        started.finish()
        _ = release.wait(timeout: .now() + 3)
    }
}
