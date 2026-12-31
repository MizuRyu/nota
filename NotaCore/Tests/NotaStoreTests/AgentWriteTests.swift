import Foundation
import NotaModel
@testable import NotaStore
import Testing

struct AgentWriteTests {
    let workspace = Workspace()

    private func create(_ string: String, in store: NoteStore, isPinned: Bool = false, folder: String? = nil,
                        agentFlag: String? = nil) async throws -> AgentWriteResult {
        try await store.perform(.create(text: string, isPinned: isPinned, folder: folder, agentFlag: agentFlag),
                                requestID: UUID(), at: date)
    }

    @Test func createSavesBodyAndMetadataAsPending() async throws {
        let store = try workspace.open()
        let created = try await create("買う物", in: store, isPinned: true, folder: "仕事", agentFlag: "label1")
        let note = try await savedNote(created.id, in: store)
        #expect(created.status == .saved && created.revision == note.revision && created.conflictOf == nil)
        #expect(note.body == text("買う物") && note.isPinned && note.folder == "仕事" && note.agentFlag == "label1")
        #expect(try await store.pendingItems() == [.note(created.id)])
    }

    @Test func labelsRejectBlankControlAndOversizedValues() async throws {
        let store = try workspace.open()
        for invalid in ["", "  \n", "a\u{07}b", String(repeating: "あ", count: 86)] {
            await #expect(throws: AgentWriteError.self) { try await create("x", in: store, folder: invalid) }
            await #expect(throws: AgentWriteError.self) { try await create("x", in: store, agentFlag: invalid) }
        }
        _ = try await create("x", in: store, folder: String(repeating: "あ", count: 85))
        #expect(try await store.notes().count == 1)
    }

    @Test func updateFollowsSaveAndKeepsBothBodiesOnConflict() async throws {
        let store = try workspace.open()
        let created = try await create("元", in: store, folder: "仕事")
        let unchanged = try await store.perform(.update(id: created.id, baseRevision: created.revision, text: "元"), requestID: UUID())
        #expect(unchanged.status == .unchanged && unchanged.revision == created.revision)

        let saved = try await store.perform(.update(id: created.id, baseRevision: created.revision, text: "エージェント"),
                                            requestID: UUID())
        #expect(saved.status == .saved && saved.id == created.id && saved.revision != created.revision)
        #expect(try await savedNote(created.id, in: store).folder == "仕事")

        // 画面が古い版を基準に保存した後に、エージェントも古い版を基準に全文更新する
        guard case .forked(let uiCopy) = try await store.save(text("画面の入力"), for: created.id, basedOn: created.revision) else {
            Issue.record("画面の保存が複製にならない")
            return
        }
        let forked = try await store.perform(.update(id: created.id, baseRevision: created.revision, text: "古い版からの更新"),
                                             requestID: UUID())
        #expect(forked.status == .forked && forked.id != created.id && forked.conflictOf == created.id)
        #expect(try await store.note(created.id)?.body == text("エージェント"))
        #expect(try await store.note(uiCopy)?.body == text("画面の入力"))
        #expect(try await store.note(forked.id)?.body == text("古い版からの更新"))
        #expect(try await store.note(forked.id)?.revision == forked.revision)
    }

    @Test func updateRedirectsToTheCopyMadeBySync() async throws {
        let store = try workspace.open()
        let created = try await create("元", in: store)
        let accepted = try await acceptSend(of: created.id, in: store)
        guard case .saved(let local) = try await store.save(text("端末の編集"), for: created.id, basedOn: accepted.revision) else {
            Issue.record("保存されない")
            return
        }
        guard case .keptBoth(let copy) = try await store.applyServer(serverEdit(of: accepted, "他の端末の編集"),
                                                                     systemFields: systemFields) else {
            Issue.record("keepBoth にならない")
            return
        }
        let redirected = try await store.perform(.update(id: created.id, baseRevision: local, text: "続き"), requestID: UUID())
        #expect(redirected.status == .redirected && redirected.id == copy && redirected.conflictOf == created.id)
        #expect(try await store.note(copy)?.body == text("続き"))
        #expect(try await store.note(created.id)?.body == text("他の端末の編集"))
    }

    @Test func missingAndDeletedNotesAreNotFoundAndNotRevived() async throws {
        let store = try workspace.open()
        let created = try await create("消す", in: store)
        try await store.delete(created.id)
        let deleted = try await savedNote(created.id, in: store)
        for id in [created.id, NoteID()] {
            let base = id == created.id ? deleted.revision : RevisionID()
            for operation: AgentWrite in [.update(id: id, baseRevision: base, text: "復活"),
                                          .append(id: id, baseRevision: base, text: "復活"),
                                          .setMetadata(id: id, baseRevision: base, isPinned: true, folder: nil, agentFlag: nil)] {
                await #expect(throws: AgentWriteError.notFound) { try await store.perform(operation, requestID: UUID()) }
            }
        }
        #expect(try await store.note(created.id) == deleted)
        #expect(try await store.notes().isEmpty)
    }

    @Test func appendKeepsImagesAndLinksWithoutAddingANewline() async throws {
        let store = try workspace.open()
        let id = NoteID()
        let image = AttachmentID(contentOf: Data("画像".utf8))
        let link = Run.link(text: "例", url: URL(string: "https://example.com")!)
        _ = try await store.save(Body([.text("前"), .image(image), link]), for: id, basedOn: nil)
        let before = try await savedNote(id, in: store)

        let appended = try await store.perform(.append(id: id, baseRevision: before.revision, text: "後"), requestID: UUID())
        let after = try await savedNote(id, in: store)
        #expect(appended.status == .saved && appended.revision == after.revision)
        #expect(after.body == Body([.text("前"), .image(image), link, .text("後")]))

        await #expect(throws: AgentWriteError.revisionConflict) {
            try await store.perform(.append(id: id, baseRevision: before.revision, text: "古い版"), requestID: UUID())
        }
        await #expect(throws: AgentWriteError.self) {
            try await store.perform(.append(id: id, baseRevision: after.revision, text: ""), requestID: UUID())
        }
        #expect(try await store.note(id) == after)
    }

    @Test func setStatusStoresStatusAndLinkIndependentlyOfTheLabel() async throws {
        let store = try workspace.open()
        let created = try await create("対応", in: store, agentFlag: "label1")
        let link = "https://example.com/s/1"

        let started = try await store.perform(
            .setStatus(id: created.id, baseRevision: created.revision, status: .some(.working), link: .some(link)),
            requestID: UUID())
        var note = try await savedNote(created.id, in: store)
        #expect(started.status == .saved && note.agentStatus == .working && note.sessionLink == link && note.agentFlag == "label1")
        #expect(try await store.pendingItems() == [.note(created.id)])

        // link を省略すると変更しない。同じ値は版を進めない
        let same = try await store.perform(
            .setStatus(id: created.id, baseRevision: started.revision, status: .some(.working), link: nil), requestID: UUID())
        #expect(same.status == .unchanged && same.revision == started.revision)

        let done = try await store.perform(
            .setStatus(id: created.id, baseRevision: started.revision, status: .some(.done), link: nil), requestID: UUID())
        note = try await savedNote(created.id, in: store)
        #expect(done.status == .saved && note.agentStatus == .done && note.sessionLink == link)

        let cleared = try await store.perform(
            .setStatus(id: created.id, baseRevision: done.revision, status: .some(nil), link: .some(nil)), requestID: UUID())
        note = try await savedNote(created.id, in: store)
        #expect(cleared.status == .saved && note.agentStatus == nil && note.sessionLink == nil && note.agentFlag == "label1")

        await #expect(throws: AgentWriteError.revisionConflict) {
            try await store.perform(.setStatus(id: created.id, baseRevision: started.revision, status: .some(.done), link: nil),
                                    requestID: UUID())
        }
    }

    @Test func logAppendUsesLatestRevisionAndReplaysOnlyOnce() async throws {
        let store = try workspace.open()
        let id = try await create("本文", in: store).id
        let start = try await store.perform(.setStatus(id: id, status: .working, link: "t3code://threads/1", log: "調査"),
                                            requestID: UUID())
        _ = try await store.save(text("編集"), for: id, basedOn: start.revision)
        let request = UUID()
        let append = AgentWrite.setStatus(id: id, appendLog: "OK")
        let saved = try await store.perform(append, requestID: request)
        #expect(try await store.perform(append, requestID: request) == saved)
        await #expect(throws: AgentWriteError.requestIDReused) {
            try await store.perform(.setStatus(id: id, log: "OK"), requestID: request)
        }
        let note = try await savedNote(id, in: store)
        #expect(note.body == text("編集") && note.agentLog == "調査\nOK")
        #expect(note.agentStatus == .working && note.sessionLink == "t3code://threads/1")
        let same = try await store.perform(.setStatus(id: id, log: "調査\nOK"), requestID: UUID())
        #expect(same.status == .unchanged && same.revision == saved.revision)
        _ = try await store.perform(.setStatus(id: id, link: "", log: ""), requestID: UUID())
        let cleared = try await savedNote(id, in: store)
        #expect(cleared.agentLog == nil && cleared.sessionLink == nil && cleared.agentStatus == .working)
    }

    @Test func logLimitIncludesUTF8AndSeparatorAndRejectsWholeChange() async throws {
        let store = try workspace.open()
        let id = try await create("本文", in: store).id
        let limit = String(repeating: "あ", count: 5461) + "a"
        let saved = try await store.perform(.setStatus(id: id, log: limit), requestID: UUID())
        for operation in [AgentWrite.setStatus(id: id, status: .done, appendLog: "a"),
                          .setStatus(id: id, log: limit + "a"), .setStatus(id: id, log: .some(nil), appendLog: "a")] {
            await #expect(throws: AgentWriteError.self) { try await store.perform(operation, requestID: UUID()) }
        }
        let note = try await savedNote(id, in: store)
        #expect(note.revision == saved.revision && note.agentLog == limit && note.agentStatus == nil)
    }

    @Test func setStatusRejectsAnEmptyOrMalformedRequest() async throws {
        let store = try workspace.open()
        let created = try await create("対応", in: store)
        for operation in [AgentWrite.setStatus(id: created.id, baseRevision: created.revision, status: nil, link: nil),
                          .setStatus(id: created.id, baseRevision: created.revision, status: nil, link: .some("not a url")),
                          .setStatus(id: created.id, baseRevision: created.revision, status: nil, link: .some("no-scheme"))] {
            await #expect(throws: AgentWriteError.self) { try await store.perform(operation, requestID: UUID()) }
        }
    }

    @Test func setMetadataIssuesARevisionOnlyWhenValuesChange() async throws {
        let store = try workspace.open()
        let created = try await create("キュー", in: store, folder: "仕事", agentFlag: "label1")
        let accepted = try await acceptSend(of: created.id, in: store)

        let unchanged = try await store.perform(
            .setMetadata(id: created.id, baseRevision: accepted.revision, isPinned: false, folder: "仕事", agentFlag: nil),
            requestID: UUID())
        #expect(unchanged.status == .unchanged && unchanged.revision == accepted.revision)
        #expect(try await store.pendingItems().isEmpty)

        let cleared = try await store.perform(
            .setMetadata(id: created.id, baseRevision: accepted.revision, isPinned: nil, folder: nil, agentFlag: .some(nil)),
            requestID: UUID(), at: date.addingTimeInterval(60))
        let note = try await savedNote(created.id, in: store)
        #expect(cleared.status == .saved && cleared.revision == note.revision && note.revision != accepted.revision)
        #expect(note.agentFlag == nil && note.folder == "仕事" && note.modifiedAt == accepted.modifiedAt && note.body == accepted.body)
        #expect(try await store.pendingItems() == [.note(created.id)])

        // 処理した版より後に別の版が保存されていれば、フラグの解除を拒否する
        await #expect(throws: AgentWriteError.revisionConflict) {
            try await store.perform(.setMetadata(id: created.id, baseRevision: accepted.revision, isPinned: nil, folder: nil,
                                                 agentFlag: .some(nil)), requestID: UUID())
        }
        await #expect(throws: AgentWriteError.self) {
            try await store.perform(.setMetadata(id: created.id, baseRevision: note.revision, isPinned: nil, folder: nil,
                                                 agentFlag: nil), requestID: UUID())
        }
        #expect(try await store.note(created.id) == note)
    }

    @Test func bodyLimitIsCheckedOnTheCombinedBody() async throws {
        let store = try workspace.open()
        let overhead = Body([.text("a")]).json().count - 1
        let limit = String(repeating: "a", count: Body.maxEncodedBytes - overhead)
        let created = try await create(limit, in: store)
        await #expect(throws: StoreError.self) { try await create(limit + "a", in: store) }
        await #expect(throws: StoreError.self) {
            try await store.perform(.append(id: created.id, baseRevision: created.revision, text: "a"), requestID: UUID())
        }
        await #expect(throws: StoreError.self) {
            try await store.perform(.update(id: created.id, baseRevision: created.revision, text: limit + "a"), requestID: UUID())
        }
        #expect(try await store.note(created.id)?.revision == created.revision)
        #expect(try await store.notes().count == 1)
    }

    @Test func resendReturnsTheRecordedResultAfterEditsAndRestart() async throws {
        let requestID = UUID()
        let operation = AgentWrite.create(text: "一度だけ", isPinned: false, folder: nil, agentFlag: nil)
        let first: AgentWriteResult
        let appendID = UUID()
        do {
            let store = try workspace.open()
            first = try await store.perform(operation, requestID: requestID)
            let append = AgentWrite.append(id: first.id, baseRevision: first.revision, text: "追記")
            let appended = try await store.perform(append, requestID: appendID)
            _ = try await store.save(text("その後の編集"), for: first.id, basedOn: appended.revision)
        }
        let store = try workspace.open()
        #expect(try await store.perform(operation, requestID: requestID) == first)
        // 省略した既定値と明示した既定値は同じ操作
        #expect(try await store.perform(.create(text: "一度だけ", isPinned: false, folder: nil, agentFlag: nil),
                                        requestID: requestID) == first)
        let replayed = try await store.perform(.append(id: first.id, baseRevision: first.revision, text: "追記"), requestID: appendID)
        #expect(replayed.status == .saved)
        #expect(try await store.notes().map(\.body) == [text("その後の編集")])

        await #expect(throws: AgentWriteError.requestIDReused) {
            try await store.perform(.create(text: "別の内容", isPinned: false, folder: nil, agentFlag: nil), requestID: requestID)
        }
        await #expect(throws: AgentWriteError.requestIDReused) {
            try await store.perform(.append(id: first.id, baseRevision: first.revision, text: "追記"), requestID: requestID)
        }
        #expect(try await store.notes().count == 1)
    }

    @Test func rejectedRequestsAreNotRecorded() async throws {
        let store = try workspace.open()
        let created = try await create("元", in: store)
        let requestID = UUID()
        let operation = AgentWrite.append(id: created.id, baseRevision: RevisionID(), text: "追記")
        await #expect(throws: AgentWriteError.revisionConflict) { try await store.perform(operation, requestID: requestID) }
        await #expect(throws: AgentWriteError.revisionConflict) { try await store.perform(operation, requestID: requestID) }
    }

    @Test func migratesAVersion2Store() async throws {
        let id = NoteID()
        try FileManager.default.createDirectory(at: workspace.directory, withIntermediateDirectories: true)
        do {
            let db = try Database(path: workspace.database.path)
            try db.execute(migrations[0] + migrations[1] + " PRAGMA user_version = 2;")
            try db.run("INSERT INTO note (id, body, search_text, revision, created_at, modified_at) VALUES (?, ?, '', ?, 0, 0)",
                       [.text(id.description), .text(String(decoding: Body.empty.json(), as: UTF8.self)),
                        .text(RevisionID().description)])
        }
        let store = try workspace.open()
        let note = try await savedNote(id, in: store)
        let result = try await store.perform(.append(id: id, baseRevision: note.revision, text: "移行後"), requestID: UUID())
        #expect(try await store.note(id)?.revision == result.revision)
    }

    @Test func metadataOnlyChangeMergesDeterministicallyWithoutCreatingConflictCopy() async throws {
        let store = try workspace.open()
        let created = try await create("同じ本文", in: store, agentFlag: "label1")
        let accepted = try await acceptSend(of: created.id, in: store)
        // ローカルはピン留めを追加し、サーバーは別ラベルへ更新（同じ本文・直交するメタデータ変更）
        _ = try await store.perform(.setMetadata(id: created.id, baseRevision: accepted.revision, isPinned: true, folder: nil,
                                                 agentFlag: nil), requestID: UUID())
        let server = Note(id: accepted.id, body: accepted.body, revision: RevisionID(), createdAt: accepted.createdAt,
                          modifiedAt: accepted.modifiedAt, isPinned: false, agentFlag: "label2")
        #expect(try await store.applyServer(server, systemFields: systemFields) == .merged)
        #expect(try await store.notes().count == 1)
        let merged = try await savedNote(created.id, in: store)
        #expect(merged.isPinned == true && merged.agentFlag == "label2")
    }

    // 作り物のトークン。秘密検出に掛からないよう、実行時に連結して組み立てる
    private var fakeToken: String { "gh" + "p_" + String(repeating: "aB3dE", count: 8) }

    @Test func updateAndAppendRestorePlaceholdersToTheOriginalSecret() async throws {
        let store = try workspace.open()
        let created = try await create("鍵 \(fakeToken) です", in: store)
        let placeholder = SecretRedactor.placeholder(1)

        let updated = try await store.perform(
            .update(id: created.id, baseRevision: created.revision, text: "新しい鍵 \(placeholder)"), requestID: UUID())
        #expect(updated.status == .saved)
        #expect(try await savedNote(created.id, in: store).body == text("新しい鍵 \(fakeToken)"))

        let appended = try await store.perform(
            .append(id: created.id, baseRevision: updated.revision, text: " 再掲 \(placeholder)"), requestID: UUID())
        #expect(try await savedNote(created.id, in: store).body == text("新しい鍵 \(fakeToken) 再掲 \(fakeToken)"))

        // 伏せ字を消した更新は、その値の削除になる
        _ = try await store.perform(.update(id: created.id, baseRevision: appended.revision, text: "鍵なし"), requestID: UUID())
        #expect(try await savedNote(created.id, in: store).body == text("鍵なし"))
    }

    @Test func placeholdersWithStaleRevisionAreRejectedWithoutConflictCopy() async throws {
        let store = try workspace.open()
        let created = try await create("鍵 \(fakeToken)", in: store)
        let next = try await store.perform(.update(id: created.id, baseRevision: created.revision, text: "鍵 \(SecretRedactor.placeholder(1)) 2"),
                                           requestID: UUID())
        for operation: AgentWrite in [.update(id: created.id, baseRevision: created.revision, text: SecretRedactor.placeholder(1)),
                                      .append(id: created.id, baseRevision: created.revision, text: SecretRedactor.placeholder(1))] {
            await #expect(throws: AgentWriteError.revisionConflict) { try await store.perform(operation, requestID: UUID()) }
        }
        #expect(try await store.notes().count == 1)
        #expect(try await savedNote(created.id, in: store).revision == next.revision)
    }

    @Test func unknownPlaceholderNumberAndPlaceholderInCreateAreInvalidArguments() async throws {
        let store = try workspace.open()
        let created = try await create("鍵 \(fakeToken)", in: store)
        let unknown = SecretRedactor.placeholder(2)
        for operation: AgentWrite in [.update(id: created.id, baseRevision: created.revision, text: unknown),
                                      .append(id: created.id, baseRevision: created.revision, text: unknown),
                                      .create(text: unknown, isPinned: false, folder: nil, agentFlag: nil)] {
            await #expect(throws: AgentWriteError.self) { try await store.perform(operation, requestID: UUID()) }
            do { _ = try await store.perform(operation, requestID: UUID()) } catch let error as AgentWriteError {
                guard case .invalidArgument = error else { Issue.record("invalidArgument ではない: \(error)"); continue }
            }
        }
        #expect(try await store.notes().count == 1)
        #expect(try await savedNote(created.id, in: store).body == text("鍵 \(fakeToken)"))
    }
}

extension AgentWriteTests {
    @Test func resendOfCreateConfirmedBeforeThePlaceholderCheckReturnsTheRecordedResult() async throws {
        let store = try workspace.open()
        let created = try await create("伏せ字の記法の説明", in: store)
        let operation = AgentWrite.create(text: "記法の例 \(SecretRedactor.placeholder(1))", isPinned: false, folder: nil, agentFlag: nil)
        let requestID = UUID()
        try await store.recordConfirmedRequest(requestID, of: operation, result: created)

        #expect(try await store.perform(operation, requestID: requestID) == created)
        #expect(try await store.notes().count == 1)
    }
}

private extension NoteStore {
    /// 伏せ字の検査が無かった版で確定した要求の記録を再現する
    func recordConfirmedRequest(_ requestID: UUID, of operation: AgentWrite, result: AgentWriteResult) throws {
        try database.run("""
            INSERT INTO agent_request (request_id, digest, status, note_id, revision, conflict_of)
            VALUES (?, ?, ?, ?, ?, NULL)
            """, [.text(requestID.uuidString.lowercased()), .blob(operation.digest), .text(result.status.rawValue),
                  .text(result.id.description), .text(result.revision.description)])
    }
}
