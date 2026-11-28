import Foundation
import SchedaFixtures
import SchedaModel
import SchedaStore
import Testing

struct EditingTests {
    let workspace = Workspace()

    @Test("T08 見本のメモを保存し、ストアを開き直した後に同じ Note を取得できる")
    func reopen() async throws {
        let id = NoteID()
        let saved: Note
        let attachment: SchedaModel.Attachment
        do {
            let store = try workspace.open()
            attachment = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
            _ = try await store.save(SampleNote.body, for: id, basedOn: nil, at: date)
            saved = try await savedNote(id, in: store)
        }
        let store = try workspace.open()
        #expect(try await store.note(id) == saved)
        #expect(saved.body == SampleNote.body)
        #expect(saved.createdAt == saved.modifiedAt)
        #expect(try await store.attachment(attachment.id) == attachment)
        #expect(store.attachmentFile(attachment.id).flatMap { try? Data(contentsOf: $0) } == SampleNote.image)
    }

    @Test("T09 同一の本文の save は版も modifiedAt も送信待ちも変更しない")
    func identicalSave() async throws {
        let store = try workspace.open()
        let id = NoteID()
        _ = try await store.save(text("買う物"), for: id, basedOn: nil, at: date)
        try await acceptSend(of: id, in: store)
        let before = try await savedNote(id, in: store)

        let saved = try await store.save(text("買う物"), for: id, basedOn: before.revision, at: date.addingTimeInterval(30))

        #expect(saved == .unchanged(before.revision))
        #expect(try await store.note(id) == before)
        #expect(try await store.pendingItems().isEmpty)
    }

    @Test("T10 save の直後にストアを破棄して開き直すと、メモと未受理の添付が pendingItems() に含まれ、添付が先に並ぶ")
    func pendingSurvivesRestart() async throws {
        let id = NoteID()
        let attachment: SchedaModel.Attachment
        do {
            let store = try workspace.open()
            attachment = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
            #expect(try await store.pendingItems().isEmpty)
            _ = try await store.save(SampleNote.body, for: id, basedOn: nil)
        }
        let store = try workspace.open()
        #expect(try await store.pendingItems() == [.attachment(attachment.id), .note(id)])
    }

    @Test("T11 同じ画像の 2 回の取り込みは同じ ID を返し、blob は 1 個である")
    func duplicateImport() async throws {
        let store = try workspace.open()
        let first = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
        let second = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)

        #expect(first == second)
        #expect(try workspace.contents(of: "blobs") == [first.id.description])
        #expect(try workspace.contents(of: "tmp").isEmpty)
    }

    @Test("T12 2 文字の日本語、大文字と小文字、全角と半角の検索語が一致し、削除済みのメモは一致しない")
    func search() async throws {
        let store = try workspace.open()
        let kyoto = NoteID(), trip = NoteID(), removed = NoteID()
        _ = try await store.save(text("京都で抹茶を買う\nＷｉＦｉの設定とｶﾞｲﾄﾞ"), for: kyoto, basedOn: nil, at: date)
        _ = try await store.save(Body([.text("旅の予定 "), .link(text: "宿", url: URL(string: "https://example.com/WiFi")!)]),
                                 for: trip, basedOn: nil, at: date.addingTimeInterval(1))
        _ = try await store.save(text("京都の古いメモ wifi"), for: removed, basedOn: nil, at: date.addingTimeInterval(2))
        try await store.delete(removed)

        func ids(_ query: String) async throws -> [NoteID] { try await store.notes(matching: query).map(\.id) }
        #expect(try await ids("京都") == [kyoto])
        #expect(try await ids("wifi") == [trip, kyoto])
        #expect(try await ids("ＷＩＦＩ") == [trip, kyoto])
        #expect(try await ids("ガイド") == [kyoto])
        #expect(try await ids("抹茶　京都") == [kyoto])
        #expect(try await ids("京都 宿").isEmpty)
        #expect(try await ids("") == [trip, kyoto])
    }

    @Test("T26 上限を超える本文の save は bodyTooLarge になり、何も書き込まれない")
    func tooLarge() async throws {
        let store = try workspace.open()
        let saved = NoteID(), new = NoteID()
        _ = try await store.save(text("短い本文"), for: saved, basedOn: nil, at: date)
        try await acceptSend(of: saved, in: store)
        let before = try await savedNote(saved, in: store)
        let large = text(String(repeating: "a", count: Body.maxEncodedBytes))

        for (id, revision) in [(saved, before.revision), (new, nil)] {
            let error = await #expect(throws: StoreError.self) { try await store.save(large, for: id, basedOn: revision) }
            guard case .bodyTooLarge? = error else {
                Issue.record("bodyTooLarge にならない: \(String(describing: error))")
                return
            }
        }
        #expect(try await store.note(saved) == before)
        #expect(try await store.note(new) == nil)
        #expect(try await store.pendingItems().isEmpty)
    }
}

/// 編集画面は読み込んだ時点の版を save に渡す。読み込んだ後に同期が別の版を適用した場合の保存を検証する
struct StaleEditTests {
    let workspace = Workspace()
    let id = NoteID()

    /// サーバーが受理した版を編集画面が読み込み、その後に他の端末の版が適用された状態
    private func serverEditAfterLoad(_ string: String, deleted: Bool = false,
                                     in store: NoteStore) async throws -> (loaded: Note, server: Note) {
        _ = try await store.save(text("分岐の元"), for: id, basedOn: nil, at: date)
        let loaded = try await acceptSend(of: id, in: store)
        let server = serverEdit(of: loaded, string, deleted: deleted)
        #expect(try await store.applyServer(server, systemFields: systemFields) == .tookServer)
        return (loaded, server)
    }

    @Test("T41 行の無いメモの save は、メモを作成して送信待ちにし、作成した版を返す")
    func create() async throws {
        let store = try workspace.open()

        let saved = try await store.save(text("新しいメモ"), for: id, basedOn: nil, at: date)

        let note = try await savedNote(id, in: store)
        #expect(saved == .saved(note.revision))
        #expect(note.body == text("新しいメモ"))
        #expect(note.conflict == nil)
        #expect(try await store.pendingItems() == [.note(id)])
    }

    @Test("T42 読み込んだ時点の版が行の版と等しい save は、本文を置換して新しい版を返す")
    func replace() async throws {
        let store = try workspace.open()
        _ = try await store.save(text("分岐の元"), for: id, basedOn: nil, at: date)
        let loaded = try await acceptSend(of: id, in: store)

        let saved = try await store.save(text("端末の編集"), for: id, basedOn: loaded.revision, at: date.addingTimeInterval(10))

        let note = try await savedNote(id, in: store)
        #expect(saved == .saved(note.revision))
        #expect(note.revision != loaded.revision)
        #expect(note.body == text("端末の編集"))
        #expect(try await store.notes().count == 1)
        #expect(try await store.pendingItems() == [.note(id)])
    }

    @Test("T43 読み込んだ後に別の版が保存された save は、元の行を変更せず、本文を送信待ちの衝突の複製にする")
    func fork() async throws {
        let store = try workspace.open()
        let (loaded, server) = try await serverEditAfterLoad("他の端末の編集", in: store)

        let saved = try await store.save(text("端末の編集"), for: id, basedOn: loaded.revision, at: date.addingTimeInterval(10))

        #expect(try await store.note(id) == server)
        guard case .forked(let copyID) = saved else {
            Issue.record("複製にならない: \(saved)")
            return
        }
        let copy = try await savedNote(copyID, in: store)
        #expect(copyID == conflictCopyID(of: id, localRevision: copy.revision))
        #expect(copy.body == text("端末の編集"))
        #expect(copy.deletedAt == nil)
        #expect(copy.conflict == ConflictOrigin(originalID: id, baseRevision: loaded.revision,
                                                serverRevision: server.revision, localRevision: copy.revision))
        #expect(try await store.pendingItems() == [.note(copyID)])

        // 新規として保存した ID に行が既にある場合も、行の版と異なるので複製にする
        guard case .forked(let another) = try await store.save(text("新規の本文"), for: id, basedOn: nil) else {
            Issue.record("新規の版の保存が複製にならない")
            return
        }
        #expect(try await store.note(another)?.conflict?.baseRevision == nil)
        #expect(try await store.note(id) == server)
    }

    @Test("T44 読み込んだ時点の版が行の版と異なっても、本文が等しい save は何も変更せず、行の版を返す")
    func unchangedAfterServerEdit() async throws {
        let store = try workspace.open()
        let (loaded, server) = try await serverEditAfterLoad("他の端末の編集", in: store)

        let saved = try await store.save(text("他の端末の編集"), for: id, basedOn: loaded.revision, at: date.addingTimeInterval(10))

        #expect(saved == .unchanged(server.revision))
        #expect(try await store.note(id) == server)
        #expect(try await store.notes().count == 1)
        #expect(try await store.pendingItems().isEmpty)
    }

    @Test("T45 削除済みの行への save は、版が等しければメモを復活させ、異なれば削除済みの行を変更せずに複製にする")
    func deletedRow() async throws {
        let store = try workspace.open()

        // 端末で削除した版を読み込んだ編集画面の保存
        let revived = NoteID()
        _ = try await store.save(text("削除したメモ"), for: revived, basedOn: nil, at: date)
        try await store.delete(revived)
        let deleted = try await savedNote(revived, in: store)
        let saved = try await store.save(text("削除したメモ"), for: revived, basedOn: deleted.revision, at: date.addingTimeInterval(10))
        let note = try await savedNote(revived, in: store)
        #expect(saved == .saved(note.revision))
        #expect(note.deletedAt == nil)

        // 他の端末の削除の前の版を読み込んだ編集画面の保存。編集が削除より優先するので、本文が等しくても複製にする
        let (loaded, server) = try await serverEditAfterLoad("分岐の元", deleted: true, in: store)
        guard case .forked(let copyID) = try await store.save(text("分岐の元"), for: id, basedOn: loaded.revision,
                                                              at: date.addingTimeInterval(10)) else {
            Issue.record("削除済みの行への保存が複製にならない")
            return
        }
        #expect(try await store.note(id) == server)
        #expect(try await store.note(copyID)?.body == text("分岐の元"))
        #expect(Set(try await store.notes().map(\.id)) == [revived, copyID])
    }
}
