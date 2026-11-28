import Foundation
import SchedaModel

extension NoteStore {
    public func pendingItems() throws -> [SyncItem] {
        // kind の 1 は添付。添付を、参照するメモより先に返す
        try database.rows("""
            SELECT record_name, kind FROM sync_record WHERE pending = 1 AND unreadable = 0
            ORDER BY kind DESC, record_name
            """).map { row in
            let name = try required(row[0].text)
            return try row[1].integer == 1 ? .attachment(required(AttachmentID(name))) : .note(required(NoteID(name)))
        }
    }

    public func beginSend(_ item: SyncItem) throws -> Outgoing? {
        try database.transaction {
            let rows = try database.rows(
                "SELECT system_fields FROM sync_record WHERE record_name = ? AND pending = 1 AND unreadable = 0",
                [.text(item.recordName)])
            guard let row = rows.first else { return nil }
            switch item {
            case .note(let id):
                let note = try required(self.note(id))
                try database.run("INSERT OR IGNORE INTO sent_revision (record_name, revision) VALUES (?, ?)",
                                 [.text(item.recordName), .text(note.revision.description)])
                return .note(note, systemFields: row[0].blob)
            case .attachment(let id):
                let attachment = try required(self.attachment(id))
                return .attachment(attachment, file: blobFile(id), systemFields: row[0].blob)
            }
        }
    }

    /// 受信、送信の成功、送信の衝突の 3 つの経路が通過する。判定と書き込みを 1 つのトランザクションにして、
    /// 途中の終了で版が増加しないようにする
    public func applyServer(_ note: Note, systemFields: Data) throws -> Applied {
        try database.transaction {
            let local = try localState(of: note.id)
            let resolution = resolve(local: local, server: note)
            let keepsLocal = resolution == .keepLocal
            if !keepsLocal { try write(note) }
            try database.run("""
                INSERT INTO sync_record (record_name, kind, pending, system_fields, server_revision)
                VALUES (?, 0, ?, ?, ?)
                ON CONFLICT (record_name) DO UPDATE SET pending = excluded.pending, unreadable = 0,
                  system_fields = excluded.system_fields, server_revision = excluded.server_revision
                """, [.text(note.id.description), .integer(keepsLocal ? 1 : 0), .blob(systemFields),
                      .text(note.revision.description)])
            if keepsLocal, local?.sentRevisions.contains(note.revision) == true {
                // 規則 4。受理された送信の 1 行だけを消し、結果が未確定の後の送信を残す
                try database.run("DELETE FROM sent_revision WHERE record_name = ? AND revision = ?",
                                 [.text(note.id.description), .text(note.revision.description)])
            } else {
                try database.run("DELETE FROM sent_revision WHERE record_name = ?", [.text(note.id.description)])
            }

            switch resolution {
            case .takeServer:
                return .tookServer
            case .keepLocal:
                return .keptLocal
            case .keepBoth(let copy):
                // 削除済みの行を含めて既存の複製を残す。利用者が複製を編集した後の再処理で、編集を上書きしないため
                if try self.note(copy.id) == nil {
                    try write(copy)
                    try markPending(copy)
                }
                return .keptBoth(copy: copy.id)
            }
        }
    }

    public func applyServer(_ attachment: Attachment, file: URL?, systemFields: Data) throws {
        if let file, attachmentFile(attachment.id) == nil {
            let data = try Data(contentsOf: file)
            guard AttachmentID(contentOf: data) == attachment.id else { throw StoreError.attachmentHashMismatch }
            try storeBlob(data, as: attachment.id)
        }
        try database.transaction {
            try insert(attachment)
            try database.run("UPDATE sync_record SET pending = 0, system_fields = ? WHERE record_name = ?",
                             [.blob(systemFields), .text(attachment.id.description)])
        }
    }

    public func markUnreadable(_ id: NoteID) throws {
        try database.run("UPDATE sync_record SET unreadable = 1 WHERE record_name = ?", [.text(id.description)])
    }

    public func forgetServerVersions(of items: [SyncItem]?) throws {
        // サーバーが保持していた record だけを再送信する。どのメモも参照していない添付は送信しない
        let forget = "UPDATE sync_record SET pending = (pending OR system_fields IS NOT NULL), system_fields = NULL"
        try database.transaction {
            guard let items else { return try database.run(forget) }
            for item in items {
                try database.run(forget + " WHERE record_name = ?", [.text(item.recordName)])
            }
        }
    }

    public func engineState() throws -> Data? {
        let format = try meta("engine_state_format").flatMap { Int(String(decoding: $0, as: UTF8.self)) }
        // 古い本文の版のエンジンの状態は、そのビルドが読めなかった record を再取得しない
        guard let format, format >= Body.formatVersion else { return nil }
        return try meta("engine_state")
    }

    public func setEngineState(_ data: Data?) throws {
        try database.transaction {
            guard let data else {
                return try database.run("DELETE FROM meta WHERE key IN ('engine_state', 'engine_state_format')")
            }
            try database.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('engine_state', ?)", [.blob(data)])
            try database.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('engine_state_format', ?)",
                             [.blob(Data(String(Body.formatVersion).utf8))])
        }
    }

    private func localState(of id: NoteID) throws -> LocalState? {
        guard let note = try self.note(id) else { return nil }
        let record = try required(database.rows(
            "SELECT pending, server_revision FROM sync_record WHERE record_name = ?", [.text(id.description)]).first)
        let sent = try database.rows("SELECT revision FROM sent_revision WHERE record_name = ?", [.text(id.description)])
        return LocalState(note: note,
                          hasPendingChange: record[0].integer == 1,
                          baseRevision: record[1].text.flatMap(RevisionID.init),
                          sentRevisions: Set(try sent.map { try required($0[0].text.flatMap(RevisionID.init)) }))
    }

    private func meta(_ key: String) throws -> Data? {
        try database.rows("SELECT value FROM meta WHERE key = ?", [.text(key)]).first?.first?.blob
    }
}

extension SyncItem {
    var recordName: String {
        switch self {
        case .note(let id): id.description
        case .attachment(let id): id.description
        }
    }
}
