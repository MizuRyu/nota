import Foundation
import NotaModel

public enum Outgoing: Sendable {
    case note(Note, systemFields: Data?)
    case attachment(Attachment, file: URL, systemFields: Data?)
}

public enum Applied: Equatable, Sendable {
    case tookServer
    case keptLocal
    case merged
    case keptBoth(copy: NoteID)
}

public struct PrunedConflictCopy: Equatable, Sendable {
    public let copyID: NoteID
    public let originalID: NoteID

    public init(copyID: NoteID, originalID: NoteID) {
        self.copyID = copyID
        self.originalID = originalID
    }
}

public enum Saved: Equatable, Sendable {
    /// 置換した。戻り値は新しい版。編集画面は次の保存にこの版を渡す
    case saved(RevisionID)
    /// 本文が同じで何も変更しなかった。現在の版を返す
    case unchanged(RevisionID)
    /// 読み込んだ後に別の版が保存されていたので、本文を衝突の複製として保存した
    case forked(NoteID)
    /// 同期の keepBoth が読み込んだ版を衝突の複製に移していたので、その複製に保存した。戻り値は複製の ID と版。
    /// 編集画面は以後の保存先を複製にする
    case redirected(NoteID, RevisionID)
}

public enum StoreError: Error {
    case newerSchema(found: Int)
    case bodyTooLarge
    case attachmentHashMismatch
    case attachmentFileMissing
    case sqlite(code: Int32, message: String)
}

/// 書き込むプロセスは 1 つだけとする
public actor NoteStore {
    let database: Database
    let blobs: URL
    let temporary: URL
    /// 本文を変えない同期適用・マージ・メタデータ更新で進んだ版の連鎖を記憶する。
    /// 編集中の画面が直前の版を基準に自動保存した際、本文が同一だった版からの保存を衝突複製にしないため
    var bodyEquivalentAncestors: [NoteID: (current: RevisionID, ancestors: Set<RevisionID>)] = [:]

    public init(directory: URL) throws {
        let fileManager = FileManager.default
        let blobs = directory.appending(path: "blobs", directoryHint: .isDirectory)
        let temporary = directory.appending(path: "tmp", directoryHint: .isDirectory)
        try fileManager.createDirectory(at: blobs, withIntermediateDirectories: true)
        try fileManager.createDirectory(at: temporary, withIntermediateDirectories: true)
        let file = directory.appending(path: "nota.sqlite")
        let database = try Database(path: file.path)
        try migrate(database)
        for item in try fileManager.contentsOfDirectory(at: temporary, includingPropertiesForKeys: nil) {
            try fileManager.removeItem(at: item)
        }
        self.database = database
        self.blobs = blobs
        self.temporary = temporary
    }

    /// 親とフォルダは新規作成時のみ指定でき、本文の編集では変更しない。
    public func save(_ body: Body, for id: NoteID, basedOn revision: RevisionID?, parentID: NoteID? = nil,
                     initialFolder: String? = nil, at date: Date = .now) throws -> Saved {
        guard body.json().count <= Body.maxEncodedBytes else { throw StoreError.bodyTooLarge }
        return try database.transaction {
            try applySave(body, for: id, basedOn: revision, parentID: parentID, initialFolder: initialFolder, at: date)
        }
    }

    /// 外側の nil は変更なし、.some(nil) は値を消去する。編集画面が版を照合できるよう更新前の版も返す。
    @discardableResult
    public func updateMetadata(for id: NoteID, isPinned: Bool? = nil, folder: String?? = nil,
                               agentFlag: String?? = nil, agentStatus: AgentStatus?? = nil,
                               sessionLink: String?? = nil, agentLog: String?? = nil,
                               at date: Date = .now) throws -> (previous: RevisionID, note: Note)? {
        try database.transaction {
            guard let previous = try note(id), previous.deletedAt == nil else { return nil }
            let updated = try applyMetadata(to: previous, isPinned: isPinned, folder: folder, agentFlag: agentFlag,
                                           agentStatus: agentStatus, sessionLink: sessionLink, agentLog: agentLog, at: date)
            return (previous.revision, updated)
        }
    }

    public func folders() throws -> [String] {
        try database.rows("SELECT DISTINCT folder FROM note WHERE deleted_at IS NULL AND folder IS NOT NULL ORDER BY folder")
            .compactMap { $0[0].text }
    }

    /// 衝突の複製を独立したメモにする。`conflict` を解除して新しい版を発行し、送信待ちにする
    @discardableResult
    public func clearConflict(for id: NoteID, at date: Date = .now) throws -> (previous: RevisionID, note: Note)? {
        try database.transaction {
            guard let previous = try note(id), previous.deletedAt == nil, previous.conflict != nil else { return nil }
            try captureBaseSnapshotIfNeeded(previous)
            let updated = Note(
                id: previous.id, body: previous.body, revision: RevisionID(),
                createdAt: previous.createdAt, modifiedAt: previous.modifiedAt,
                deletedAt: nil, conflict: nil,
                isPinned: previous.isPinned, folder: previous.folder, agentFlag: previous.agentFlag,
                agentStatus: previous.agentStatus, sessionLink: previous.sessionLink, agentLog: previous.agentLog,
                parentID: previous.parentID
            )
            try write(updated)
            try markPending(updated)
            recordBodyEquivalentAdvance(for: id, from: previous.revision, to: updated.revision)
            return (previous.revision, updated)
        }
    }

    /// 衝突の複製を論理削除する。原本が生存していて複製に不足分の作業ログがあれば、削除前に原本へ統合する
    public func deleteConflictCopy(_ id: NoteID, at date: Date = .now) throws {
        try database.transaction {
            guard let copy = try note(id), copy.deletedAt == nil else { return }
            if let originalID = copy.conflict?.originalID,
               let original = try note(originalID), original.deletedAt == nil {
                try mergeMissingLog(from: copy, into: original, at: date)
            }
            try softDelete(copy, at: date)
        }
    }

    /// 同期適用後および起動時に、生成後に未編集かつ原本生存かつ本文完全一致の衝突複製だけを自動掃除する。
    /// 不足している作業ログがあれば原本へ統合のうえ、複製を論理削除（deletedAt 設定・CloudKit 同期）する
    @discardableResult
    public func pruneIdenticalConflictCopies(excluding protectedIDs: Set<NoteID> = [],
                                             at date: Date = .now) throws -> [PrunedConflictCopy] {
        try database.transaction {
            let rows = try database.rows(
                "SELECT \(noteColumns) FROM note WHERE deleted_at IS NULL AND conflict_original_id IS NOT NULL ORDER BY id"
            )
            var pruned: [PrunedConflictCopy] = []
            for row in rows {
                let copy = try decodeNote(row)
                guard !protectedIDs.contains(copy.id),
                      let conflict = copy.conflict,
                      copy.revision == conflict.localRevision,
                      let original = try note(conflict.originalID),
                      original.deletedAt == nil,
                      copy.body == original.body
                else { continue }
                try mergeMissingLog(from: copy, into: original, at: date)
                try softDelete(copy, at: date)
                pruned.append(PrunedConflictCopy(copyID: copy.id, originalID: original.id))
            }
            return pruned
        }
    }

    /// 削除は deletedAt を設定した保存で、本文と添付の参照を保持する
    public func delete(_ id: NoteID, at date: Date = .now) throws {
        try database.transaction {
            guard let note = try note(id), note.deletedAt == nil else { return }
            try softDelete(note, at: date)
        }
    }

    /// 外部から取り込んだメモを作成・更新時刻を保って保存する。
    /// 同じ ID のメモが削除済みを含めて既に存在する場合は上書きせず false を返す
    public func importNote(id: NoteID, body: Body, createdAt: Date, modifiedAt: Date) throws -> Bool {
        guard body.json().count <= Body.maxEncodedBytes else { throw StoreError.bodyTooLarge }
        return try database.transaction {
            if try note(id) != nil { return false }
            let note = Note(id: id, body: body, revision: RevisionID(), createdAt: createdAt, modifiedAt: modifiedAt)
            try write(note)
            try markPending(note)
            return true
        }
    }

    public func note(_ id: NoteID) throws -> Note? {
        try database.rows("SELECT \(noteColumns) FROM note WHERE id = ?", [.text(id.description)])
            .first.map(decodeNote)
    }

    /// 全件を走査する。走査の時間が実測で 100 ms を超えた時点で FTS5 に変更する
    public func notes(matching query: String = "") throws -> [Note] {
        let terms = query.split(whereSeparator: \.isWhitespace).map { searchKey(String($0)) }
        let conditions = terms.map { _ in " AND instr(search_text, ?) > 0" }.joined()
        return try database.rows(
            "SELECT \(noteColumns) FROM note WHERE deleted_at IS NULL\(conditions) ORDER BY modified_at DESC, id",
            terms.map(SQLValue.text)
        ).map(decodeNote)
    }

    public func importAttachment(_ data: Data, typeIdentifier: String) throws -> Attachment {
        let attachment = Attachment(id: AttachmentID(contentOf: data), typeIdentifier: typeIdentifier)
        try storeBlob(data, as: attachment.id)
        return try database.transaction {
            try insert(attachment)
            return try self.attachment(attachment.id) ?? attachment
        }
    }

    public func attachment(_ id: AttachmentID) throws -> Attachment? {
        try database.rows("SELECT type_identifier FROM attachment WHERE id = ?", [.text(id.description)])
            .first.map { Attachment(id: id, typeIdentifier: try required($0[0].text)) }
    }

    public nonisolated func attachmentFile(_ id: AttachmentID) -> URL? {
        let file = blobFile(id)
        return FileManager.default.fileExists(atPath: file.path) ? file : nil
    }

    // MARK: - 内部の読み書き

    nonisolated func blobFile(_ id: AttachmentID) -> URL {
        blobs.appending(path: id.description)
    }

    /// tmp/ への書き込み、fsync、blobs/ への rename の順で確定する。途中で終了しても blobs/ に書きかけのファイルが残らない
    func storeBlob(_ data: Data, as id: AttachmentID) throws {
        let destination = blobFile(id)
        guard !FileManager.default.fileExists(atPath: destination.path) else { return }
        let file = temporary.appending(path: UUID().uuidString)
        try data.write(to: file)
        let handle = try FileHandle(forWritingTo: file)
        try handle.synchronize()
        try handle.close()
        try FileManager.default.moveItem(at: file, to: destination)
    }

    /// 既に行があれば、先に取り込んだ型の識別子を維持する
    func insert(_ attachment: Attachment) throws {
        try database.run("INSERT OR IGNORE INTO attachment (id, type_identifier) VALUES (?, ?)",
                         [.text(attachment.id.description), .text(attachment.typeIdentifier)])
        try database.run("INSERT OR IGNORE INTO sync_record (record_name, kind, pending) VALUES (?, 1, 0)",
                         [.text(attachment.id.description)])
    }

    func write(_ note: Note) throws {
        try database.run("INSERT OR REPLACE INTO note (\(noteColumns), search_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [
            .text(note.id.description),
            .text(String(decoding: note.body.json(), as: UTF8.self)),
            .text(note.revision.description),
            .integer(milliseconds(note.createdAt)),
            .integer(milliseconds(note.modifiedAt)),
            note.deletedAt.map { .integer(milliseconds($0)) } ?? .null,
            .optional(note.conflict?.originalID),
            .optional(note.conflict?.baseRevision),
            .optional(note.conflict?.serverRevision),
            .optional(note.conflict?.localRevision),
            .integer(note.isPinned ? 1 : 0), .optional(note.folder), .optional(note.agentFlag),
            .optional(note.agentStatus?.rawValue), .optional(note.sessionLink), .optional(note.parentID),
            .optional(note.agentLog), .text(searchKey(note.body.searchText)),
        ])
    }

    /// 呼び出し元のトランザクションの内側で、save の判定に従って保存する
    func applySave(_ body: Body, for id: NoteID, basedOn revision: RevisionID?, parentID: NoteID? = nil,
                   initialFolder: String? = nil, at date: Date) throws -> Saved {
        let existing = try note(id)
        // 自動保存が送信待ちを増加させないように、同じ本文の保存は何も変更しない
        if let existing, existing.deletedAt == nil, existing.body == body { return .unchanged(existing.revision) }
        let matchesRevision: Bool
        if let existing {
            matchesRevision = existing.revision == revision
                || (existing.deletedAt == nil && revision.map { isBodyEquivalentAncestor($0, of: existing.revision, for: id) } == true)
        } else {
            matchesRevision = true
        }
        guard let existing, !matchesRevision else {
            return .saved(try replace(existing, id: id, with: body, parentID: parentID, initialFolder: initialFolder, at: date))
        }
        // why: 同期の keepBoth は、端末の版を同じ版のままの複製に移し、元の ID をサーバーの版にする。
        // その版を読み込んだ編集画面への通知より先に届いた保存を、同じ衝突の 2 件目の複製にしない
        if let revision, let copy = try note(conflictCopyID(of: id, localRevision: revision)),
           copy.conflict?.originalID == id, copy.conflict?.localRevision == revision, copy.revision == revision {
            if copy.deletedAt == nil, copy.body == body { return .redirected(copy.id, copy.revision) }
            return .redirected(copy.id, try replace(copy, id: copy.id, with: body, at: date))
        }
        // 読み込んだ後に保存された別の版を、その版を見ていない本文で置換しない
        return .forked(try fork(body, of: existing, basedOn: revision, at: date))
    }

    /// 呼び出し元のトランザクションの内側で、メタデータを更新した Note を返す。値が変わらなければ版を進めない。
    /// modifiedAt は本文の最終編集時刻として維持し、ピン留め・フォルダ・ラベル変更で一覧の並び順を変えない
    func applyMetadata(to previous: Note, isPinned: Bool?, folder: String??, agentFlag: String??,
                       agentStatus: AgentStatus?? = nil, sessionLink: String?? = nil, agentLog: String?? = nil,
                       at date: Date) throws -> Note {
        var updated = previous
        if let isPinned { updated.isPinned = isPinned }
        if let folder { updated.folder = folder }
        if let agentFlag { updated.agentFlag = agentFlag }
        if let agentStatus { updated.agentStatus = agentStatus }
        if let sessionLink { updated.sessionLink = sessionLink == "" ? nil : sessionLink }
        if let agentLog {
            if let agentLog, agentLog.utf8.count > Note.maxAgentLogBytes {
                throw AgentWriteError.invalidArgument("作業ログは追記後の全文を UTF-8 で 16,384 バイト以内にしてください")
            }
            updated.agentLog = agentLog == "" ? nil : agentLog
        }
        guard updated != previous else { return previous }
        try captureBaseSnapshotIfNeeded(previous)
        updated.revision = RevisionID()
        try write(updated)
        try markPending(updated)
        recordBodyEquivalentAdvance(for: previous.id, from: previous.revision, to: updated.revision)
        return updated
    }

    /// 行の本文を置換して送信待ちにし、新しい版を返す。行が無ければ作成する
    func replace(_ existing: Note?, id: NoteID, with body: Body, parentID: NoteID? = nil,
                 initialFolder: String? = nil, at date: Date) throws -> RevisionID {
        if let existing { try captureBaseSnapshotIfNeeded(existing) }
        let note = Note(id: id, body: body, revision: RevisionID(), createdAt: existing?.createdAt ?? date,
                        modifiedAt: date, conflict: existing?.conflict, isPinned: existing?.isPinned ?? false,
                        folder: existing == nil ? initialFolder : existing?.folder, agentFlag: existing?.agentFlag,
                        agentStatus: existing?.agentStatus, sessionLink: existing?.sessionLink, agentLog: existing?.agentLog,
                        parentID: existing == nil ? parentID : existing?.parentID)
        try write(note)
        try markPending(note)
        clearBodyEquivalentAdvance(for: id)
        return note.revision
    }

    private func softDelete(_ existing: Note, at date: Date) throws {
        try captureBaseSnapshotIfNeeded(existing)
        var deleted = existing
        deleted.revision = RevisionID()
        deleted.deletedAt = date
        try write(deleted)
        try markPending(deleted)
        clearBodyEquivalentAdvance(for: existing.id)
    }

    /// 複製に原本にない作業ログ行があれば、可換マージで原本へ統合する
    private func mergeMissingLog(from copy: Note, into original: Note, at date: Date) throws {
        guard let copyLog = copy.agentLog, !copyLog.isEmpty else { return }
        let originalLines = Set((original.agentLog ?? "").split(whereSeparator: \.isNewline).map {
            $0.hasSuffix("\r") ? String($0.dropLast()) : String($0)
        }.filter { !$0.isEmpty })
        let copyLines = copyLog.split(whereSeparator: \.isNewline).map {
            $0.hasSuffix("\r") ? String($0.dropLast()) : String($0)
        }.filter { !$0.isEmpty }
        guard copyLines.contains(where: { !originalLines.contains($0) }) else { return }
        let merged = mergeAgentLog(original.agentLog, copyLog)
        guard merged != original.agentLog else { return }
        _ = try applyMetadata(to: original, isPinned: nil, folder: nil, agentFlag: nil, agentLog: .some(merged), at: date)
    }

    func recordBodyEquivalentAdvance(for id: NoteID, from previous: RevisionID, to next: RevisionID) {
        guard previous != next else { return }
        if let existing = bodyEquivalentAncestors[id], existing.current == previous {
            var ancestors = existing.ancestors
            ancestors.insert(previous)
            bodyEquivalentAncestors[id] = (current: next, ancestors: ancestors)
        } else {
            bodyEquivalentAncestors[id] = (current: next, ancestors: [previous])
        }
    }

    func clearBodyEquivalentAdvance(for id: NoteID) {
        bodyEquivalentAncestors[id] = nil
    }

    private func isBodyEquivalentAncestor(_ revision: RevisionID, of current: RevisionID, for id: NoteID) -> Bool {
        guard let entry = bodyEquivalentAncestors[id], entry.current == current else { return false }
        return entry.ancestors.contains(revision)
    }

    /// 本文を、元の行と同じ規則の ID と ConflictOrigin を持つ送信待ちの複製として書き込む
    private func fork(_ body: Body, of original: Note, basedOn revision: RevisionID?, at date: Date) throws -> NoteID {
        let local = RevisionID()
        let copy = Note(id: conflictCopyID(of: original.id, localRevision: local), body: body, revision: local,
                        createdAt: original.createdAt, modifiedAt: date,
                        conflict: ConflictOrigin(originalID: original.id, baseRevision: revision,
                                                 serverRevision: original.revision, localRevision: local),
                        isPinned: original.isPinned, folder: original.folder, agentFlag: original.agentFlag,
                        agentStatus: original.agentStatus, sessionLink: original.sessionLink, agentLog: original.agentLog,
                        parentID: original.parentID)
        try write(copy)
        try markPending(copy)
        return copy.id
    }

    func markPending(_ note: Note) throws {
        try database.run("""
            INSERT INTO sync_record (record_name, kind, pending) VALUES (?, 0, 1)
            ON CONFLICT (record_name) DO UPDATE SET pending = 1
            """, [.text(note.id.description)])
    }

    private func decodeNote(_ row: [SQLValue]) throws -> Note {
        let conflict = try row[6].text.map { original in
            ConflictOrigin(originalID: try required(NoteID(original)),
                           baseRevision: row[7].text.flatMap(RevisionID.init),
                           serverRevision: try required(row[8].text.flatMap(RevisionID.init)),
                           localRevision: try required(row[9].text.flatMap(RevisionID.init)))
        }
        return Note(id: try required(row[0].text.flatMap(NoteID.init)),
                    body: try Body(json: Data(required(row[1].text).utf8), formatVersion: Body.formatVersion),
                    revision: try required(row[2].text.flatMap(RevisionID.init)),
                    createdAt: date(milliseconds: try required(row[3].integer)),
                    modifiedAt: date(milliseconds: try required(row[4].integer)),
                    deletedAt: row[5].integer.map(date(milliseconds:)),
                    conflict: conflict, isPinned: row[10].integer == 1, folder: row[11].text, agentFlag: row[12].text,
                    agentStatus: row[13].text.flatMap(AgentStatus.init(rawValue:)), sessionLink: row[14].text,
                    agentLog: row[16].text, parentID: row[15].text.flatMap(NoteID.init))
    }
}

private let noteColumns = """
    id, body, revision, created_at, modified_at, deleted_at,
    conflict_original_id, conflict_base_revision, conflict_server_revision, conflict_local_revision,
    is_pinned, folder, agent_flag, agent_status, session_link, parent_id, agent_log
    """

/// 大文字と小文字、全角と半角を統一する。半角の濁点は結合文字に分解されるので、NFC で合成し直す
private func searchKey(_ string: String) -> String {
    string.folding(options: [.caseInsensitive, .widthInsensitive], locale: nil).precomposedStringWithCanonicalMapping
}

/// Note の時刻はミリ秒に切り捨て済みなので、最も近い整数への丸めで値を失わない
private func milliseconds(_ date: Date) -> Int64 {
    Int64((date.timeIntervalSince1970 * 1000).rounded())
}

private func date(milliseconds: Int64) -> Date {
    Date(timeIntervalSince1970: Double(milliseconds) / 1000)
}
