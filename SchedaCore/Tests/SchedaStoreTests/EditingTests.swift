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
            try await store.save(SampleNote.body, for: id, at: date)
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
        try await store.save(text("買う物"), for: id, at: date)
        try await acceptSend(of: id, in: store)
        let before = try await savedNote(id, in: store)

        try await store.save(text("買う物"), for: id, at: date.addingTimeInterval(30))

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
            try await store.save(SampleNote.body, for: id)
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
        try await store.save(text("京都で抹茶を買う\nＷｉＦｉの設定とｶﾞｲﾄﾞ"), for: kyoto, at: date)
        try await store.save(Body([.text("旅の予定 "), .link(text: "宿", url: URL(string: "https://example.com/WiFi")!)]),
                             for: trip, at: date.addingTimeInterval(1))
        try await store.save(text("京都の古いメモ wifi"), for: removed, at: date.addingTimeInterval(2))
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
        try await store.save(text("短い本文"), for: saved, at: date)
        try await acceptSend(of: saved, in: store)
        let before = try await savedNote(saved, in: store)
        let large = text(String(repeating: "a", count: Body.maxEncodedBytes))

        for id in [saved, new] {
            let error = await #expect(throws: StoreError.self) { try await store.save(large, for: id) }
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
