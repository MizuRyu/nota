import CloudKit
import Foundation
import NotaCloud
import NotaFixtures
import NotaModel
import NotaStore
import Testing

final class SyncTests: Sendable {
    private let directory = FileManager.default.temporaryDirectory.appending(path: "SyncTests-\(UUID().uuidString)")
    private let store: NoteStore
    private let sync: Sync

    init() throws {
        store = try NoteStore(directory: directory.appending(path: "store"))
        sync = Sync(store: store, library: nil)
    }

    deinit {
        try? FileManager.default.removeItem(at: directory)
    }

    @Test func receivedRecordsAreAppliedByType() async throws {
        let note = Note(id: NoteID(), body: SampleNote.body, revision: RevisionID(), createdAt: .now, modifiedAt: .now)
        let attachment = Attachment(id: AttachmentID(contentOf: SampleNote.image), typeIdentifier: SampleNote.imageTypeIdentifier)
        let unknown = CKRecord(recordType: "Other", recordID: CKRecord.ID(recordName: "other", zoneID: Sync.zoneID))

        try await sync.applyFetched([
            NoteRecord.record(for: note, systemFields: nil, zoneID: Sync.zoneID),
            AttachmentRecord.record(for: attachment, file: try file(SampleNote.image), systemFields: nil, zoneID: Sync.zoneID),
            unknown,
        ], deleted: [])

        #expect(try await store.note(note.id) == note)
        #expect(try await store.attachment(attachment.id) == attachment)
        #expect(store.attachmentFile(attachment.id) != nil)
        #expect(try await store.pendingItems().isEmpty)
    }

    @Test func recordInANewerFormatHoldsBackTheLocalNote() async throws {
        let id = NoteID()
        _ = try await store.save(Body([.text("端末の編集")]), for: id, basedOn: nil)
        let record = try NoteRecord.record(for: serverNote(id, "新しい形式"), systemFields: nil, zoneID: Sync.zoneID)
        record["formatVersion"] = Int64(Body.formatVersion + 1)

        try await sync.applyFetched([record], deleted: [])

        #expect(try await store.pendingItems().isEmpty)
        #expect(try await store.note(id)?.body == Body([.text("端末の編集")]))
    }

    @Test func serverRecordChangedKeepsBothVersions() async throws {
        let id = NoteID()
        _ = try await store.save(Body([.text("端末の編集")]), for: id, basedOn: nil)
        let sent = try #require(try await sync.outgoingRecord(CKRecord.ID(recordName: id.description, zoneID: Sync.zoneID)))
        let server = try NoteRecord.record(for: serverNote(id, "他の端末の編集"), systemFields: nil, zoneID: Sync.zoneID)

        let zoneMissing = try await sync.applySent(saved: [], failed: [
            (sent, CKError(.serverRecordChanged, userInfo: [CKRecordChangedErrorServerRecordKey: server])),
        ])

        #expect(!zoneMissing)
        let notes = try await store.notes()
        #expect(notes.count == 2)
        #expect(try await store.note(id)?.body == Body([.text("他の端末の編集")]))
        let copy = try #require(notes.first { $0.id != id })
        #expect(copy.body == Body([.text("端末の編集")]))
        #expect(copy.conflict?.originalID == id)
        #expect(try await store.pendingItems() == [.note(copy.id)])
    }

    @Test func serverRecordChangedForAnAttachmentAcceptsTheExistingContent() async throws {
        let attachment = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
        let id = NoteID()
        _ = try await store.save(Body([.image(attachment.id)]), for: id, basedOn: nil)
        let recordID = CKRecord.ID(recordName: attachment.id.description, zoneID: Sync.zoneID)
        let sent = try #require(try await sync.outgoingRecord(recordID))
        let server = try AttachmentRecord.record(for: attachment, file: try file(SampleNote.image), systemFields: nil,
                                                 zoneID: Sync.zoneID)

        _ = try await sync.applySent(saved: [], failed: [
            (sent, CKError(.serverRecordChanged, userInfo: [CKRecordChangedErrorServerRecordKey: server])),
        ])

        #expect(try await store.pendingItems() == [.note(id)])
    }

    @Test func unknownItemAndReceivedDeletionResendTheLocalNote() async throws {
        let note = serverNote(NoteID(), "受信したメモ")
        let record = try NoteRecord.record(for: note, systemFields: nil, zoneID: Sync.zoneID)
        try await sync.applyFetched([record], deleted: [])
        #expect(try await store.pendingItems().isEmpty)

        _ = try await sync.applySent(saved: [], failed: [(record, CKError(.unknownItem))])
        #expect(try await store.pendingItems() == [.note(note.id)])
        let resent = try #require(try await sync.outgoingRecord(record.recordID))
        #expect(resent.recordChangeTag == nil)

        try await sync.applyFetched([record], deleted: [])
        try await sync.applyFetched([], deleted: [record.recordID])
        #expect(try await store.pendingItems() == [.note(note.id)])
    }

    @Test func changesInAnotherZoneLeaveTheNotesZoneUntouched() async throws {
        let note = serverNote(NoteID(), "Notes の本文")
        try await sync.applyFetched([try NoteRecord.record(for: note, systemFields: nil, zoneID: Sync.zoneID)], deleted: [])
        let otherZone = CKRecordZone.ID(zoneName: "Old")
        let legacy = try NoteRecord.record(for: serverNote(note.id, "旧ゾーンの本文"), systemFields: nil, zoneID: otherZone)

        try await sync.applyFetched([legacy], deleted: [CKRecord.ID(recordName: note.id.description, zoneID: otherZone)])

        #expect(try await store.note(note.id) == note)
        #expect(try await store.pendingItems().isEmpty)
    }

    @Test func zoneNotFoundIsReportedToTheCaller() async throws {
        let record = try NoteRecord.record(for: serverNote(NoteID(), "本文"), systemFields: nil, zoneID: Sync.zoneID)
        #expect(try await sync.applySent(saved: [], failed: [(record, CKError(.zoneNotFound))]))
    }

    @Test func systemFieldsOfAnotherZoneAreForgottenBeforeSending() async throws {
        let note = serverNote(NoteID(), "受信したメモ")
        let otherZone = CKRecordZone.ID(zoneName: "Old")
        let received = try NoteRecord.record(for: note, systemFields: nil, zoneID: otherZone)
        _ = try await store.applyServer(note, systemFields: systemFields(of: received))
        let recordID = CKRecord.ID(recordName: note.id.description, zoneID: Sync.zoneID)
        #expect(try await sync.outgoingRecord(recordID) == nil)

        _ = try await store.save(Body([.text("端末の編集")]), for: note.id, basedOn: note.revision)
        let record = try #require(try await sync.outgoingRecord(recordID))

        #expect(record.recordID == recordID)
        #expect(try NoteRecord.note(from: record).body == Body([.text("端末の編集")]))
    }

    @Test func failureToApplyAReceivedRecordIsThrown() async throws {
        let attachment = Attachment(id: AttachmentID(contentOf: SampleNote.image), typeIdentifier: SampleNote.imageTypeIdentifier)
        let record = try AttachmentRecord.record(for: attachment, file: try file(Data("別の内容".utf8)), systemFields: nil,
                                                 zoneID: Sync.zoneID)

        await #expect(throws: StoreError.self) { try await sync.applyFetched([record], deleted: []) }
    }

    @Test func onlyTheFirstSyncedAccountIsAdmitted() async {
        let first = CKRecord.ID(recordName: "_first")
        let other = CKRecord.ID(recordName: "_other")

        #expect(await sync.admit(first))
        #expect(await !sync.admit(other))
        #expect(await sync.admit(first))
    }

    @Test func aStoreRestoredInAnotherEnvironmentAdmitsOnlyTheFirstAccount() async throws {
        #expect(await sync.admit(CKRecord.ID(recordName: "_first")))
        _ = try await store.save(Body([.text("アカウント A の未送信メモ")]), for: NoteID(), basedOn: nil)

        let restored = Sync(store: try NoteStore(directory: directory.appending(path: "store")), library: nil)

        #expect(await !restored.admit(CKRecord.ID(recordName: "_other")))
    }

    @Test func applyFetchedPrunesUneditedIdenticalConflictCopies() async throws {
        let originalID = NoteID()
        let original = serverNote(originalID, "同じ本文")
        let copyRev = RevisionID()
        let identicalCopy = Note(
            id: conflictCopyID(of: originalID, localRevision: copyRev),
            body: original.body, revision: copyRev, createdAt: original.createdAt, modifiedAt: original.modifiedAt,
            conflict: ConflictOrigin(originalID: originalID, baseRevision: nil, serverRevision: original.revision, localRevision: copyRev),
            agentLog: "複製ログ"
        )
        let diffRev = RevisionID()
        let diffCopy = Note(
            id: conflictCopyID(of: originalID, localRevision: diffRev),
            body: Body([.text("別の本文")]), revision: diffRev, createdAt: original.createdAt, modifiedAt: original.modifiedAt,
            conflict: ConflictOrigin(originalID: originalID, baseRevision: nil, serverRevision: original.revision, localRevision: diffRev)
        )
        let records = try [original, identicalCopy, diffCopy].map {
            try NoteRecord.record(for: $0, systemFields: nil, zoneID: Sync.zoneID)
        }

        try await sync.applyFetched(records, deleted: [])

        #expect(try await store.note(identicalCopy.id)?.deletedAt != nil)
        #expect(try await store.note(originalID)?.agentLog == "複製ログ")
        #expect(try await store.note(diffCopy.id)?.deletedAt == nil)
    }

    private func serverNote(_ id: NoteID, _ text: String) -> Note {
        Note(id: id, body: Body([.text(text)]), revision: RevisionID(), createdAt: .now, modifiedAt: .now)
    }

    private func file(_ data: Data) throws -> URL {
        let file = directory.appending(path: UUID().uuidString)
        try data.write(to: file)
        return file
    }
}
