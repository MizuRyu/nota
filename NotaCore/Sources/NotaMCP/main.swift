import Darwin
import Foundation
import NotaModel
import SQLite3

// MARK: - エクスポート読み取りストア（読み取り専用）

private struct MCPErrorPayload: Error {
    let code: String
    let message: String
    let retryable: Bool

    var dict: [String: Any] {
        ["code": code, "message": message, "retryable": retryable]
    }
}

/// 索引の形式。読み取りに必要な `note` の列
private let schemaVersion = "6"
private let requiredColumns: Set<String> = [
    "id", "path", "title", "body", "created", "modified", "conflict_of", "is_pinned", "folder", "agent_flag", "revision",
    "agent_status", "session_link", "parent_id", "agent_log",
]
private let requiredEdgeColumns: Set<String> = ["src_id", "dst_id", "kind"]
private let summaryColumns = "id, title, created, modified, conflict_of, is_pinned, folder, agent_flag, revision, agent_status, session_link, parent_id"

private enum Binding {
    case text(String)
    case integer(Int)
}

private func denied(_ message: String) -> MCPErrorPayload {
    MCPErrorPayload(code: "PERMISSION_DENIED", message: message, retryable: false)
}

private let exportMissing = MCPErrorPayload(
    code: "EXPORT_UNAVAILABLE", message: "Nota のエクスポート（~/.local/share/nota/export）が見つかりません。アプリで書き出しを実行してください。",
    retryable: false)

private func unsupported(_ detail: String) -> MCPErrorPayload {
    MCPErrorPayload(code: "UNSUPPORTED_EXPORT", message: "\(detail)Nota アプリを最新版に更新し、書き出しをやり直してください。", retryable: false)
}

/// `directory` の中の `name` を、リンクをたどらずに開く。存在しなければ nil を返す。
/// 種別と所有者は開いた記述子で確認し、確認の後に別の項目へ置換されても、確認した項目だけを読む
private func openOwned(_ name: String, in directory: Int32, isDirectory: Bool) throws -> Int32? {
    // why: 通常ファイルの確認の前に FIFO を開くと、書き込む側が現れるまで open が戻らない
    let flags = O_RDONLY | O_NOFOLLOW | O_CLOEXEC | (isDirectory ? O_DIRECTORY : O_NONBLOCK)
    let descriptor = openat(directory, name, flags)
    guard descriptor >= 0 else {
        switch errno {
        case ENOENT: return nil
        case ELOOP, ENOTDIR, EACCES, EPERM: throw denied("\(name) がリンクか想定外の種別のため、読み取りを拒否しました。")
        default: throw MCPErrorPayload(code: "EXPORT_UNAVAILABLE", message: "\(name) を開けません（errno=\(errno)）。", retryable: true)
        }
    }
    var status = stat()
    guard fstat(descriptor, &status) == 0, status.st_mode & S_IFMT == (isDirectory ? S_IFDIR : S_IFREG),
          status.st_uid == getuid() else {
        close(descriptor)
        throw denied("\(name) の種別または所有者が想定と異なるため、読み取りを拒否しました。")
    }
    return descriptor
}

private func readAll(_ descriptor: Int32) -> Data? {
    var data = Data()
    var buffer = [UInt8](repeating: 0, count: 65_536)
    while true {
        let count = read(descriptor, &buffer, buffer.count)
        if count < 0, errno == EINTR { continue }
        guard count >= 0 else { return nil }
        if count == 0 { return data }
        data.append(contentsOf: buffer[..<count])
    }
}

/// front matter の `id` と `revision`。書き出しは値を引用符なしの 1 行で出力する
private func frontMatter(of markdown: String) -> (id: String?, revision: String?) {
    guard markdown.hasPrefix("---\n") else { return (nil, nil) }
    var id: String?, revision: String?
    for line in markdown.dropFirst(4).split(separator: "\n", maxSplits: 16, omittingEmptySubsequences: false) {
        if line == "---" { break }
        if line.hasPrefix("id: ") { id = String(line.dropFirst(4)) }
        if line.hasPrefix("revision: ") { revision = String(line.dropFirst(10)) }
    }
    return (id, revision)
}

private final class ExportReader {
    let root: URL

    init() {
        if let env = ProcessInfo.processInfo.environment["NOTA_EXPORT_DIR"], !env.isEmpty {
            self.root = URL(fileURLWithPath: (env as NSString).expandingTildeInPath, isDirectory: true)
        } else {
            self.root = FileManager.default.homeDirectoryForCurrentUser.appending(path: ".local/share/nota/export", directoryHint: .isDirectory)
        }
    }

    /// 索引を 1 つの読み取りのトランザクションで読む。body はメタ情報と同じ時点の行を読み、
    /// 出力先のディレクトリの記述子からメモのファイルを開く
    private func withIndex<T>(_ body: (_ db: OpaquePointer, _ exportedAt: String, _ rootDescriptor: Int32) throws -> T) throws -> T {
        guard let rootDescriptor = try openOwned(root.path, in: AT_FDCWD, isDirectory: true) else { throw exportMissing }
        defer { close(rootDescriptor) }
        guard let marker = try openOwned(".nota-export", in: rootDescriptor, isDirectory: false) else { throw exportMissing }
        close(marker)
        guard let index = try openOwned("index.sqlite", in: rootDescriptor, isDirectory: false) else { throw exportMissing }
        // why: プロセスがファイルの記述子を 1 つ閉じると、同じファイルの fcntl のロックがすべて外れる。SQLite の接続を閉じた後に閉じる
        defer { close(index) }
        // why: /dev/fd/N では SQLite が同ディレクトリの index.sqlite-journal（異常終了時のホットジャーナル）を検出できない。
        // 検証済み rootDescriptor 基準でジャーナルの有無を前後照合することで、TOCTOU ゼロの記述子読取と未コミット検出を両立する
        try ensureNoJournal(in: rootDescriptor)
        var db: OpaquePointer?
        let rc = sqlite3_open_v2("/dev/fd/\(index)", &db, SQLITE_OPEN_READONLY, nil)
        defer { sqlite3_close_v2(db) }
        guard rc == SQLITE_OK, let db else {
            throw MCPErrorPayload(code: "EXPORT_UNAVAILABLE", message: "index.sqlite を開けません（code=\(rc)）", retryable: true)
        }
        sqlite3_busy_timeout(db, 3000)
        guard sqlite3_exec(db, "BEGIN", nil, nil, nil) == SQLITE_OK else { throw failure(db) }
        do {
            // validate 内の最初の SELECT で SQLite が SHARED ロックを取得するため、ロック保持中にジャーナル不在を確認する
            let exportedAt = try validate(db)
            try ensureNoJournal(in: rootDescriptor)
            let result = try body(db, exportedAt, rootDescriptor)
            try ensureNoJournal(in: rootDescriptor)
            guard sqlite3_exec(db, "COMMIT", nil, nil, nil) == SQLITE_OK else { throw failure(db) }
            return result
        } catch {
            sqlite3_exec(db, "ROLLBACK", nil, nil, nil)
            throw error
        }
    }

    private func ensureNoJournal(in rootDescriptor: Int32) throws {
        var journal = stat()
        if fstatat(rootDescriptor, "index.sqlite-journal", &journal, AT_SYMLINK_NOFOLLOW) == 0 || errno != ENOENT {
            throw MCPErrorPayload(code: "EXPORT_INCONSISTENT",
                                  message: "索引のジャーナルが残っているため読み取れません。再エクスポート後に再試行してください。",
                                  retryable: true)
        }
    }

    /// 対応する版の索引であることを確認し、書き出しの時刻を返す
    private func validate(_ db: OpaquePointer) throws -> String {
        var meta: [String: String] = [:]
        do {
            try query(db, "SELECT key, value FROM meta", []) { stmt in
                if let key = text(stmt, 0), let value = text(stmt, 1) { meta[key] = value }
            }
        } catch let error as MCPErrorPayload where error.code == "STORE_ERROR" {
            throw unsupported("索引に meta テーブルがありません。")
        }
        guard meta["schema_version"] == schemaVersion else {
            throw unsupported("非対応の索引の形式（schema_version=\(meta["schema_version"] ?? "なし")）です。")
        }
        for (table, required) in [("note", requiredColumns), ("edge", requiredEdgeColumns)] {
            var columns: Set<String> = []
            try query(db, "PRAGMA table_info(\(table))", []) { stmt in
                if let name = text(stmt, 1) { columns.insert(name) }
            }
            let missing = required.subtracting(columns)
            guard missing.isEmpty else {
                throw unsupported("索引の \(table) に必須の列（\(missing.sorted().joined(separator: ", "))）がありません。")
            }
        }
        return meta["exported_at"] ?? ""
    }

    /// 文を実行し、行ごとに row を呼ぶ
    private func query(_ db: OpaquePointer, _ sql: String, _ bindings: [Binding], row: (OpaquePointer) -> Void) throws {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let stmt else { throw failure(db) }
        defer { sqlite3_finalize(stmt) }
        // SQLITE_TRANSIENT。Swift の文字列は呼び出しの後に解放されるので、SQLite に複製させる
        let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        for (offset, binding) in bindings.enumerated() {
            let index = Int32(offset + 1)
            switch binding {
            case .text(let value): sqlite3_bind_text(stmt, index, value, Int32(value.utf8.count), transient)
            case .integer(let value): sqlite3_bind_int64(stmt, index, Int64(value))
            }
        }
        var code = sqlite3_step(stmt)
        while code == SQLITE_ROW {
            row(stmt)
            code = sqlite3_step(stmt)
        }
        guard code == SQLITE_DONE else { throw failure(db) }
    }

    private func failure(_ db: OpaquePointer) -> MCPErrorPayload {
        let code = sqlite3_errcode(db)
        if code == SQLITE_BUSY || code == SQLITE_LOCKED {
            return MCPErrorPayload(code: "BUSY", message: "書き出し中のため索引を読み取れません。", retryable: true)
        }
        if code == SQLITE_READONLY || code == SQLITE_CORRUPT || code == SQLITE_NOTADB {
            return MCPErrorPayload(code: "EXPORT_INCONSISTENT", message: "索引が不整合または復旧待ちの状態です。再エクスポート後に再試行してください。", retryable: true)
        }
        return MCPErrorPayload(code: "STORE_ERROR", message: "索引の読み取りに失敗しました（\(String(cString: sqlite3_errmsg(db)))）。", retryable: false)
    }

    /// `summaryColumns` の順の列から、メモの概要を作る
    private func summary(from stmt: OpaquePointer) -> [String: Any] {
        let id = text(stmt, 0) ?? ""
        return [
            "id": id,
            "revision": text(stmt, 8) ?? "",
            "title": text(stmt, 1) ?? "",
            "created": text(stmt, 2) ?? "",
            "modified": text(stmt, 3) ?? "",
            "conflict_of": text(stmt, 4) ?? NSNull(),
            "is_pinned": sqlite3_column_int64(stmt, 5) != 0,
            "folder": text(stmt, 6) ?? NSNull(),
            "agent_flag": text(stmt, 7) ?? NSNull(),
            "agent_status": text(stmt, 9) ?? NSNull(),
            "session_link": text(stmt, 10) ?? NSNull(),
            "parent_id": text(stmt, 11) ?? NSNull(),
            "uri": "nota://notes/\(id)",
        ]
    }

    private func clampLimit(_ raw: Any?) throws -> Int {
        guard let raw else { return 50 }
        guard let num = raw as? Int, (1...100).contains(num) else {
            throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "limit は 1〜100 の整数で指定してください。", retryable: false)
        }
        return num
    }

    private func clampOffset(_ raw: Any?) throws -> Int {
        guard let raw else { return 0 }
        guard let num = raw as? Int, num >= 0 else {
            throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "offset は 0 以上の整数で指定してください。", retryable: false)
        }
        return num
    }

    /// 1 件多く取得して、次のページの有無を判定する。args が nil の CLI は同じ索引から全件取得する
    private func page(_ sql: String, _ bindings: [Binding], args: [String: Any]?,
                      precondition: ((OpaquePointer) throws -> Void)? = nil,
                      item: @escaping (OpaquePointer) -> [String: Any]?) throws -> [String: Any] {
        let limit = try args.map { try clampLimit($0["limit"]) }
        let offset = try clampOffset(args?["offset"])
        return try withIndex { db, exportedAt, _ in
            try precondition?(db)
            var items: [[String: Any]] = []
            let count = limit.map { $0 + 1 } ?? -1
            try query(db, sql + " LIMIT ? OFFSET ?", bindings + [.integer(count), .integer(offset)]) { stmt in
                if let value = item(stmt) { items.append(value) }
            }
            var nextOffset: Any = NSNull()
            if let limit, items.count > limit {
                items.removeLast()
                // 行が返るのは offset が行数より小さい場合だけなので、加算は桁あふれしない
                nextOffset = offset + limit
            }
            return ["items": items, "next_offset": nextOffset, "exported_at": exportedAt]
        }
    }

    func listNotes(args: [String: Any]) throws -> [String: Any] {
        var clauses: [String] = []
        var bindings: [Binding] = []

        if args.keys.contains("folder") {
            if args["folder"] is NSNull {
                clauses.append("folder IS NULL")
            } else if let f = args["folder"] as? String {
                clauses.append("folder = ?")
                bindings.append(.text(f))
            } else {
                throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "folder は文字列または null で指定してください。", retryable: false)
            }
        }
        if args.keys.contains("is_pinned") {
            guard let pinned = args["is_pinned"] as? Bool else {
                throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "is_pinned は真偽値で指定してください。", retryable: false)
            }
            clauses.append("is_pinned = \(pinned ? 1 : 0)")
        }
        if args.keys.contains("agent_flag") {
            if args["agent_flag"] is NSNull {
                clauses.append("agent_flag IS NULL")
            } else if let flag = args["agent_flag"] as? String {
                clauses.append("agent_flag = ?")
                bindings.append(.text(flag))
            } else {
                throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "agent_flag は文字列または null で指定してください。", retryable: false)
            }
        }
        let whereSQL = clauses.isEmpty ? "" : "WHERE " + clauses.joined(separator: " AND ")
        return try page("SELECT \(summaryColumns) FROM note \(whereSQL) ORDER BY modified DESC, id ASC", bindings,
                        args: args, item: summary)
    }

    func listTodos(args: [String: Any]?) throws -> [String: Any] {
        try page("""
            SELECT id, body, created, revision, agent_status FROM note
            WHERE folder = ? AND conflict_of IS NULL AND (agent_status IS NULL OR agent_status != 'done')
            ORDER BY created DESC, id ASC
            """, [.text(Note.todoFolder)], args: args) { stmt in
            let fields = Note.todoFields(in: text(stmt, 1) ?? "")
            return [
                "id": text(stmt, 0) ?? "",
                "title": String(fields.title),
                "description": String(fields.description),
                "created": text(stmt, 2) ?? "",
                "revision": text(stmt, 3) ?? "",
                "agent_status": text(stmt, 4) ?? NSNull(),
            ]
        }
    }

    func searchNotes(args: [String: Any]) throws -> [String: Any] {
        guard let rawQuery = args["query"] as? String,
              !rawQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "query に空でない文字列を指定してください。", retryable: false)
        }
        let columns = summaryColumns.split(separator: ", ").map { "n.\($0)" }.joined(separator: ", ")
        if rawQuery.unicodeScalars.count >= 3 {
            let escaped = rawQuery.replacingOccurrences(of: "\"", with: "\"\"")
            return try page("""
                SELECT \(columns) FROM note n
                JOIN note_fts f ON n.id = f.id
                WHERE note_fts MATCH ?
                ORDER BY n.modified DESC, n.id ASC
                """, [.text("\"\(escaped)\"")], args: args, item: summary)
        }
        return try page("""
            SELECT \(columns) FROM note n
            JOIN note_fts f ON n.id = f.id
            WHERE instr(f.body, ?) > 0 OR instr(f.title, ?) > 0
            ORDER BY n.modified DESC, n.id ASC
            """, [.text(rawQuery), .text(rawQuery)], args: args, item: summary)
    }

    /// `id` のメモへ辺を持つメモ。同じメモからの複数の種別の辺は 1 件にまとめ、`relations` に並べる
    func listBacklinks(args: [String: Any]) throws -> [String: Any] {
        guard let rawID = args["id"] as? String, let noteID = NoteID(rawID) else {
            throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "id は小文字の UUID で指定してください。", retryable: false)
        }
        let id = noteID.description
        let columns = summaryColumns.split(separator: ", ").map { "n.\($0)" }.joined(separator: ", ")
        // why: relations の位置は summaryColumns の直後。group_concat の順序は保証されないので、取り出した後に並べる
        return try page("""
            SELECT \(columns), group_concat(e.kind) FROM edge e
            JOIN note n ON n.id = e.src_id
            WHERE e.dst_id = ?
            GROUP BY n.id
            ORDER BY n.modified DESC, n.id ASC
            """, [.text(id)], args: args, precondition: { db in
            var exists = false
            try self.query(db, "SELECT 1 FROM note WHERE id = ?", [.text(id)]) { _ in exists = true }
            guard exists else { throw MCPErrorPayload(code: "NOT_FOUND", message: "指定されたメモが見つかりません。", retryable: false) }
        }) { stmt in
            var item = self.summary(from: stmt)
            item["relations"] = (text(stmt, 12) ?? "").split(separator: ",").map(String.init).sorted()
            return item
        }
    }

    private enum Lookup {
        case found([String: Any])
        case missing
        /// 索引の行と Markdown のファイルの版が一致しない。書き出しの途中で、ファイルが索引より先に更新された状態
        case inconsistent
    }

    func readNote(id rawID: String) throws -> [String: Any] {
        guard let noteID = NoteID(rawID) else {
            throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "id は小文字の UUID で指定してください。", retryable: false)
        }
        let id = noteID.description
        // why: 書き出しは Markdown のファイルを索引より先に更新するので、一致しなければ索引の更新の後にもう 1 度だけ読む
        for _ in 0..<2 {
            switch try lookup(id) {
            case .found(let result): return result
            case .missing: throw MCPErrorPayload(code: "NOT_FOUND", message: "指定されたメモが見つかりません。", retryable: false)
            case .inconsistent: continue
            }
        }
        throw MCPErrorPayload(code: "EXPORT_INCONSISTENT", message: "索引と Markdown ファイルの版が一致しません。書き出しの完了後に再試行してください。", retryable: true)
    }

    private func lookup(_ id: String) throws -> Lookup {
        try withIndex { db, exportedAt, rootDescriptor in
            var row: (summary: [String: Any], path: String?)?
            try query(db, "SELECT \(summaryColumns), path, agent_log FROM note WHERE id = ?", [.text(id)]) { stmt in
                var note = summary(from: stmt)
                note["agent_log"] = text(stmt, 13) ?? NSNull()
                row = (note, text(stmt, 12))
            }
            guard let row else { return .missing }
            guard row.path == "notes/\(id).md" else { throw denied("不正なパス参照を拒否しました。") }
            guard let notes = try openOwned("notes", in: rootDescriptor, isDirectory: true) else { return .inconsistent }
            defer { close(notes) }
            guard let file = try openOwned("\(id).md", in: notes, isDirectory: false) else { return .inconsistent }
            defer { close(file) }
            guard let data = readAll(file), let markdown = String(data: data, encoding: .utf8) else { return .inconsistent }
            let header = frontMatter(of: markdown)
            guard header.id == id, header.revision == row.summary["revision"] as? String else { return .inconsistent }
            return .found(["note": row.summary, "markdown": markdown, "exported_at": exportedAt])
        }
    }

    func listFolders(args: [String: Any]) throws -> [String: Any] {
        try page("SELECT folder, COUNT(*) FROM note WHERE folder IS NOT NULL GROUP BY folder ORDER BY folder ASC", [],
                 args: args) { stmt in
            text(stmt, 0).map { ["folder": $0, "count": Int(sqlite3_column_int64(stmt, 1))] }
        }
    }

    func listAgentQueue(args: [String: Any]) throws -> [String: Any] {
        let specificFlag = args["agent_flag"] as? String
        if args.keys.contains("agent_flag"), specificFlag == nil {
            throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "agent_flag は文字列で指定してください。", retryable: false)
        }
        let flag = specificFlag != nil ? "agent_flag = ?" : "agent_flag IS NOT NULL"
        return try page("""
                        SELECT \(summaryColumns) FROM note
                        WHERE \(flag) AND conflict_of IS NULL AND (agent_status IS NULL OR agent_status != 'done')
                        ORDER BY modified DESC, id ASC
                        """,
                        specificFlag.map { [.text($0)] } ?? [], args: args, item: summary)
    }
}

private func text(_ stmt: OpaquePointer, _ column: Int32) -> String? {
    sqlite3_column_text(stmt, column).map {
        String(decoding: UnsafeBufferPointer(start: $0, count: Int(sqlite3_column_bytes(stmt, column))), as: UTF8.self)
    }
}

// MARK: - MCP JSON-RPC 2.0 サーバー（stdio）

private let uuidSchema: [String: Any] = ["type": "string", "format": "uuid", "description": "小文字の UUID"]
private let nullableStringSchema: [String: Any] = ["type": ["string", "null"]]

private let noteSummarySchema: [String: Any] = [
    "type": "object",
    "additionalProperties": false,
    "required": ["id", "revision", "title", "created", "modified", "conflict_of", "is_pinned", "folder", "agent_flag", "parent_id", "uri"],
    "properties": [
        "id": uuidSchema,
        "revision": uuidSchema,
        "title": ["type": "string"],
        "created": ["type": "string", "format": "date-time"],
        "modified": ["type": "string", "format": "date-time"],
        "conflict_of": ["type": ["string", "null"], "format": "uuid"],
        "is_pinned": ["type": "boolean"],
        "folder": nullableStringSchema,
        "agent_flag": nullableStringSchema,
        "agent_status": [
            "type": ["string", "null"], "enum": ["investigating", "working", "needs_answer", "done", NSNull()],
        ] as [String: Any],
        "session_link": nullableStringSchema,
        "parent_id": [
            "type": ["string", "null"], "format": "uuid",
            "description": "切り出し元のメモの ID。切り出されたメモでなければ null。",
        ] as [String: Any],
        "uri": ["type": "string"],
    ] as [String: Any],
]

private func pageSchema(of item: [String: Any]) -> [String: Any] {
    [
        "type": "object",
        "additionalProperties": false,
        "required": ["items", "next_offset", "exported_at"],
        "properties": [
            "items": ["type": "array", "items": item] as [String: Any],
            "next_offset": ["type": ["integer", "null"], "minimum": 0] as [String: Any],
            "exported_at": ["type": "string"],
        ] as [String: Any],
    ]
}

private let backlinkSchema: [String: Any] = {
    var schema = noteSummarySchema
    schema["required"] = (noteSummarySchema["required"] as! [String]) + ["relations"]
    var properties = noteSummarySchema["properties"] as! [String: Any]
    properties["relations"] = [
        "type": "array", "items": ["enum": ["link", "parent"]] as [String: Any], "minItems": 1, "uniqueItems": true,
    ] as [String: Any]
    schema["properties"] = properties
    return schema
}()

private let todoSchema: [String: Any] = [
    "type": "object",
    "additionalProperties": false,
    "required": ["id", "title", "description", "created", "revision", "agent_status"],
    "properties": [
        "id": uuidSchema,
        "title": ["type": "string"],
        "description": ["type": "string"],
        "created": ["type": "string", "format": "date-time"],
        "revision": uuidSchema,
        "agent_status": nullableStringSchema,
    ] as [String: Any],
]

private let folderSchema: [String: Any] = [
    "type": "object",
    "additionalProperties": false,
    "required": ["folder", "count"],
    "properties": ["folder": ["type": "string"], "count": ["type": "integer", "minimum": 1]] as [String: Any],
]

private let noteDetailSchema: [String: Any] = {
    var schema = noteSummarySchema
    schema["required"] = (noteSummarySchema["required"] as! [String]) + ["agent_log"]
    var properties = noteSummarySchema["properties"] as! [String: Any]
    properties["agent_log"] = nullableStringSchema
    schema["properties"] = properties
    return schema
}()

private let readNoteOutputSchema: [String: Any] = [
    "type": "object",
    "additionalProperties": false,
    "required": ["note", "markdown", "exported_at"],
    "properties": ["note": noteDetailSchema, "markdown": ["type": "string"], "exported_at": ["type": "string"]] as [String: Any],
]

private let toolDefinitions: [[String: Any]] = [
    [
        "name": "nota_list_notes",
        "description": "Nota のメモ一覧を条件（フォルダ・ピン留め・オートメーションラベル）で絞り込んで取得する。",
        "inputSchema": [
            "type": "object",
            "additionalProperties": false,
            "properties": [
                "folder": ["type": ["string", "null"], "description": "フォルダ名で完全一致絞り込み。null で未分類のみ。"],
                "is_pinned": ["type": "boolean", "description": "ピン留め状態で絞り込み。"],
                "agent_flag": ["type": ["string", "null"], "description": "オートメーションラベル識別子で絞り込み。null で未設定のみ。"],
                "limit": ["type": "integer", "minimum": 1, "maximum": 100],
                "offset": ["type": "integer", "minimum": 0],
            ],
        ],
        "outputSchema": pageSchema(of: noteSummarySchema),
    ],
    [
        "name": "nota_list_todos",
        "description": "未完了の ToDo を起票日の新しい順に取得する（衝突の複製は既定除外）。題名は本文の 1 行目、説明は 2 行目以降。",
        "inputSchema": [
            "type": "object",
            "additionalProperties": false,
            "properties": [
                "limit": ["type": "integer", "minimum": 1, "maximum": 100],
                "offset": ["type": "integer", "minimum": 0],
            ],
        ],
        "outputSchema": pageSchema(of: todoSchema),
    ],
    [
        "name": "nota_search_notes",
        "description": "Nota のメモをタイトル・本文から全文検索する（3文字以上は FTS5 trigram、1〜2文字は部分一致）。",
        "inputSchema": [
            "type": "object",
            "additionalProperties": false,
            "required": ["query"],
            "properties": [
                "query": ["type": "string", "minLength": 1],
                "limit": ["type": "integer", "minimum": 1, "maximum": 100],
                "offset": ["type": "integer", "minimum": 0],
            ],
        ],
        "outputSchema": pageSchema(of: noteSummarySchema),
    ],
    [
        "name": "nota_read_note",
        "description": "指定した UUID のメモのメタデータと Markdown 本文全文を取得する。本文中の ⟦secret:N⟧ は、秘密らしい文字列を自動で伏せた印（N は本文で現れた順の 1 始まり）。書き戻すと元の値に戻り、伏せ字を消すとその値を削除する。リンクの表示名の ⟦secret⟧ は、番号の無い伏せ字で元に戻らない。",
        "inputSchema": [
            "type": "object",
            "additionalProperties": false,
            "required": ["id"],
            "properties": [
                "id": ["type": "string", "description": "小文字の UUID"],
            ],
        ],
        "outputSchema": readNoteOutputSchema,
    ],
    [
        "name": "nota_list_backlinks",
        "description": "指定した UUID のメモへ本文の nota://notes/<id> のリンクを持つメモ、または parent_id でそのメモを切り出し元とするメモ（子）を取得する。各項目の relations に \"link\" と \"parent\" の両方または片方が入る。子は relations に \"parent\" を含む項目。",
        "inputSchema": [
            "type": "object",
            "additionalProperties": false,
            "required": ["id"],
            "properties": [
                "id": ["type": "string", "description": "小文字の UUID"],
                "limit": ["type": "integer", "minimum": 1, "maximum": 100],
                "offset": ["type": "integer", "minimum": 0],
            ],
        ],
        "outputSchema": pageSchema(of: backlinkSchema),
    ],
    [
        "name": "nota_list_folders",
        "description": "Nota のフォルダ一覧と各フォルダのメモ件数を取得する。",
        "inputSchema": [
            "type": "object",
            "additionalProperties": false,
            "properties": [
                "limit": ["type": "integer", "minimum": 1, "maximum": 100],
                "offset": ["type": "integer", "minimum": 0],
            ],
        ],
        "outputSchema": pageSchema(of: folderSchema),
    ],
    [
        "name": "nota_list_agent_queue",
        "description": "オートメーションラベル（agent_flag）が付いたメモのうち、衝突の複製を除いた未完了（対応状況が done 以外または未設定）のメモを取得する。",
        "inputSchema": [
            "type": "object",
            "additionalProperties": false,
            "properties": [
                "agent_flag": ["type": "string", "description": "特定のラベル識別子（例: label1）で絞り込む。省略時はラベル付きの全件。"],
                "limit": ["type": "integer", "minimum": 1, "maximum": 100],
                "offset": ["type": "integer", "minimum": 0],
            ],
        ],
        "outputSchema": pageSchema(of: noteSummarySchema),
    ],
]

private let labelSchema: [String: Any] = ["type": ["string", "null"], "minLength": 1]

private let writeOutputSchema: [String: Any] = [
    "type": "object",
    "additionalProperties": false,
    "required": ["request_id", "status", "id", "revision", "conflict_of"],
    "properties": [
        "request_id": uuidSchema,
        "status": ["type": "string", "enum": ["saved", "unchanged", "forked", "redirected"]],
        "id": uuidSchema,
        "revision": uuidSchema,
        "conflict_of": ["type": ["string", "null"], "format": "uuid"],
    ],
]

@MainActor
private func writeTool(_ name: String, _ description: String, required: [String], properties: [String: Any]) -> [String: Any] {
    [
        "name": name,
        "description": description,
        "inputSchema": [
            "type": "object",
            "additionalProperties": false,
            "required": required,
            "properties": properties,
        ] as [String: Any],
        "outputSchema": writeOutputSchema,
    ]
}

private let requestIDSchema: [String: Any] = [
    "type": "string", "format": "uuid",
    "description": "論理操作ごとに発行する小文字の UUID。再試行では同じ値を使う",
]

private let writeToolDefinitions: [[String: Any]] = [
    writeTool("nota_create_note", "Nota に新しいメモを作成する。ToDo の追加は folder: \"ToDo\" を指定し、text の 1 行目に題名、2 行目以降に説明を記載する。text は Markdown として解析せずに本文として保存する。⟦secret:N⟧ の伏せ字を含む text は INVALID_ARGUMENT になる。",
              required: ["request_id", "text"],
              properties: ["request_id": requestIDSchema, "text": ["type": "string"], "is_pinned": ["type": "boolean"],
                           "folder": labelSchema, "agent_flag": labelSchema]),
    writeTool("nota_update_note", "メモの本文全体を text で置換する。base_revision が古い場合は原本を残して衝突の複製に保存する。本文中の ⟦secret:N⟧ は、秘密らしい文字列を自動で伏せた印（N は本文で現れた順の 1 始まり）。書き戻すと元の値に戻り、伏せ字を消すとその値を削除する。リンクの表示名の ⟦secret⟧ は元に戻らない。存在しない N は INVALID_ARGUMENT。base_revision が現在の版と一致しない更新は、伏せ字を含むと拒否されるので、読み直してやり直す。",
              required: ["request_id", "id", "base_revision", "text"],
              properties: ["request_id": requestIDSchema, "id": uuidSchema, "base_revision": uuidSchema, "text": ["type": "string"]]),
    writeTool("nota_append_note", "base_revision が現在の版と一致する場合だけ、メモの末尾に text を追加する。改行は補わない。text 中の ⟦secret:N⟧ は、現在の本文で N 番目に伏せた秘密の元の値に戻る。既存の本文は変えない。存在しない N は INVALID_ARGUMENT。",
              required: ["request_id", "id", "base_revision", "text"],
              properties: ["request_id": requestIDSchema, "id": uuidSchema, "base_revision": uuidSchema,
                           "text": ["type": "string", "minLength": 1]]),
    [
        "name": "nota_set_status",
        "description": "対応状況・セッションリンク・作業ログを更新する。ToDo の完了は status: \"done\" を指定する。base_revision は省略／null で最新版に適用し、指定時は一致を検査する。更新項目は省略で維持、空文字列／null で解除。log は全文置換、append_log は改行区切りの追記。併用不可。作業ログの上限は UTF-8 で 16,384 バイト。",
        "inputSchema": [
            "type": "object",
            "additionalProperties": false,
            "required": ["request_id", "id"],
            "anyOf": ["status", "link", "log", "append_log"].map { ["required": [$0]] },
            "not": ["required": ["log", "append_log"]],
            "properties": ["request_id": requestIDSchema, "id": uuidSchema,
                           "base_revision": ["type": ["string", "null"], "format": "uuid"] as [String: Any],
                           "status": ["type": ["string", "null"], "enum": ["investigating", "working", "needs_answer", "done", "", NSNull()]],
                           "link": ["type": ["string", "null"], "description": "セッションを指す URL。"],
                           "log": nullableStringSchema, "append_log": nullableStringSchema] as [String: Any],
        ] as [String: Any],
        "outputSchema": writeOutputSchema,
    ],
    [
        "name": "nota_set_metadata",
        "description": "base_revision が現在の版と一致する場合だけ、ピン留め・フォルダ・agent_flag を一括更新する。null は解除。",
        "inputSchema": [
            "type": "object",
            "additionalProperties": false,
            "required": ["request_id", "id", "base_revision"],
            "minProperties": 4,
            "properties": ["request_id": requestIDSchema, "id": uuidSchema, "base_revision": uuidSchema,
                           "is_pinned": ["type": "boolean"], "folder": labelSchema, "agent_flag": labelSchema] as [String: Any],
        ] as [String: Any],
        "outputSchema": writeOutputSchema,
    ],
]

private let writeToolNames = Set(writeToolDefinitions.compactMap { $0["name"] as? String })

// MARK: - アプリへの書き込み要求（Unix ドメインソケット）

/// 起動中の Nota アプリに、接続ごとに 1 件の書き込み要求を送る
private enum AppSocket {
    static let maxFrameBytes = 8 << 20

    static var path: String {
        if let env = ProcessInfo.processInfo.environment["NOTA_MCP_SOCKET"], !env.isEmpty {
            return (env as NSString).expandingTildeInPath
        }
        return FileManager.default.homeDirectoryForCurrentUser.appending(path: ".local/share/nota/run/mcp.sock").path
    }

    static func call(tool: String, arguments: [String: Any]) throws -> [String: Any] {
        let path = path
        var status = stat()
        guard lstat(path, &status) == 0 else {
            if errno == ENOENT { throw unavailable }
            throw denied("ソケットを確認できません。")
        }
        guard status.st_mode & S_IFMT == S_IFSOCK, status.st_uid == getuid(), status.st_mode & 0o777 == 0o600 else {
            throw denied("ソケットの種別・所有者・権限が想定と異なります。")
        }
        let payload = try JSONSerialization.data(withJSONObject: ["version": 1, "tool": tool, "arguments": arguments])
        guard payload.count <= maxFrameBytes else {
            throw MCPErrorPayload(code: "BODY_TOO_LARGE", message: "要求が 8 MiB を超えています。", retryable: false)
        }

        let descriptor = socket(AF_UNIX, SOCK_STREAM, 0)
        guard descriptor >= 0 else { throw unavailable }
        defer { close(descriptor) }
        var on: Int32 = 1
        setsockopt(descriptor, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
        var timeout = timeval(tv_sec: 30, tv_usec: 0)
        setsockopt(descriptor, SOL_SOCKET, SO_RCVTIMEO, &timeout, socklen_t(MemoryLayout<timeval>.size))
        setsockopt(descriptor, SOL_SOCKET, SO_SNDTIMEO, &timeout, socklen_t(MemoryLayout<timeval>.size))
        var address = sockaddr_un()
        let bytes = Array(path.utf8)
        guard bytes.count < MemoryLayout.size(ofValue: address.sun_path) else { throw denied("ソケットのパスが長すぎます。") }
        address.sun_family = sa_family_t(AF_UNIX)
        withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: bytes) }
        let connected = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                connect(descriptor, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
        guard connected == 0 else { throw unavailable }
        var uid = uid_t(), gid = gid_t()
        guard getpeereid(descriptor, &uid, &gid) == 0, uid == geteuid() else {
            throw denied("接続相手のユーザーが一致しません。")
        }

        // why: 送信を始めた後は、アプリが受理したかどうかを判別できない
        var frame = withUnsafeBytes(of: UInt32(payload.count).bigEndian) { Data($0) }
        frame.append(payload)
        guard writeAll(descriptor, frame), let header = readExactly(descriptor, count: 4) else { throw outcomeUnknown }
        let length = header.reduce(0) { $0 << 8 | Int($1) }
        guard length <= maxFrameBytes, let body = readExactly(descriptor, count: length),
              let response = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
        else { throw outcomeUnknown }
        if let result = response["result"] as? [String: Any] { return result }
        guard let error = response["error"] as? [String: Any], let code = error["code"] as? String else { throw outcomeUnknown }
        throw MCPErrorPayload(code: code, message: error["message"] as? String ?? code,
                              retryable: error["retryable"] as? Bool ?? false)
    }

    private static let unavailable = MCPErrorPayload(
        code: "APP_UNAVAILABLE", message: "Nota アプリが起動していません。アプリを起動してから同じ入力と request_id で再試行してください。",
        retryable: true)
    static let outcomeUnknown = MCPErrorPayload(
        code: "OUTCOME_UNKNOWN", message: "アプリからの応答を受け取れませんでした。同じ入力と request_id で再試行してください。",
        retryable: true)

    private static func denied(_ message: String) -> MCPErrorPayload {
        MCPErrorPayload(code: "PERMISSION_DENIED", message: message, retryable: false)
    }

    private static func writeAll(_ descriptor: Int32, _ data: Data) -> Bool {
        var offset = 0
        while offset < data.count {
            let sent = data.withUnsafeBytes { write(descriptor, $0.baseAddress! + offset, data.count - offset) }
            if sent < 0, errno == EINTR { continue }
            guard sent > 0 else { return false }
            offset += sent
        }
        return true
    }

    private static func readExactly(_ descriptor: Int32, count: Int) -> Data? {
        var data = Data(count: count)
        var offset = 0
        while offset < count {
            let received = data.withUnsafeMutableBytes { read(descriptor, $0.baseAddress! + offset, count - offset) }
            if received < 0, errno == EINTR { continue }
            guard received > 0 else { return nil }
            offset += received
        }
        return data
    }
}

private func jsonString(_ object: Any) -> String {
    guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]),
          let text = String(data: data, encoding: .utf8) else {
        return "{}"
    }
    return text
}

private func writeLine(_ object: [String: Any]) {
    let text = jsonString(object) + "\n"
    if let data = text.data(using: .utf8) {
        FileHandle.standardOutput.write(data)
    }
}

@MainActor
private func handleRequest(_ request: [String: Any], reader: ExportReader, allowWrite: Bool) {
    let id = request["id"]
    guard let method = request["method"] as? String else {
        if let id {
            writeLine(["jsonrpc": "2.0", "id": id, "error": ["code": -32600, "message": "Invalid Request"]])
        }
        return
    }
    let params = request["params"] as? [String: Any] ?? [:]

    // 通知（id なし）には応答しない
    if id == nil { return }
    let reqID = id!

    switch method {
    case "initialize":
        let requestedVersion = params["protocolVersion"] as? String ?? "2025-03-26"
        writeLine([
            "jsonrpc": "2.0",
            "id": reqID,
            "result": [
                "protocolVersion": requestedVersion,
                "capabilities": [
                    "tools": [:] as [String: Any],
                    "resources": [:] as [String: Any],
                ],
                "serverInfo": [
                    "name": "nota-mcp",
                    "version": "0.2.0",
                ],
            ],
        ])

    case "ping":
        writeLine(["jsonrpc": "2.0", "id": reqID, "result": [:] as [String: Any]])

    case "tools/list":
        writeLine(["jsonrpc": "2.0", "id": reqID, "result": ["tools": toolDefinitions + (allowWrite ? writeToolDefinitions : [])]])

    case "tools/call":
        guard let name = params["name"] as? String else {
            writeLine(["jsonrpc": "2.0", "id": reqID, "error": ["code": -32602, "message": "Missing tool name"]])
            return
        }
        let args = params["arguments"] as? [String: Any] ?? [:]
        do {
            let output: [String: Any]
            switch name {
            case "nota_list_notes":
                output = try reader.listNotes(args: args)
            case "nota_list_todos":
                output = try reader.listTodos(args: args)
            case "nota_search_notes":
                output = try reader.searchNotes(args: args)
            case "nota_read_note":
                guard let noteID = args["id"] as? String else {
                    throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "id を指定してください。", retryable: false)
                }
                output = try reader.readNote(id: noteID)
            case "nota_list_backlinks":
                output = try reader.listBacklinks(args: args)
            case "nota_list_folders":
                output = try reader.listFolders(args: args)
            case "nota_list_agent_queue":
                output = try reader.listAgentQueue(args: args)
            case let tool where writeToolNames.contains(tool):
                guard allowWrite else {
                    throw MCPErrorPayload(code: "PERMISSION_DENIED", message: "nota-mcp を --allow-write 付きで起動したクライアントだけが書き込めます。", retryable: false)
                }
                output = try AppSocket.call(tool: tool, arguments: args)
            default:
                writeLine(["jsonrpc": "2.0", "id": reqID, "error": ["code": -32601, "message": "Unknown tool: \(name)"]])
                return
            }
            writeLine([
                "jsonrpc": "2.0",
                "id": reqID,
                "result": [
                    "content": [["type": "text", "text": jsonString(output)]],
                    "structuredContent": output,
                ],
            ])
        } catch let err as MCPErrorPayload {
            writeLine([
                "jsonrpc": "2.0",
                "id": reqID,
                "result": [
                    "isError": true,
                    "content": [["type": "text", "text": jsonString(err.dict)]],
                ],
            ])
        } catch {
            let payload = MCPErrorPayload(code: "STORE_ERROR", message: error.localizedDescription, retryable: false)
            writeLine([
                "jsonrpc": "2.0",
                "id": reqID,
                "result": [
                    "isError": true,
                    "content": [["type": "text", "text": jsonString(payload.dict)]],
                ],
            ])
        }

    case "resources/templates/list":
        writeLine([
            "jsonrpc": "2.0",
            "id": reqID,
            "result": [
                "resourceTemplates": [[
                    "uriTemplate": "nota://notes/{id}",
                    "name": "Nota Note",
                    "description": "Nota のメモ本文（YAML front matter 付き Markdown）",
                    "mimeType": "text/markdown",
                ]],
            ],
        ])

    case "resources/list":
        writeLine(["jsonrpc": "2.0", "id": reqID, "result": ["resources": [] as [[String: Any]]]])

    case "resources/read":
        guard let uri = params["uri"] as? String, uri.hasPrefix("nota://notes/") else {
            writeLine(["jsonrpc": "2.0", "id": reqID, "error": ["code": -32602, "message": "Invalid resource URI"]])
            return
        }
        let id = String(uri.dropFirst("nota://notes/".count))
        do {
            let result = try reader.readNote(id: id)
            let markdown = result["markdown"] as? String ?? ""
            writeLine([
                "jsonrpc": "2.0",
                "id": reqID,
                "result": [
                    "contents": [[
                        "uri": uri,
                        "mimeType": "text/markdown",
                        "text": markdown,
                    ]],
                ],
            ])
        } catch let err as MCPErrorPayload {
            writeLine([
                "jsonrpc": "2.0",
                "id": reqID,
                "error": [
                    "code": -32002,
                    "message": err.message,
                    "data": err.dict,
                ],
            ])
        } catch {
            writeLine(["jsonrpc": "2.0", "id": reqID, "error": ["code": -32603, "message": error.localizedDescription]])
        }

    default:
        writeLine(["jsonrpc": "2.0", "id": reqID, "error": ["code": -32601, "message": "Method not found: \(method)"]])
    }
}

private func setStatus(_ arguments: ArraySlice<String>) throws {
    let usage = MCPErrorPayload(code: "INVALID_ARGUMENT", message:
        "nota-mcp set-status <note-id> [--status <investigating|working|needs_answer|done|clear>] [--link <url|clear>] [--log <text|clear> | --append-log <text>]",
        retryable: false)
    var args = arguments.makeIterator()
    guard let rawID = args.next(), let id = NoteID(rawID.lowercased()) else { throw usage }
    let keys = ["--status": "status", "--link": "link", "--log": "log", "--append-log": "append_log"]
    var fields: [String: Any] = [:]
    while let option = args.next() {
        guard let key = keys[option], fields[key] == nil, let value = args.next(), keys[value] == nil else { throw usage }
        if value == "clear" || value.isEmpty {
            fields[key] = NSNull()
        } else {
            guard key != "status" || AgentStatus(rawValue: value) != nil else { throw usage }
            fields[key] = value
        }
    }
    guard !fields.isEmpty, fields["log"] == nil || fields["append_log"] == nil else { throw usage }
    fields["id"] = id.description
    fields["request_id"] = UUID().uuidString.lowercased()
    writeLine(try AppSocket.call(tool: "nota_set_status", arguments: fields))
}

private func todo(_ arguments: ArraySlice<String>) throws {
    let usage = MCPErrorPayload(code: "INVALID_ARGUMENT", message:
        "nota-mcp todo list | add <1 行の題名> [--description <説明>] | done <note-id>", retryable: false)
    var args = arguments.makeIterator()
    let result: [String: Any]
    switch args.next() {
    case "list":
        guard args.next() == nil else { throw usage }
        writeLine(try ExportReader().listTodos(args: nil))
        return
    case "add":
        guard let title = args.next(), !title.hasPrefix("--"), !title.contains(where: \.isNewline),
              !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw usage }
        var text = title
        if let option = args.next() {
            guard option == "--description", let description = args.next(), args.next() == nil else { throw usage }
            text += "\n" + description
        }
        result = try AppSocket.call(tool: "nota_create_note", arguments: [
            "request_id": UUID().uuidString.lowercased(), "folder": Note.todoFolder, "text": text,
        ])
    case "done":
        guard let rawID = args.next(), let id = NoteID(rawID.lowercased()), args.next() == nil else { throw usage }
        result = try AppSocket.call(tool: "nota_complete_todo", arguments: [
            "request_id": UUID().uuidString.lowercased(), "id": id.description,
        ])
    default:
        throw usage
    }
    guard let id = result["id"] as? String, NoteID(id) != nil else { throw AppSocket.outcomeUnknown }
    writeLine(["id": id])
}

if let command = CommandLine.arguments.dropFirst().first, command == "set-status" || command == "todo" {
    do {
        let arguments = CommandLine.arguments.dropFirst(2)
        if command == "todo" {
            try todo(arguments)
        } else {
            try setStatus(arguments)
        }
        exit(0)
    } catch {
        let failure = error as? MCPErrorPayload ?? MCPErrorPayload(code: "STORE_ERROR", message: error.localizedDescription, retryable: false)
        FileHandle.standardError.write(Data((jsonString(failure.dict) + "\n").utf8))
        exit(1)
    }
}

private let reader = ExportReader()
private let allowWrite = CommandLine.arguments.dropFirst().contains("--allow-write")
while let line = readLine(strippingNewline: true) {
    let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { continue }
    guard let data = trimmed.data(using: .utf8),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        writeLine(["jsonrpc": "2.0", "id": NSNull(), "error": ["code": -32700, "message": "Parse error"]])
        continue
    }
    handleRequest(obj, reader: reader, allowWrite: allowWrite)
}
