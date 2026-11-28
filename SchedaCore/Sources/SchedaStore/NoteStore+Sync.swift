import Foundation
import SchedaModel

extension NoteStore {
    public func pendingItems() throws -> [SyncItem] {
        // kind の 1 は添付。添付を、参照するメモより先に返す
        try database.rows("SELECT record_name, kind FROM sync_record WHERE \(isPending) ORDER BY kind DESC, record_name")
            .map { row in
            let name = try required(row[0].text)
            return try row[1].integer == 1 ? .attachment(required(AttachmentID(name))) : .note(required(NoteID(name)))
        }
    }

    public func beginSend(_ item: SyncItem) throws -> Outgoing? {
        try database.transaction {
            let rows = try database.rows(
                "SELECT system_fields FROM sync_record WHERE record_name = ? AND \(isPending)", [.text(item.recordName)])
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
            if keepsLocal {
                // 結果が未確定の送信を残す。全行を消すと、その送信が後から戻った時点で他の端末の編集と誤認する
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
        // 添付の行は実体と同時にだけ存在させる。実体の無い行を受理済みにすると、再送信で存在しないファイルを返す
        guard attachmentFile(attachment.id) != nil else { throw StoreError.attachmentFileMissing }
        try database.transaction {
            try insert(attachment)
            try database.run("UPDATE sync_record SET system_fields = ? WHERE record_name = ?",
                             [.blob(systemFields), .text(attachment.id.description)])
        }
    }

    public func markUnreadable(_ id: NoteID) throws {
        try database.run("UPDATE sync_record SET unreadable = 1 WHERE record_name = ?", [.text(id.description)])
    }

    public func forgetServerVersions(of items: [SyncItem]?) throws {
        // 読めない版の保留も解除する。システムフィールドの無い保存は、サーバーに record が残っていれば
        // serverRecordChanged で失敗するので、読めない版を上書きしない
        let forget = """
            UPDATE sync_record SET pending = (pending OR (kind = 0 AND system_fields IS NOT NULL)),
              unreadable = 0, system_fields = NULL
            """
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

    /// 最初に照合したアカウントを保存し、以後はそのアカウントだけを受理する。
    /// アカウントを保存していないのに同期した痕跡がある場合は、別の環境から持ち込んだストアで、
    /// 痕跡のアカウントが分からないので受理しない
    public func admitSyncAccount(_ name: String) throws -> Bool {
        try database.transaction {
            if let admitted = try meta("sync_account") { return admitted == Data(name.utf8) }
            // why: forgetServerVersions はシステムフィールドだけを消去し、サーバーの版を残す。
            // 送信の開始とエンジンの状態の保存は、受理の応答より先に記録される
            guard try database.rows("""
                SELECT 1 FROM sync_record WHERE system_fields IS NOT NULL OR server_revision IS NOT NULL
                UNION ALL SELECT 1 FROM sent_revision
                UNION ALL SELECT 1 FROM meta WHERE key = 'engine_state'
                LIMIT 1
                """).isEmpty
            else { return false }
            try database.run("INSERT INTO meta (key, value) VALUES ('sync_account', ?)", [.blob(Data(name.utf8))])
            return true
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

/// メモの送信待ちは pending の列が保持する。添付の送信待ちは保持せず、未受理の添付をメモが参照しているかどうかから求める。
/// 保持すると、参照の追加と消去のたびに更新が必要になり、参照と一致しない状態が発生する
private let isPending = """
    ((kind = 0 AND pending = 1 AND unreadable = 0) OR (kind = 1 AND system_fields IS NULL AND EXISTS (
        SELECT 1 FROM note, json_each(note.body) AS run
        WHERE json_extract(run.value, '$.image') = sync_record.record_name)))
    """

extension SyncItem {
    var recordName: String {
        switch self {
        case .note(let id): id.description
        case .attachment(let id): id.description
        }
    }
}
