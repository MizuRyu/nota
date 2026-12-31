import Foundation
import NotaFixtures
import NotaModel
@testable import NotaStore
import Testing

struct SyncStateTests {
    let workspace = Workspace()

    @Test("T21 受信した添付のファイルが blobs/ に複製され、ハッシュが一致しないファイルは拒否されて行もファイルも残らない")
    func receiveAttachment() async throws {
        let store = try workspace.open()
        let received = Workspace()
        try FileManager.default.createDirectory(at: received.directory, withIntermediateDirectories: true)
        let file = received.directory.appending(path: "asset")
        try SampleNote.image.write(to: file)

        let attachment = NotaModel.Attachment(id: AttachmentID(contentOf: SampleNote.image), typeIdentifier: SampleNote.imageTypeIdentifier)
        try await store.applyServer(attachment, file: file, systemFields: systemFields)
        let blob = store.attachmentFile(attachment.id)
        #expect(blob?.deletingLastPathComponent().lastPathComponent == "blobs")
        #expect(blob.flatMap { try? Data(contentsOf: $0) } == SampleNote.image)
        #expect(try await store.attachment(attachment.id) == attachment)
        #expect(try await store.pendingItems().isEmpty)

        let mismatched = NotaModel.Attachment(id: AttachmentID(contentOf: Data("別の画像".utf8)), typeIdentifier: "public.png")
        let error = await #expect(throws: StoreError.self) {
            try await store.applyServer(mismatched, file: file, systemFields: systemFields)
        }
        guard case .attachmentHashMismatch? = error else {
            Issue.record("attachmentHashMismatch にならない: \(String(describing: error))")
            return
        }
        #expect(try await store.attachment(mismatched.id) == nil)
        #expect(store.attachmentFile(mismatched.id) == nil)
        #expect(try workspace.contents(of: "blobs") == [attachment.id.description])
        #expect(try workspace.contents(of: "tmp").isEmpty)
    }

    @Test("T22 forgetServerVersions の後に、対象が送信待ちになり、システムフィールドが nil になる")
    func forget() async throws {
        let store = try workspace.open()
        let id = NoteID()
        let image = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
        let unused = try await store.importAttachment(Data("参照されない".utf8), typeIdentifier: "public.data")
        _ = try await store.save(SampleNote.body, for: id, basedOn: nil, at: date)
        guard case .attachment(let attachment, let file, _)? = try await store.beginSend(.attachment(image.id)) else {
            Issue.record("添付が送信待ちでない")
            return
        }
        try await store.applyServer(attachment, file: file, systemFields: systemFields)
        try await acceptSend(of: id, in: store)
        #expect(try await store.pendingItems().isEmpty)

        try await store.forgetServerVersions(of: [.note(id)])
        #expect(try await store.pendingItems() == [.note(id)])
        guard case .note(_, let noteFields)? = try await store.beginSend(.note(id)) else {
            Issue.record("メモが送信待ちでない")
            return
        }
        #expect(noteFields == nil)

        try await store.forgetServerVersions(of: nil)
        // どのメモも参照していない添付は、全件の消去でも送信待ちにならない
        #expect(try await store.pendingItems() == [.attachment(image.id), .note(id)])
        #expect(try await store.beginSend(.attachment(unused.id)) == nil)
        guard case .attachment(_, _, let attachmentFields)? = try await store.beginSend(.attachment(image.id)) else {
            Issue.record("添付が送信待ちでない")
            return
        }
        #expect(attachmentFields == nil)
    }

    @Test("T23 markUnreadable のメモは pendingItems と beginSend から除外され、applyServer の成功で復帰する")
    func unreadable() async throws {
        let store = try workspace.open()
        let id = NoteID()
        _ = try await store.save(text("分岐の元"), for: id, basedOn: nil, at: date)
        let base = try await acceptSend(of: id, in: store)
        _ = try await store.save(text("端末の編集"), for: id, basedOn: base.revision, at: date.addingTimeInterval(10))

        try await store.markUnreadable(id)
        #expect(try await store.pendingItems().isEmpty)
        #expect(try await store.beginSend(.note(id)) == nil)

        #expect(try await store.applyServer(base, systemFields: systemFields) == .keptLocal)
        #expect(try await store.pendingItems() == [.note(id)])
        #expect(try await store.beginSend(.note(id)) != nil)
    }

    @Test("T24 エンジンの状態が往復し、nil の設定で消去され、古い本文の版で保存した状態は nil になる")
    func engineState() async throws {
        let state = Data("engine-state".utf8)
        do {
            let store = try workspace.open()
            #expect(try await store.engineState() == nil)
            try await store.setEngineState(state)
            #expect(try await store.engineState() == state)
        }
        do {
            let store = try workspace.open()
            #expect(try await store.engineState() == state)
            try await store.setEngineState(nil)
            #expect(try await store.engineState() == nil)
            try await store.setEngineState(state)
        }
        try Database(path: workspace.database.path).run(
            "UPDATE meta SET value = ? WHERE key = 'engine_state_format'",
            [.blob(Data(String(Body.formatVersion - 1).utf8))]
        )
        let store = try workspace.open()
        #expect(try await store.engineState() == nil)
    }

    @Test("T46 同期は最初に照合したアカウントだけを受理し、開き直したストアも同じアカウントだけを受理する")
    func syncAccount() async throws {
        do {
            let store = try workspace.open()
            #expect(try await store.admitSyncAccount("_first"))
            #expect(try await !store.admitSyncAccount("_other"))
            #expect(try await store.admitSyncAccount("_first"))
        }
        let store = try workspace.open()
        #expect(try await !store.admitSyncAccount("_other"))
        #expect(try await store.admitSyncAccount("_first"))
    }

    @Test("T47 アカウントを保存していないのに受理済みの record があるストアは、どのアカウントも受理しない")
    func carriedStore() async throws {
        let store = try workspace.open()
        let id = NoteID()
        _ = try await store.save(text("持ち込んだメモ"), for: id, basedOn: nil, at: date)
        try await acceptSend(of: id, in: store)

        #expect(try await !store.admitSyncAccount("_first"))
        #expect(try await !store.admitSyncAccount("_other"))
    }

    @Test("T48 アカウントを保存していないストアは、システムフィールドを消去した後のサーバーの版、結果が未確定の送信、エンジンの状態のどれかがあれば、どのアカウントも受理しない")
    func carriedStoreWithoutSystemFields() async throws {
        let forgotten = Workspace(), sending = Workspace(), engine = Workspace()
        do {
            let store = try forgotten.open()
            let id = NoteID()
            _ = try await store.save(text("受理済みのメモ"), for: id, basedOn: nil, at: date)
            let accepted = try await acceptSend(of: id, in: store)
            _ = try await store.save(text("未送信の編集"), for: id, basedOn: accepted.revision, at: date)
            try await store.forgetServerVersions(of: nil)
        }
        do {
            let store = try sending.open()
            let id = NoteID()
            _ = try await store.save(text("送信中のメモ"), for: id, basedOn: nil, at: date)
            #expect(try await store.beginSend(.note(id)) != nil)
        }
        try await engine.open().setEngineState(Data("engine-state".utf8))

        for workspace in [forgotten, sending, engine] {
            #expect(try await !workspace.open().admitSyncAccount("_other"))
        }
    }

    @Test func migrateAndEditMetadata() async throws {
        let id = NoteID()
        try FileManager.default.createDirectory(at: workspace.directory, withIntermediateDirectories: true)
        let revision = RevisionID()
        do {
            let db = try Database(path: workspace.database.path)
            try db.execute(migrations[0] + " PRAGMA user_version = 1;")
            try db.run("INSERT INTO note (id, body, search_text, revision, created_at, modified_at) VALUES (?, ?, '', ?, 0, 0)",
                       [.text(id.description), .text(String(decoding: Body.empty.json(), as: UTF8.self)), .text(revision.description)])
        }
        let store = try workspace.open()
        let migrated = try await savedNote(id, in: store)
        #expect(migrated.revision == revision && migrated.body == .empty)
        #expect(!migrated.isPinned && migrated.folder == nil && migrated.agentFlag == nil
                && migrated.agentStatus == nil && migrated.sessionLink == nil && migrated.agentLog == nil)
        try await store.updateMetadata(for: id, isPinned: true, folder: "仕事", agentFlag: "memo-night", at: date)
        let sent = try await acceptSend(of: id, in: store)
        #expect(sent.revision != revision && sent.modifiedAt == migrated.modifiedAt)
        _ = try await store.save(text("編集"), for: id, basedOn: sent.revision)
        let edited = try await savedNote(id, in: workspace.open())
        #expect(edited.isPinned && edited.folder == "仕事" && edited.agentFlag == "memo-night")
        try await store.updateMetadata(for: id, agentStatus: .some(.working), sessionLink: .some("https://example.com/s/1"), agentLog: "記録")
        _ = try await store.save(text("再編集"), for: id, basedOn: savedNote(id, in: store).revision)
        let kept = try await savedNote(id, in: store)
        #expect(kept.agentStatus == .working && kept.sessionLink == "https://example.com/s/1")
        #expect(kept.agentLog == "記録")
        guard case .forked(let copy) = try await store.save(text("別の編集"), for: id, basedOn: edited.revision) else {
            Issue.record("古い版の編集が複製されない")
            return
        }
        #expect(try await savedNote(copy, in: store).agentLog == "記録")
        try await store.updateMetadata(for: id, folder: .some(nil), agentFlag: .some(nil))
        let cleared = try await savedNote(id, in: store)
        #expect(cleared.isPinned && cleared.folder == nil && cleared.agentFlag == nil)
    }

    @Test("T25 新規のディレクトリでスキーマが作成され、新しい user_version のファイルは拒否されて変更されない")
    func schema() throws {
        _ = try workspace.open()
        do {
            let database = try Database(path: workspace.database.path)
            #expect(try database.rows("PRAGMA user_version").first?.first?.integer == 7)
            let tables = try database.rows("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
            #expect(tables.compactMap(\.first?.text) == ["agent_request", "attachment", "meta", "note", "sent_revision", "sync_record"])
            try database.execute("PRAGMA user_version = 8")
        }
        let before = try Data(contentsOf: workspace.database)

        let error = #expect(throws: StoreError.self) { try workspace.open() }
        guard case .newerSchema(found: 8)? = error else {
            Issue.record("newerSchema にならない: \(String(describing: error))")
            return
        }
        #expect(try Data(contentsOf: workspace.database) == before)
    }

    @Test("旧スキーマ（user_version = 6）から移行した同期済みメモの初回編集でも base_snapshot が補完され直交マージできる")
    func migratesVersion6AndCapturesBaseSnapshotOnFirstEdit() async throws {
        let id = NoteID()
        let baseRev = RevisionID()
        try FileManager.default.createDirectory(at: workspace.directory, withIntermediateDirectories: true)
        do {
            let db = try Database(path: workspace.database.path)
            try db.execute(migrations[0..<6].joined(separator: "\n") + " PRAGMA user_version = 6;")
            try db.run("INSERT INTO note (id, body, search_text, revision, created_at, modified_at) VALUES (?, ?, '', ?, 0, 0)",
                       [.text(id.description), .text(String(decoding: text("移行前の本文").json(), as: UTF8.self)),
                        .text(baseRev.description)])
            try db.run("INSERT INTO sync_record (record_name, kind, pending, server_revision) VALUES (?, 0, 0, ?)",
                       [.text(id.description), .text(baseRev.description)])
        }
        let store = try workspace.open()
        // 移行後にローカルで本文だけ編集し、サーバー側がメタデータだけ変更した版を受信する
        _ = try await store.save(text("移行後の本文"), for: id, basedOn: baseRev, at: date)
        let serverMetaOnly = Note(id: id, body: text("移行前の本文"), revision: RevisionID(),
                                  createdAt: Date(timeIntervalSince1970: 0), modifiedAt: Date(timeIntervalSince1970: 0),
                                  isPinned: true, agentStatus: .working)
        #expect(try await store.applyServer(serverMetaOnly, systemFields: systemFields) == .merged)
        let merged = try await savedNote(id, in: store)
        #expect(merged.body == text("移行後の本文") && merged.isPinned && merged.agentStatus == .working)
        #expect(try await store.notes().count == 1)
    }

    @Test("旧い DB に parent_id 列と索引が追加され、既存の行は parent_id が NULL のまま読める")
    func migratesParentID() async throws {
        let id = NoteID()
        try FileManager.default.createDirectory(at: workspace.directory, withIntermediateDirectories: true)
        do {
            let db = try Database(path: workspace.database.path)
            try db.execute(migrations[0] + migrations[1] + migrations[2] + " PRAGMA user_version = 3;")
            try db.run("INSERT INTO note (id, body, search_text, revision, created_at, modified_at) VALUES (?, ?, '', ?, 0, 0)",
                       [.text(id.description), .text(String(decoding: Body.empty.json(), as: UTF8.self)),
                        .text(RevisionID().description)])
        }
        let store = try workspace.open()
        #expect(try await savedNote(id, in: store).parentID == nil)
        let db = try Database(path: workspace.database.path)
        #expect(try db.rows("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'note_parent_id'").count == 1)
    }

    @Test("親を付けて作成したメモは、取得でも親の ID を持ち、以後の保存で親は変わらない")
    func createsWithParent() async throws {
        let store = try workspace.open()
        let parent = NoteID(), id = NoteID(), other = NoteID()
        _ = try await store.save(text("切り出し"), for: id, basedOn: nil, parentID: parent, at: date)
        let created = try await savedNote(id, in: store)
        #expect(created.parentID == parent)
        _ = try await store.save(text("編集"), for: id, basedOn: created.revision, parentID: other, at: date)
        #expect(try await savedNote(id, in: workspace.open()).parentID == parent)
    }
}
