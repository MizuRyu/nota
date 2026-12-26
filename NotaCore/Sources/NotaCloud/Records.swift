import CloudKit
import Foundation
import NotaModel

public enum NoteRecord {
    public static let recordType = "Note"

    public static func record(for note: Note, systemFields: Data?, zoneID: CKRecordZone.ID) throws -> CKRecord {
        let record = try baseRecord(recordType, .note(note.id), systemFields: systemFields, zoneID: zoneID)
        record["formatVersion"] = Int64(Body.formatVersion)
        record.encryptedValues["body"] = String(decoding: note.body.json(), as: UTF8.self)
        record["revision"] = note.revision.description
        record["createdAt"] = note.createdAt
        record["modifiedAt"] = note.modifiedAt
        record["deletedAt"] = note.deletedAt
        record["isPinned"] = Int64(note.isPinned ? 1 : 0)
        record["folder"] = note.folder
        record["agentFlag"] = note.agentFlag
        record["agentStatus"] = note.agentStatus?.rawValue
        record["sessionLink"] = note.sessionLink
        record["agentLog"] = note.agentLog
        // CKReference にしない。参照にすると親の削除が子の record に連鎖する
        record["parentID"] = note.parentID?.description
        record["conflictOriginalID"] = note.conflict?.originalID.description
        record["conflictBaseRevision"] = note.conflict?.baseRevision?.description
        record["conflictServerRevision"] = note.conflict?.serverRevision.description
        record["conflictLocalRevision"] = note.conflict?.localRevision.description
        return record
    }

    public static func note(from record: CKRecord) throws -> Note {
        guard let version = record["formatVersion"] as? Int else { throw BodyError.malformed }
        // 新しい形式では本文以外のフィールドも変化している可能性があるので、ほかのフィールドより先に判定する
        guard version <= Body.formatVersion else { throw BodyError.unsupportedFormat(version) }
        guard let json = record.encryptedValues["body"] as? String,
              let createdAt = record["createdAt"] as? Date,
              let modifiedAt = record["modifiedAt"] as? Date
        else { throw BodyError.malformed }

        let conflict = try (identifier("conflictOriginalID", in: record) as NoteID?).map { originalID in
            ConflictOrigin(originalID: originalID,
                           baseRevision: try identifier("conflictBaseRevision", in: record),
                           serverRevision: try required(identifier("conflictServerRevision", in: record)),
                           localRevision: try required(identifier("conflictLocalRevision", in: record)))
        }
        return Note(id: try required(NoteID(record.recordID.recordName)),
                    body: try Body(json: Data(json.utf8), formatVersion: version),
                    revision: try required(identifier("revision", in: record)),
                    createdAt: createdAt,
                    modifiedAt: modifiedAt,
                    deletedAt: record["deletedAt"] as? Date,
                    conflict: conflict, isPinned: (record["isPinned"] as? NSNumber)?.boolValue ?? false,
                    folder: record["folder"] as? String, agentFlag: record["agentFlag"] as? String,
                    agentStatus: (record["agentStatus"] as? String).flatMap(AgentStatus.init(rawValue:)),
                    sessionLink: record["sessionLink"] as? String,
                    agentLog: record["agentLog"] as? String,
                    parentID: try identifier("parentID", in: record))
    }
}

public enum AttachmentRecord {
    public static let recordType = "Attachment"

    public static func record(for attachment: Attachment, file: URL, systemFields: Data?,
                              zoneID: CKRecordZone.ID) throws -> CKRecord {
        let record = try baseRecord(recordType, .attachment(attachment.id), systemFields: systemFields, zoneID: zoneID)
        record["typeIdentifier"] = attachment.typeIdentifier
        record["asset"] = CKAsset(fileURL: file)
        return record
    }

    public static func attachment(from record: CKRecord) throws -> (Attachment, file: URL?) {
        guard let id = AttachmentID(record.recordID.recordName),
              let typeIdentifier = record["typeIdentifier"] as? String
        else { throw BodyError.malformed }
        return (Attachment(id: id, typeIdentifier: typeIdentifier), (record["asset"] as? CKAsset)?.fileURL)
    }
}

public func syncItem(of record: CKRecord) -> SyncItem? {
    switch record.recordType {
    case NoteRecord.recordType: NoteID(record.recordID.recordName).map(SyncItem.note)
    case AttachmentRecord.recordType: AttachmentID(record.recordID.recordName).map(SyncItem.attachment)
    default: nil
    }
}

public func recordID(of item: SyncItem, zoneID: CKRecordZone.ID) -> CKRecord.ID {
    switch item {
    case .note(let id): CKRecord.ID(recordName: id.description, zoneID: zoneID)
    case .attachment(let id): CKRecord.ID(recordName: id.description, zoneID: zoneID)
    }
}

public func systemFields(of record: CKRecord) -> Data {
    let coder = NSKeyedArchiver(requiringSecureCoding: true)
    record.encodeSystemFields(with: coder)
    coder.finishEncoding()
    return coder.encodedData
}

private func baseRecord(_ recordType: String, _ item: SyncItem, systemFields: Data?,
                        zoneID: CKRecordZone.ID) throws -> CKRecord {
    let recordID = recordID(of: item, zoneID: zoneID)
    guard let systemFields else { return CKRecord(recordType: recordType, recordID: recordID) }
    let coder = try NSKeyedUnarchiver(forReadingFrom: systemFields)
    coder.requiresSecureCoding = true
    defer { coder.finishDecoding() }
    // 別の record や別のゾーンのシステムフィールドで保存すると、その record の内容をこのメモで上書きする。
    // ゾーンを変更する呼び出し側は、先に forgetServerVersions でシステムフィールドを消去する
    guard let record = CKRecord(coder: coder), record.recordType == recordType, record.recordID == recordID
    else { throw CocoaError(.coderReadCorrupt) }
    return record
}

/// フィールドが無ければ nil、値が ID の文字列の形でなければ malformed
private func identifier<ID: LosslessStringConvertible>(_ key: String, in record: CKRecord) throws -> ID? {
    guard let string = record[key] as? String else { return nil }
    guard let id = ID(string) else { throw BodyError.malformed }
    return id
}

private func required<T>(_ value: T?) throws -> T {
    guard let value else { throw BodyError.malformed }
    return value
}
