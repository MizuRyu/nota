import CloudKit
import Foundation
import NotaCloud
import NotaFixtures
import NotaModel
import Testing

struct RecordTests {
    let zoneID = CKRecordZone.ID(zoneName: "Notes", ownerName: CKCurrentUserDefaultName)
    let date = Date(timeIntervalSince1970: 1_764_000_000.123_456)

    func note(_ text: String = "本文", deleted: Bool = false, conflict: ConflictOrigin? = nil) -> Note {
        Note(id: conflict.map { conflictCopyID(of: $0.originalID, localRevision: $0.localRevision) } ?? NoteID(),
             body: Body([.text(text)]), revision: conflict?.localRevision ?? RevisionID(), createdAt: date,
             modifiedAt: date.addingTimeInterval(1), deletedAt: deleted ? date.addingTimeInterval(2) : nil,
             conflict: conflict)
    }

    @Test func metadataRoundTripAndLegacyDefaults() throws {
        let original = note()
        var marked = original
        marked.isPinned = true
        marked.folder = "資料"
        marked.agentFlag = "memo-night"
        marked.agentStatus = .working
        marked.sessionLink = "https://example.com/s/1"
        marked.agentLog = "OK\n- 待ち：確認"
        let record = try NoteRecord.record(for: marked, systemFields: nil, zoneID: zoneID)
        #expect(try NoteRecord.note(from: record) == marked)
        for key in ["isPinned", "folder", "agentFlag", "agentStatus", "sessionLink", "agentLog"] { record[key] = nil }
        #expect(try NoteRecord.note(from: record) == original)
    }

    @Test func unknownStatusFromANewerBuildReadsAsUnset() throws {
        let record = try NoteRecord.record(for: note(), systemFields: nil, zoneID: zoneID)
        record["agentStatus"] = "future_state"
        #expect(try NoteRecord.note(from: record).agentStatus == nil)
    }

    @Test func parentIDRoundTripsAndLegacyRecordReadsAsNil() throws {
        let parent = NoteID()
        let base = note()
        let child = Note(id: base.id, body: base.body, revision: base.revision, createdAt: base.createdAt,
                         modifiedAt: base.modifiedAt, parentID: parent)
        let record = try NoteRecord.record(for: child, systemFields: nil, zoneID: zoneID)
        #expect(record["parentID"] as? String == parent.description)
        #expect(try NoteRecord.note(from: record).parentID == parent)

        record["parentID"] = nil
        #expect(try NoteRecord.note(from: record).parentID == nil)

        let root = try NoteRecord.record(for: note(), systemFields: nil, zoneID: zoneID)
        #expect(root["parentID"] == nil)
        #expect(try NoteRecord.note(from: root).parentID == nil)
    }

    @Test("T27 複製と削除済みを含むメモが CKRecord と往復し、body が encryptedValues にだけ存在する")
    func noteRoundTrip() throws {
        let notes = [
            Note(id: NoteID(), body: SampleNote.body, revision: RevisionID(), createdAt: date, modifiedAt: date),
            note(deleted: true),
            note("複製", conflict: ConflictOrigin(originalID: NoteID(), baseRevision: RevisionID(),
                                                 serverRevision: RevisionID(), localRevision: RevisionID())),
            note("分岐の元が無い複製", deleted: true,
                 conflict: ConflictOrigin(originalID: NoteID(), baseRevision: nil,
                                          serverRevision: RevisionID(), localRevision: RevisionID())),
        ]
        for note in notes {
            let record = try NoteRecord.record(for: note, systemFields: nil, zoneID: zoneID)
            #expect(record.recordType == NoteRecord.recordType)
            #expect(record.recordID == recordID(of: .note(note.id), zoneID: zoneID))
            #expect(record["body"] == nil)
            #expect(record.encryptedValues["body"] as? String == String(decoding: note.body.json(), as: UTF8.self))
            #expect(try NoteRecord.note(from: record) == note)
            #expect(syncItem(of: record) == .note(note.id))
        }
    }

    @Test("T28 システムフィールドから復元した record が、同じ record の ID とゾーンを保持し、別のゾーンの指定は拒否される")
    func restoreFromSystemFields() throws {
        var note = note()
        let first = try NoteRecord.record(for: note, systemFields: nil, zoneID: zoneID)
        note.body = Body([.text("編集")])
        note.revision = RevisionID()

        let restored = try NoteRecord.record(for: note, systemFields: systemFields(of: first), zoneID: zoneID)
        #expect(restored.recordID == first.recordID)
        #expect(restored.recordID.zoneID == zoneID)
        #expect(try NoteRecord.note(from: restored) == note)

        let otherZone = CKRecordZone.ID(zoneName: "Other", ownerName: CKCurrentUserDefaultName)
        #expect(throws: CocoaError.self) {
            try NoteRecord.record(for: note, systemFields: systemFields(of: first), zoneID: otherZone)
        }
    }

    @Test("T29 formatVersion が 2 の record は unsupportedFormat になる")
    func newerFormat() throws {
        let record = try NoteRecord.record(for: note(), systemFields: nil, zoneID: zoneID)
        record["formatVersion"] = Int64(2)
        record.encryptedValues["body"] = #"{"blocks":[]}"#
        record["revision"] = nil as String?

        #expect(throws: BodyError.unsupportedFormat(2)) { try NoteRecord.note(from: record) }
    }

    @Test("T30 添付の record の CKAsset が blob のファイルを指し、逆変換で同じ Attachment になる")
    func attachmentRoundTrip() throws {
        let attachment = NotaModel.Attachment(id: AttachmentID(contentOf: SampleNote.image),
                                                typeIdentifier: SampleNote.imageTypeIdentifier)
        let file = FileManager.default.temporaryDirectory.appending(path: "NotaCloudTests-\(UUID().uuidString)")
        try SampleNote.image.write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }

        let record = try AttachmentRecord.record(for: attachment, file: file, systemFields: nil, zoneID: zoneID)
        #expect(record.recordType == AttachmentRecord.recordType)
        #expect(record.recordID == recordID(of: .attachment(attachment.id), zoneID: zoneID))
        #expect((record["asset"] as? CKAsset)?.fileURL == file)

        let (decoded, decodedFile) = try AttachmentRecord.attachment(from: record)
        #expect(decoded == attachment)
        #expect(decodedFile == file)
        #expect(syncItem(of: record) == .attachment(attachment.id))
    }
}
