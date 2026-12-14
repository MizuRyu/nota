import Foundation
import NotaModel
import NotaStore
import Testing

struct ConflictTests {
    let workspace = Workspace()
    let id = NoteID()

    /// サーバーが受理した版を分岐の元にして、端末で未送信の編集をした状態
    func editedAfterSync(_ store: NoteStore) async throws -> (base: Note, local: Note) {
        _ = try await store.save(text("分岐の元"), for: id, basedOn: nil, at: date)
        let base = try await acceptSend(of: id, in: store)
        _ = try await store.save(text("端末の編集"), for: id, basedOn: base.revision, at: date.addingTimeInterval(10))
        return (base, try await savedNote(id, in: store))
    }

    @Test("T13 未送信の変更が無いメモは、サーバーの版で上書きされる")
    func noPendingChange() async throws {
        let store = try workspace.open()
        _ = try await store.save(text("端末"), for: id, basedOn: nil, at: date)
        let accepted = try await acceptSend(of: id, in: store)
        let server = serverEdit(of: accepted, "サーバーの編集")

        #expect(try await store.applyServer(server, systemFields: systemFields) == .tookServer)
        #expect(try await store.note(id) == server)
        #expect(try await store.pendingItems().isEmpty)
    }

    @Test("T14 未送信の編集と内容が異なるサーバーの版で、元の ID がサーバーの版、複製が端末内の版になり、複製だけが送信待ちになる")
    func keepBoth() async throws {
        let store = try workspace.open()
        let (base, local) = try await editedAfterSync(store)
        let server = serverEdit(of: base, "サーバーの編集")
        let copyID = conflictCopyID(of: id, localRevision: local.revision)

        #expect(try await store.applyServer(server, systemFields: systemFields) == .keptBoth(copy: copyID))
        #expect(try await store.note(id) == server)
        let copy = try await savedNote(copyID, in: store)
        #expect(copy.body == local.body)
        #expect(copy.revision == local.revision)
        #expect(copy.createdAt == local.createdAt)
        #expect(copy.modifiedAt == local.modifiedAt)
        #expect(copy.conflict == ConflictOrigin(originalID: id, baseRevision: base.revision,
                                                serverRevision: server.revision, localRevision: local.revision))
        #expect(try await store.pendingItems() == [.note(copyID)])
    }

    @Test("リモート由来のメモは parent_id を保存する")
    func serverNoteKeepsParent() async throws {
        let store = try workspace.open()
        let parent = NoteID()
        let server = Note(id: id, body: text("サーバー"), revision: RevisionID(), createdAt: date, modifiedAt: date,
                          parentID: parent)
        #expect(try await store.applyServer(server, systemFields: systemFields) == .tookServer)
        #expect(try await store.note(id)?.parentID == parent)
    }

    @Test("衝突の複製は、元のメモの parent_id を引き継ぐ")
    func copyKeepsParent() async throws {
        let store = try workspace.open()
        let parent = NoteID()
        _ = try await store.save(text("分岐の元"), for: id, basedOn: nil, parentID: parent, at: date)
        let base = try await acceptSend(of: id, in: store)
        _ = try await store.save(text("端末の編集"), for: id, basedOn: base.revision, at: date.addingTimeInterval(10))
        let server = Note(id: id, body: text("サーバーの編集"), revision: RevisionID(), createdAt: base.createdAt,
                          modifiedAt: base.modifiedAt.addingTimeInterval(60), parentID: parent)
        guard case .keptBoth(let copyID) = try await store.applyServer(server, systemFields: systemFields) else {
            Issue.record("複製が作成されない")
            return
        }
        #expect(try await savedNote(copyID, in: store).parentID == parent)
        // 見ていない版に基づく保存の分岐（forked）でも同じ
        let forked = try await store.save(text("別の編集"), for: id, basedOn: RevisionID(), at: date.addingTimeInterval(20))
        guard case .forked(let forkID) = forked else { Issue.record("forked にならない: \(forked)"); return }
        #expect(try await savedNote(forkID, in: store).parentID == parent)
    }

    @Test("T49 keepBoth が端末の版を複製に移した後に、元の ID と端末の版で save すると、既存の複製に保存して redirected を返し、メモは 2 件のままである")
    func saveAfterKeepBoth() async throws {
        let store = try workspace.open()
        let (base, local) = try await editedAfterSync(store)
        let server = serverEdit(of: base, "サーバーの編集")
        let copyID = conflictCopyID(of: id, localRevision: local.revision)
        #expect(try await store.applyServer(server, systemFields: systemFields) == .keptBoth(copy: copyID))

        // 複製と同じ本文は、複製を変更しない
        #expect(try await store.save(local.body, for: id, basedOn: local.revision) == .redirected(copyID, local.revision))
        let saved = try await store.save(text("端末の編集の続き"), for: id, basedOn: local.revision,
                                         at: date.addingTimeInterval(20))

        let copy = try await savedNote(copyID, in: store)
        #expect(saved == .redirected(copyID, copy.revision))
        #expect(copy.revision != local.revision)
        #expect(copy.body == text("端末の編集の続き"))
        #expect(copy.conflict == ConflictOrigin(originalID: id, baseRevision: base.revision,
                                                serverRevision: server.revision, localRevision: local.revision))
        #expect(try await store.note(id) == server)
        #expect(try await store.notes().count == 2)
        #expect(try await store.pendingItems() == [.note(copyID)])

        // 複製の版が進んだ後に同じ端末の版から保存した本文は、複製を置換せずに別の複製にする
        guard case .forked(let another) = try await store.save(text("古い版からの編集"), for: id, basedOn: local.revision)
        else {
            Issue.record("複製の版が進んだ後の保存が別の複製にならない")
            return
        }
        #expect(another != copyID)
        #expect(try await store.note(copyID) == copy)
    }

    @Test("T15 同じサーバーの版を 2 回適用しても、メモと送信待ちの件数が変化しない。ストアを開き直した後も同じである")
    func repeatedApply() async throws {
        let server: Note
        do {
            let store = try workspace.open()
            let (base, _) = try await editedAfterSync(store)
            server = serverEdit(of: base, "サーバーの編集")
            _ = try await store.applyServer(server, systemFields: systemFields)
            #expect(try await store.notes().count == 2)
            #expect(try await store.pendingItems().count == 1)
            _ = try await store.applyServer(server, systemFields: systemFields)
            #expect(try await store.notes().count == 2)
            #expect(try await store.pendingItems().count == 1)
        }
        let store = try workspace.open()
        _ = try await store.applyServer(server, systemFields: systemFields)
        #expect(try await store.notes().count == 2)
        #expect(try await store.pendingItems().count == 1)
    }

    @Test("T16 複製を編集した後に同じ衝突を再度処理しても、複製の本文が残る")
    func editedCopySurvivesReprocessing() async throws {
        let backup = Workspace()
        do {
            let store = try workspace.open()
            _ = try await store.save(text("端末の編集"), for: id, basedOn: nil, at: date)
        }
        try FileManager.default.copyItem(at: workspace.directory, to: backup.directory)

        let server = Note(id: id, body: text("サーバーの編集"), revision: RevisionID(), createdAt: date, modifiedAt: date)
        let sentCopy: Note
        do {
            let store = try workspace.open()
            guard case .keptBoth(let copyID) = try await store.applyServer(server, systemFields: systemFields) else {
                Issue.record("keepBoth にならない")
                return
            }
            let copy = try await savedNote(copyID, in: store)
            _ = try await store.save(text("複製の編集"), for: copyID, basedOn: copy.revision, at: date.addingTimeInterval(10))
            guard case .note(let note, _)? = try await store.beginSend(.note(copyID)) else {
                Issue.record("複製が送信待ちでない")
                return
            }
            sentCopy = note
        }

        // バックアップから復元した端末が、編集済みの複製と元のメモのサーバーの版を順に再取得する
        let store = try backup.open()
        try await store.forgetServerVersions(of: nil)
        #expect(try await store.applyServer(sentCopy, systemFields: systemFields) == .tookServer)
        #expect(try await store.applyServer(server, systemFields: systemFields) == .keptBoth(copy: sentCopy.id))
        #expect(try await store.note(sentCopy.id)?.body == text("複製の編集"))
        #expect(try await store.notes().count == 2)
    }

    @Test("T17 beginSend の後に編集し、送信した版がサーバーから戻った場合、新しい編集が残り、複製は作成されない")
    func editAfterSend() async throws {
        let store = try workspace.open()
        _ = try await store.save(text("送信した版"), for: id, basedOn: nil, at: date)
        guard case .note(let sent, _)? = try await store.beginSend(.note(id)) else {
            Issue.record("送信待ちでない")
            return
        }
        _ = try await store.save(text("送信後の編集"), for: id, basedOn: sent.revision, at: date.addingTimeInterval(10))

        #expect(try await store.applyServer(sent, systemFields: systemFields) == .keptLocal)
        #expect(try await store.note(id)?.body == text("送信後の編集"))
        #expect(try await store.notes().count == 1)
        #expect(try await store.pendingItems() == [.note(id)])
    }

    @Test("T31 送信の結果が未確定の間に分岐の元の版を再度受信し、その後に編集しても、送信した版が戻った時点で複製は作成されない")
    func baseRedeliveredWhileSending() async throws {
        let store = try workspace.open()
        _ = try await store.save(text("分岐の元"), for: id, basedOn: nil, at: date)
        let base = try await acceptSend(of: id, in: store)
        _ = try await store.save(text("送信した版"), for: id, basedOn: base.revision, at: date.addingTimeInterval(10))
        guard case .note(let sent, _)? = try await store.beginSend(.note(id)) else {
            Issue.record("送信待ちでない")
            return
        }
        #expect(try await store.applyServer(base, systemFields: systemFields) == .keptLocal)
        _ = try await store.save(text("送信後の編集"), for: id, basedOn: sent.revision, at: date.addingTimeInterval(20))

        #expect(try await store.applyServer(sent, systemFields: systemFields) == .keptLocal)
        #expect(try await store.note(id)?.body == text("送信後の編集"))
        #expect(try await store.notes().count == 1)
    }

    @Test("T18 送信した版と端末内の版が等しい場合、applyServer の後に送信待ちが空になり、次の編集の beginSend が保存したシステムフィールドを返す")
    func sendAccepted() async throws {
        let store = try workspace.open()
        _ = try await store.save(text("送信した版"), for: id, basedOn: nil, at: date)
        let accepted = try await acceptSend(of: id, in: store)
        #expect(try await store.pendingItems().isEmpty)

        _ = try await store.save(text("次の編集"), for: id, basedOn: accepted.revision, at: date.addingTimeInterval(10))
        guard case .note(let note, let fields)? = try await store.beginSend(.note(id)) else {
            Issue.record("送信待ちでない")
            return
        }
        #expect(note.body == text("次の編集"))
        #expect(fields == systemFields)
    }

    @Test("T19 未送信の編集がある状態で分岐の元の版を再度受信しても、編集が残り、複製は作成されない")
    func baseRedelivered() async throws {
        let store = try workspace.open()
        let (base, local) = try await editedAfterSync(store)

        #expect(try await store.applyServer(base, systemFields: systemFields) == .keptLocal)
        #expect(try await store.note(id) == local)
        #expect(try await store.notes().count == 1)
        #expect(try await store.pendingItems() == [.note(id)])
    }

    @Test("T20 編集と削除の競合の 3 通りで、編集が残り、メモの件数が増加しない")
    func editBeatsDelete() async throws {
        let store = try workspace.open()

        // 端末で編集し、サーバーで削除された
        let (base, local) = try await editedAfterSync(store)
        #expect(try await store.applyServer(serverEdit(of: base, "分岐の元", deleted: true),
                                            systemFields: systemFields) == .keptLocal)
        #expect(try await store.note(id) == local)

        // 端末で削除し、サーバーで編集された
        let other = NoteID()
        _ = try await store.save(text("分岐の元"), for: other, basedOn: nil, at: date)
        let otherBase = try await acceptSend(of: other, in: store)
        try await store.delete(other)
        let edited = serverEdit(of: otherBase, "サーバーの編集")
        #expect(try await store.applyServer(edited, systemFields: systemFields) == .tookServer)
        #expect(try await store.note(other) == edited)

        // 端末で削除してから同じ本文で復活させ、サーバーで削除された
        let revived = NoteID()
        _ = try await store.save(text("復活した本文"), for: revived, basedOn: nil, at: date)
        let revivedBase = try await acceptSend(of: revived, in: store)
        try await store.delete(revived)
        let deleted = try await savedNote(revived, in: store)
        _ = try await store.save(text("復活した本文"), for: revived, basedOn: deleted.revision, at: date.addingTimeInterval(20))
        #expect(try await store.applyServer(serverEdit(of: revivedBase, "復活した本文", deleted: true),
                                            systemFields: systemFields) == .keptLocal)
        #expect(try await store.note(revived)?.deletedAt == nil)

        #expect(try await store.notes().count == 3)
    }
}
