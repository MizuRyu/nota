import Foundation
import SchedaFixtures
import SchedaModel
import SchedaStore
import Testing

struct RecoveryTests {
    let workspace = Workspace()
    let id = NoteID()

    /// 衝突を発生させ、生成された複製を返す。複製は生成時のままで送信待ちである
    private func conflictCopy(in store: NoteStore) async throws -> Note {
        _ = try await store.save(text("分岐の元"), for: id, basedOn: nil, at: date)
        let base = try await acceptSend(of: id, in: store)
        _ = try await store.save(text("端末の編集"), for: id, basedOn: base.revision, at: date.addingTimeInterval(10))
        guard case .keptBoth(let copyID) = try await store.applyServer(serverEdit(of: base, "他の端末の編集"), systemFields: systemFields) else {
            Issue.record("衝突にならない")
            throw CancellationError()
        }
        return try await savedNote(copyID, in: store)
    }

    private func serverVersion(of copy: Note, _ string: String, deleted: Bool = false) -> Note {
        Note(id: copy.id, body: text(string), revision: RevisionID(), createdAt: copy.createdAt,
             modifiedAt: copy.modifiedAt.addingTimeInterval(60), deletedAt: deleted ? date : nil, conflict: copy.conflict)
    }

    @Test("T32 生成時のままの複製は、サーバーが保持する同じ複製の編集で置換され、メモの件数が増加しない")
    func untouchedCopyTakesServerEdit() async throws {
        let store = try workspace.open()
        let copy = try await conflictCopy(in: store)

        #expect(try await store.applyServer(serverVersion(of: copy, "複製の編集"), systemFields: systemFields) == .tookServer)
        #expect(try await store.note(copy.id)?.body == text("複製の編集"))
        #expect(try await store.notes().count == 2)
        #expect(try await store.pendingItems().isEmpty)
    }

    @Test("T33 生成時のままの複製は、サーバーが保持する同じ複製の削除で削除され、再送信されない")
    func untouchedCopyTakesServerDeletion() async throws {
        let store = try workspace.open()
        let copy = try await conflictCopy(in: store)

        #expect(try await store.applyServer(serverVersion(of: copy, "端末の編集", deleted: true), systemFields: systemFields) == .tookServer)
        #expect(try await store.notes().map(\.id) == [id])
        #expect(try await store.pendingItems().isEmpty)
    }

    @Test("T34 読めない版として保留したメモは、forgetServerVersions の後に送信待ちに復帰する")
    func forgetReleasesUnreadable() async throws {
        let store = try workspace.open()
        _ = try await store.save(text("送信した版"), for: id, basedOn: nil, at: date)
        let accepted = try await acceptSend(of: id, in: store)
        try await store.markUnreadable(id)
        _ = try await store.save(text("端末の編集"), for: id, basedOn: accepted.revision, at: date.addingTimeInterval(10))
        #expect(try await store.pendingItems().isEmpty)

        try await store.forgetServerVersions(of: nil)
        #expect(try await store.pendingItems() == [.note(id)])
        #expect(try await store.beginSend(.note(id)) != nil)
    }

    @Test("T35 実体もファイルも無い添付の適用は拒否され、行が残らない")
    func attachmentWithoutFileIsRejected() async throws {
        let store = try workspace.open()
        let attachment = SchedaModel.Attachment(id: AttachmentID(contentOf: SampleNote.image), typeIdentifier: SampleNote.imageTypeIdentifier)

        let error = await #expect(throws: StoreError.self) {
            try await store.applyServer(attachment, file: nil, systemFields: systemFields)
        }
        guard case .attachmentFileMissing? = error else {
            Issue.record("attachmentFileMissing にならない: \(String(describing: error))")
            return
        }
        #expect(try await store.attachment(attachment.id) == nil)
    }

    @Test("T36 添付の送信待ちは、未受理の添付をメモが参照しているかどうかと常に一致する")
    func attachmentPendingFollowsReferences() async throws {
        let store = try workspace.open()
        let imageID = AttachmentID(contentOf: SampleNote.image)

        // 参照が先、取り込みが後
        _ = try await store.save(SampleNote.body, for: id, basedOn: nil, at: date)
        #expect(try await store.pendingItems() == [.note(id)])
        _ = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
        #expect(try await store.pendingItems() == [.attachment(imageID), .note(id)])

        // 参照が消えた添付は送信しない
        let referencing = try await savedNote(id, in: store)
        _ = try await store.save(text("画像を消去した本文"), for: id, basedOn: referencing.revision, at: date.addingTimeInterval(10))
        #expect(try await store.pendingItems() == [.note(id)])
        #expect(try await store.beginSend(.attachment(imageID)) == nil)
    }

    @Test("T37 save の直後にプロセスが強制終了しても、メモと送信待ちが残る")
    func saveSurvivesKill() async throws {
        // swift test は debug の構成でビルドする。Swift Testing はテストの bundle の場所を公開しないので、ソースの場所から求める
        let products = URL(filePath: #filePath).appending(path: "../../../.build/debug").standardizedFileURL
        let probe = Process()
        probe.executableURL = products.appending(path: "SchedaCrashProbe")
        probe.arguments = [workspace.directory.path, id.description]
        try probe.run()
        probe.waitUntilExit()
        #expect(probe.terminationReason == .uncaughtSignal)
        #expect(probe.terminationStatus == SIGKILL)

        let store = try workspace.open()
        #expect(try await store.note(id)?.body == text("強制終了の直前の保存"))
        #expect(try await store.pendingItems() == [.note(id)])
    }
}

struct RestoreTests {
    let workspace = Workspace()
    let id = NoteID()

    /// バックアップの復元の後の状態。受理済みの版が、再送信のために送信待ちになっている
    private func restoredStore() async throws -> (NoteStore, accepted: Note) {
        let store = try workspace.open()
        _ = try await store.save(text("受理済みの版"), for: id, basedOn: nil, at: date)
        let accepted = try await acceptSend(of: id, in: store)
        try await store.forgetServerVersions(of: nil)
        try await store.setEngineState(nil)
        #expect(try await store.pendingItems() == [.note(id)])
        return (store, accepted)
    }

    @Test("T38 復元の後に、受理済みのままの版は、サーバーの新しい編集で置換され、複製は作成されない")
    func acceptedVersionTakesServerEdit() async throws {
        let (store, accepted) = try await restoredStore()

        #expect(try await store.applyServer(serverEdit(of: accepted, "復元の後に届いた編集"), systemFields: systemFields) == .tookServer)
        #expect(try await store.notes().map(\.body) == [text("復元の後に届いた編集")])
        #expect(try await store.pendingItems().isEmpty)
    }

    @Test("T39 復元の後に、受理済みのままの版は、サーバーの削除で削除され、再送信されない")
    func acceptedVersionTakesServerDeletion() async throws {
        let (store, accepted) = try await restoredStore()

        #expect(try await store.applyServer(serverEdit(of: accepted, "受理済みの版", deleted: true), systemFields: systemFields) == .tookServer)
        #expect(try await store.notes().isEmpty)
        #expect(try await store.pendingItems().isEmpty)
    }

    @Test("T40 取り込みが先、参照が後の添付は送信待ちになり、参照が消えると送信待ちから外れる")
    func importedThenReferencedThenRemoved() async throws {
        let store = try workspace.open()
        let image = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
        #expect(try await store.pendingItems().isEmpty)

        _ = try await store.save(SampleNote.body, for: id, basedOn: nil, at: date)
        #expect(try await store.pendingItems() == [.attachment(image.id), .note(id)])

        let referencing = try await savedNote(id, in: store)
        _ = try await store.save(text("画像を消去した本文"), for: id, basedOn: referencing.revision, at: date.addingTimeInterval(10))
        #expect(try await store.pendingItems() == [.note(id)])
    }
}
