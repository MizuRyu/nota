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

    @Test("メタデータ差分のみの競合は 2 端末間で自動マージされ、複製もピンポンも発生しない")
    func twoDevicesConvergeMetadataWithoutCopyOrPingPong() async throws {
        let workspaceB = Workspace()
        let storeA = try workspace.open()
        let storeB = try workspaceB.open()

        _ = try await storeA.save(text("共通本文"), for: id, basedOn: nil, at: date)
        try await storeA.updateMetadata(for: id, folder: .some("案件"), agentFlag: .some("label1"),
                                        agentStatus: .some(.investigating), agentLog: .some("開始"))
        let base = try await acceptSend(of: id, in: storeA)
        #expect(try await storeB.applyServer(base, systemFields: systemFields) == .tookServer)

        // 両端末がオフラインで別々のメタデータとログを更新する
        try await storeA.updateMetadata(for: id, isPinned: true, agentStatus: .some(.working),
                                        agentLog: .some("開始\nMac作業"))
        try await storeB.updateMetadata(for: id, agentStatus: .some(.done),
                                        sessionLink: .some("https://example.com/s/2"),
                                        agentLog: .some("開始\niPhone作業"))

        // 端末 A が先にサーバーへ送信成功
        let sentA = try await acceptSend(of: id, in: storeA)
        // 端末 B がサーバー版（A）を受信すると、複製を作らず自動マージする
        #expect(try await storeB.applyServer(sentA, systemFields: Data("sf-2".utf8)) == .merged)
        #expect(try await storeB.notes().count == 1)

        // 端末 B がマージ結果を送信し、端末 A が受信して収束する
        let mergedFromB = try await acceptSend(of: id, in: storeB, systemFields: Data("sf-3".utf8))
        #expect(try await storeA.applyServer(mergedFromB, systemFields: Data("sf-3".utf8)) == .tookServer)

        let finalA = try await savedNote(id, in: storeA)
        let finalB = try await savedNote(id, in: storeB)
        #expect(finalA == finalB)
        #expect(finalA.isPinned == true)
        #expect(finalA.folder == "案件")
        #expect(finalA.agentStatus == .done)
        #expect(finalA.sessionLink == "https://example.com/s/2")
        #expect(finalA.agentLog == "開始\nMac作業\niPhone作業")
        #expect(try await storeA.pendingItems().isEmpty)
        #expect(try await storeB.pendingItems().isEmpty)

        try await storeA.updateMetadata(for: id, agentStatus: .some(.working))
        try await storeB.updateMetadata(for: id, agentStatus: .some(.needsAnswer))
        let sentB2 = try await acceptSend(of: id, in: storeB, systemFields: Data("sf-4".utf8))
        #expect(try await storeA.applyServer(sentB2, systemFields: Data("sf-4".utf8)) == .tookServer)
        #expect(try await storeA.pendingItems().isEmpty)
        #expect(try await storeA.note(id)?.agentStatus == .needsAnswer)
    }

    @Test("片側が本文のみ、もう片側がメタデータのみを変更した直交変更は 3-way マージされる")
    func orthogonalBodyAndMetadataChangesMergeCleanly() async throws {
        let workspaceB = Workspace()
        let storeA = try workspace.open()
        let storeB = try workspaceB.open()

        _ = try await storeA.save(text("初期本文"), for: id, basedOn: nil, at: date)
        let base = try await acceptSend(of: id, in: storeA)
        #expect(try await storeB.applyServer(base, systemFields: systemFields) == .tookServer)

        // A は本文を編集、B は対応状況と作業ログを更新
        _ = try await storeA.save(text("Aが書き換えた本文"), for: id, basedOn: base.revision, at: date.addingTimeInterval(30))
        try await storeB.updateMetadata(for: id, agentStatus: .some(.working), agentLog: .some("処理開始"))

        let sentB = try await acceptSend(of: id, in: storeB, systemFields: Data("sf-2".utf8))
        #expect(try await storeA.applyServer(sentB, systemFields: Data("sf-2".utf8)) == .merged)
        #expect(try await storeA.notes().count == 1)

        let merged = try await savedNote(id, in: storeA)
        #expect(merged.body == text("Aが書き換えた本文"))
        #expect(merged.agentStatus == .working)
        #expect(merged.agentLog == "処理開始")

        // 本文変更を伴わないマージの直前に読み込んでいた版からの自動保存は、不要な複製を作らない
        _ = try await acceptSend(of: id, in: storeA, systemFields: Data("sf-3".utf8))
        let beforeMeta = try await savedNote(id, in: storeA)
        var serverMeta = beforeMeta
        serverMeta.revision = RevisionID()
        serverMeta.isPinned = true
        #expect(try await storeA.applyServer(serverMeta, systemFields: Data("sf-4".utf8)) == .tookServer)
        let saved = try await storeA.save(text("続きの入力"), for: id, basedOn: beforeMeta.revision, at: date.addingTimeInterval(40))
        guard case .saved = saved else {
            Issue.record("本文同一の同期後の保存が複製になった: \(saved)")
            return
        }
        #expect(try await storeA.notes().count == 1)
        #expect(try await storeA.note(id)?.isPinned == true)
    }

    @Test("自動掃除は未編集・本文完全一致・原本生存の複製だけを対象にし、ログ統合のうえ論理削除する")
    func pruneIdenticalConflictCopiesRespectsStrictSafetyConditions() async throws {
        let store = try workspace.open()

        // 1. 掃除対象：未編集・本文完全一致・原本生存（複製側に原本にない作業ログあり）
        let orig1 = NoteID()
        _ = try await store.save(text("同じ本文"), for: orig1, basedOn: nil, at: date)
        try await store.updateMetadata(for: orig1, agentLog: .some("原本ログ"))
        let savedOrig1 = try await savedNote(orig1, in: store)
        let copy1Rev = RevisionID()
        let copy1 = Note(
            id: conflictCopyID(of: orig1, localRevision: copy1Rev), body: text("同じ本文"), revision: copy1Rev,
            createdAt: date, modifiedAt: date,
            conflict: ConflictOrigin(originalID: orig1, baseRevision: nil, serverRevision: savedOrig1.revision, localRevision: copy1Rev),
            agentLog: "原本ログ\n複製だけのログ"
        )
        #expect(try await store.applyServer(copy1, systemFields: systemFields) == .tookServer)

        // 2. 保護対象 A：生成後に編集済み（revision != conflict.localRevision）※本文は一致していても消さない
        let orig2 = NoteID()
        _ = try await store.save(text("編集済み本文"), for: orig2, basedOn: nil, at: date)
        let savedOrig2 = try await savedNote(orig2, in: store)
        let copy2LocalRev = RevisionID()
        let copy2 = Note(
            id: conflictCopyID(of: orig2, localRevision: copy2LocalRev), body: text("編集済み本文"), revision: RevisionID(),
            createdAt: date, modifiedAt: date,
            conflict: ConflictOrigin(originalID: orig2, baseRevision: nil, serverRevision: savedOrig2.revision, localRevision: copy2LocalRev)
        )
        #expect(try await store.applyServer(copy2, systemFields: systemFields) == .tookServer)

        // 3. 保護対象 B：本文に差分あり（未編集でも消さない）
        let orig3 = NoteID()
        _ = try await store.save(text("原本の本文"), for: orig3, basedOn: nil, at: date)
        let savedOrig3 = try await savedNote(orig3, in: store)
        let copy3Rev = RevisionID()
        let copy3 = Note(
            id: conflictCopyID(of: orig3, localRevision: copy3Rev), body: text("複製の異なる本文"), revision: copy3Rev,
            createdAt: date, modifiedAt: date,
            conflict: ConflictOrigin(originalID: orig3, baseRevision: nil, serverRevision: savedOrig3.revision, localRevision: copy3Rev)
        )
        #expect(try await store.applyServer(copy3, systemFields: systemFields) == .tookServer)

        // 4. 保護対象 C：原本が削除済み（本文が一致していても消さない）
        let orig4 = NoteID()
        _ = try await store.save(text("削除された原本"), for: orig4, basedOn: nil, at: date)
        let savedOrig4 = try await savedNote(orig4, in: store)
        try await store.delete(orig4, at: date.addingTimeInterval(5))
        let copy4Rev = RevisionID()
        let copy4 = Note(
            id: conflictCopyID(of: orig4, localRevision: copy4Rev), body: text("削除された原本"), revision: copy4Rev,
            createdAt: date, modifiedAt: date,
            conflict: ConflictOrigin(originalID: orig4, baseRevision: nil, serverRevision: savedOrig4.revision, localRevision: copy4Rev)
        )
        #expect(try await store.applyServer(copy4, systemFields: systemFields) == .tookServer)

        // 5. 保護対象 D：原本不在（ストアに存在しない）
        let missingOrig = NoteID()
        let copy5Rev = RevisionID()
        let copy5 = Note(
            id: conflictCopyID(of: missingOrig, localRevision: copy5Rev), body: text("孤立複製"), revision: copy5Rev,
            createdAt: date, modifiedAt: date,
            conflict: ConflictOrigin(originalID: missingOrig, baseRevision: nil, serverRevision: RevisionID(), localRevision: copy5Rev)
        )
        #expect(try await store.applyServer(copy5, systemFields: systemFields) == .tookServer)

        // 6. excluding で編集中保護された複製は消さない
        let orig6 = NoteID()
        _ = try await store.save(text("編集中保護"), for: orig6, basedOn: nil, at: date)
        let savedOrig6 = try await savedNote(orig6, in: store)
        let copy6Rev = RevisionID()
        let copy6 = Note(
            id: conflictCopyID(of: orig6, localRevision: copy6Rev), body: text("編集中保護"), revision: copy6Rev,
            createdAt: date, modifiedAt: date,
            conflict: ConflictOrigin(originalID: orig6, baseRevision: nil, serverRevision: savedOrig6.revision, localRevision: copy6Rev)
        )
        #expect(try await store.applyServer(copy6, systemFields: systemFields) == .tookServer)

        let pruned = try await store.pruneIdenticalConflictCopies(excluding: [copy6.id], at: date.addingTimeInterval(60))
        #expect(pruned == [PrunedConflictCopy(copyID: copy1.id, originalID: orig1)])

        let deletedCopy1 = try await savedNote(copy1.id, in: store)
        #expect(deletedCopy1.deletedAt != nil)
        #expect(deletedCopy1.revision != copy1Rev)
        #expect(try await store.pendingItems().contains(.note(copy1.id)))
        #expect(try await store.note(orig1)?.agentLog == "原本ログ\n複製だけのログ")

        // 保護対象の複製はすべて生存している
        for survived in [copy2.id, copy3.id, copy4.id, copy5.id, copy6.id] {
            #expect(try await store.note(survived)?.deletedAt == nil)
        }
    }

    @Test("clearConflict は複製を独立したメモにして同期待ちにし、deleteConflictCopy は不足ログを原本へ統合して削除する")
    func clearConflictAndDeleteConflictCopy() async throws {
        let store = try workspace.open()
        let (base, local) = try await editedAfterSync(store)
        try await store.updateMetadata(for: id, agentLog: .some("複製のログ"))
        let server = serverEdit(of: base, "サーバーの本文")
        guard case .keptBoth(let copyID) = try await store.applyServer(server, systemFields: systemFields) else {
            Issue.record("keepBoth にならない")
            return
        }
        let copy = try await savedNote(copyID, in: store)
        #expect(copy.conflict != nil)
        #expect(local.revision != copy.revision || copy.agentLog == "複製のログ")

        let cleared = try #require(try await store.clearConflict(for: copyID, at: date.addingTimeInterval(30)))
        #expect(cleared.previous == copy.revision)
        #expect(cleared.note.conflict == nil)
        #expect(cleared.note.revision != copy.revision)
        #expect(cleared.note.modifiedAt == copy.modifiedAt)
        #expect(try await store.note(copyID)?.conflict == nil)
        #expect(try await store.pendingItems().contains(.note(copyID)))

        #expect(try await store.clearConflict(for: copyID) == nil)

        // 別の複製で deleteConflictCopy を呼ぶと、不足ログを原本へ統合してから複製を論理削除する
        let secondCopyRev = RevisionID()
        let secondCopy = Note(
            id: conflictCopyID(of: id, localRevision: secondCopyRev), body: text("別の本文"), revision: secondCopyRev,
            createdAt: date, modifiedAt: date,
            conflict: ConflictOrigin(originalID: id, baseRevision: base.revision, serverRevision: server.revision, localRevision: secondCopyRev),
            agentLog: "消える前の作業ログ"
        )
        #expect(try await store.applyServer(secondCopy, systemFields: systemFields) == .tookServer)
        try await store.deleteConflictCopy(secondCopy.id, at: date.addingTimeInterval(40))
        #expect(try await store.note(secondCopy.id)?.deletedAt != nil)
        #expect(try await store.note(id)?.agentLog == "消える前の作業ログ")
    }
}
