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

private final class ExportReader {
    let root: URL

    init() {
        if let env = ProcessInfo.processInfo.environment["NOTA_EXPORT_DIR"], !env.isEmpty {
            self.root = URL(fileURLWithPath: (env as NSString).expandingTildeInPath, isDirectory: true)
        } else {
            self.root = FileManager.default.homeDirectoryForCurrentUser.appending(path: ".local/share/nota/export", directoryHint: .isDirectory)
        }
    }

    private func openDB() throws -> OpaquePointer {
        let marker = root.appending(path: ".nota-export").path
        let dbPath = root.appending(path: "index.sqlite").path
        guard FileManager.default.fileExists(atPath: marker),
              FileManager.default.fileExists(atPath: dbPath) else {
            throw MCPErrorPayload(code: "EXPORT_UNAVAILABLE", message: "Nota のエクスポート（~/.local/share/nota/export）が見つかりません。アプリで書き出しを実行してください。", retryable: false)
        }
        var db: OpaquePointer?
        let rc = sqlite3_open_v2(dbPath, &db, SQLITE_OPEN_READONLY, nil)
        guard rc == SQLITE_OK, let db else {
            sqlite3_close_v2(db)
            throw MCPErrorPayload(code: "EXPORT_UNAVAILABLE", message: "index.sqlite を開けません（code=\(rc)）", retryable: true)
        }
        sqlite3_busy_timeout(db, 3000)
        return db
    }

    private func readMeta(_ db: OpaquePointer) throws -> (schemaVersion: Int, exportedAt: String) {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, "SELECT key, value FROM meta", -1, &stmt, nil) == SQLITE_OK else {
            throw MCPErrorPayload(code: "UNSUPPORTED_EXPORT", message: "meta テーブルを読み取れません。", retryable: false)
        }
        defer { sqlite3_finalize(stmt) }
        var map: [String: String] = [:]
        while sqlite3_step(stmt) == SQLITE_ROW {
            if let k = sqlite3_column_text(stmt, 0), let v = sqlite3_column_text(stmt, 1) {
                map[String(cString: k)] = String(cString: v)
            }
        }
        let version = Int(map["schema_version"] ?? "") ?? 0
        guard version == 2 || version == 3 else {
            throw MCPErrorPayload(code: "UNSUPPORTED_EXPORT", message: "非対応の schema_version=\(version) です。", retryable: false)
        }
        return (version, map["exported_at"] ?? "")
    }

    private func hasRevisionColumn(_ db: OpaquePointer) -> Bool {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, "PRAGMA table_info(note)", -1, &stmt, nil) == SQLITE_OK else { return false }
        defer { sqlite3_finalize(stmt) }
        while sqlite3_step(stmt) == SQLITE_ROW {
            if let name = sqlite3_column_text(stmt, 1), String(cString: name) == "revision" {
                return true
            }
        }
        return false
    }

    private func summary(from stmt: OpaquePointer, hasRevision: Bool) -> [String: Any] {
        func text(_ col: Int32) -> String? {
            sqlite3_column_text(stmt, col).map { String(cString: $0) }
        }
        let id = text(0) ?? ""
        let title = text(1) ?? ""
        let created = text(2) ?? ""
        let modified = text(3) ?? ""
        let conflictOf: Any = text(4) ?? NSNull()
        let isPinned = sqlite3_column_int(stmt, 5) != 0
        let folder: Any = text(6) ?? NSNull()
        let agentFlag: Any = text(7) ?? NSNull()
        let revision: Any = hasRevision ? (text(8) ?? NSNull()) : NSNull()
        return [
            "id": id,
            "revision": revision,
            "title": title,
            "created": created,
            "modified": modified,
            "conflict_of": conflictOf,
            "is_pinned": isPinned,
            "folder": folder,
            "agent_flag": agentFlag,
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

    func listNotes(args: [String: Any]) throws -> [String: Any] {
        let limit = try clampLimit(args["limit"])
        let offset = try clampOffset(args["offset"])
        let db = try openDB()
        defer { sqlite3_close_v2(db) }
        let meta = try readMeta(db)
        let hasRev = hasRevisionColumn(db)

        var clauses: [String] = []
        var bindings: [String] = []

        if args.keys.contains("folder") {
            if args["folder"] is NSNull {
                clauses.append("folder IS NULL")
            } else if let f = args["folder"] as? String {
                clauses.append("folder = ?")
                bindings.append(f)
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
                bindings.append(flag)
            } else {
                throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "agent_flag は文字列または null で指定してください。", retryable: false)
            }
        }

        let cols = hasRev
            ? "id, title, created, modified, conflict_of, is_pinned, folder, agent_flag, revision"
            : "id, title, created, modified, conflict_of, is_pinned, folder, agent_flag"
        let whereSQL = clauses.isEmpty ? "" : "WHERE " + clauses.joined(separator: " AND ")
        let sql = "SELECT \(cols) FROM note \(whereSQL) ORDER BY modified DESC, id ASC LIMIT ? OFFSET ?"

        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let stmt else {
            throw MCPErrorPayload(code: "STORE_ERROR", message: "クエリの準備に失敗しました。", retryable: false)
        }
        defer { sqlite3_finalize(stmt) }
        let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        var idx: Int32 = 1
        for value in bindings {
            sqlite3_bind_text(stmt, idx, value, Int32(value.utf8.count), transient)
            idx += 1
        }
        sqlite3_bind_int(stmt, idx, Int32(limit + 1))
        sqlite3_bind_int(stmt, idx + 1, Int32(offset))

        var items: [[String: Any]] = []
        while sqlite3_step(stmt) == SQLITE_ROW {
            items.append(summary(from: stmt, hasRevision: hasRev))
        }
        let hasMore = items.count > limit
        if hasMore { items.removeLast() }
        let nextOffset: Any = hasMore ? (offset + limit) : NSNull()
        return ["items": items, "next_offset": nextOffset, "exported_at": meta.exportedAt]
    }

    func searchNotes(args: [String: Any]) throws -> [String: Any] {
        guard let rawQuery = args["query"] as? String,
              !rawQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "query に空でない文字列を指定してください。", retryable: false)
        }
        let limit = try clampLimit(args["limit"])
        let offset = try clampOffset(args["offset"])
        let db = try openDB()
        defer { sqlite3_close_v2(db) }
        let meta = try readMeta(db)
        let hasRev = hasRevisionColumn(db)
        let cols = hasRev
            ? "n.id, n.title, n.created, n.modified, n.conflict_of, n.is_pinned, n.folder, n.agent_flag, n.revision"
            : "n.id, n.title, n.created, n.modified, n.conflict_of, n.is_pinned, n.folder, n.agent_flag"

        let useFTS = rawQuery.unicodeScalars.count >= 3
        let sql: String
        let param: String
        if useFTS {
            sql = """
                SELECT \(cols) FROM note n
                JOIN note_fts f ON n.id = f.id
                WHERE note_fts MATCH ?
                ORDER BY n.modified DESC, n.id ASC LIMIT ? OFFSET ?
                """
            let escaped = rawQuery.replacingOccurrences(of: "\"", with: "\"\"")
            param = "\"\(escaped)\""
        } else {
            sql = """
                SELECT \(cols) FROM note n
                WHERE instr(n.body, ?) > 0 OR instr(n.title, ?) > 0
                ORDER BY n.modified DESC, n.id ASC LIMIT ? OFFSET ?
                """
            param = rawQuery
        }

        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let stmt else {
            throw MCPErrorPayload(code: "STORE_ERROR", message: "検索クエリの準備に失敗しました。", retryable: false)
        }
        defer { sqlite3_finalize(stmt) }
        let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        if useFTS {
            sqlite3_bind_text(stmt, 1, param, Int32(param.utf8.count), transient)
            sqlite3_bind_int(stmt, 2, Int32(limit + 1))
            sqlite3_bind_int(stmt, 3, Int32(offset))
        } else {
            sqlite3_bind_text(stmt, 1, param, Int32(param.utf8.count), transient)
            sqlite3_bind_text(stmt, 2, param, Int32(param.utf8.count), transient)
            sqlite3_bind_int(stmt, 3, Int32(limit + 1))
            sqlite3_bind_int(stmt, 4, Int32(offset))
        }

        var items: [[String: Any]] = []
        while sqlite3_step(stmt) == SQLITE_ROW {
            items.append(summary(from: stmt, hasRevision: hasRev))
        }
        let hasMore = items.count > limit
        if hasMore { items.removeLast() }
        let nextOffset: Any = hasMore ? (offset + limit) : NSNull()
        return ["items": items, "next_offset": nextOffset, "exported_at": meta.exportedAt]
    }

    func readNote(id rawID: String) throws -> [String: Any] {
        guard let noteID = NoteID(rawID) else {
            throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "id は小文字の UUID で指定してください。", retryable: false)
        }
        let id = noteID.description
        let db = try openDB()
        defer { sqlite3_close_v2(db) }
        let meta = try readMeta(db)
        let hasRev = hasRevisionColumn(db)
        let cols = hasRev
            ? "id, title, created, modified, conflict_of, is_pinned, folder, agent_flag, revision, path"
            : "id, title, created, modified, conflict_of, is_pinned, folder, agent_flag, path"
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, "SELECT \(cols) FROM note WHERE id = ?", -1, &stmt, nil) == SQLITE_OK, let stmt else {
            throw MCPErrorPayload(code: "STORE_ERROR", message: "メモ取得クエリの準備に失敗しました。", retryable: false)
        }
        defer { sqlite3_finalize(stmt) }
        let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        sqlite3_bind_text(stmt, 1, id, Int32(id.utf8.count), transient)
        guard sqlite3_step(stmt) == SQLITE_ROW else {
            throw MCPErrorPayload(code: "NOT_FOUND", message: "指定されたメモが見つかりません。", retryable: false)
        }
        let pathCol: Int32 = hasRev ? 9 : 8
        let relPath = sqlite3_column_text(stmt, pathCol).map { String(cString: $0) } ?? ""
        let expectedPath = "notes/\(id).md"
        guard relPath == expectedPath else {
            throw MCPErrorPayload(code: "PERMISSION_DENIED", message: "不正なパス参照を拒否しました。", retryable: false)
        }
        let noteSummary = summary(from: stmt, hasRevision: hasRev)
        let mdURL = root.appending(path: expectedPath)
        guard let data = try? Data(contentsOf: mdURL), let markdown = String(data: data, encoding: .utf8) else {
            throw MCPErrorPayload(code: "EXPORT_INCONSISTENT", message: "Markdown ファイルの読み取りに失敗しました。", retryable: true)
        }
        return ["note": noteSummary, "markdown": markdown, "exported_at": meta.exportedAt]
    }

    func listFolders(args: [String: Any]) throws -> [String: Any] {
        let limit = try clampLimit(args["limit"])
        let offset = try clampOffset(args["offset"])
        let db = try openDB()
        defer { sqlite3_close_v2(db) }
        let meta = try readMeta(db)
        let sql = "SELECT folder, COUNT(*) FROM note WHERE folder IS NOT NULL GROUP BY folder ORDER BY folder ASC LIMIT ? OFFSET ?"
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let stmt else {
            throw MCPErrorPayload(code: "STORE_ERROR", message: "フォルダ集計クエリの準備に失敗しました。", retryable: false)
        }
        defer { sqlite3_finalize(stmt) }
        sqlite3_bind_int(stmt, 1, Int32(limit + 1))
        sqlite3_bind_int(stmt, 2, Int32(offset))
        var items: [[String: Any]] = []
        while sqlite3_step(stmt) == SQLITE_ROW {
            if let f = sqlite3_column_text(stmt, 0) {
                items.append(["folder": String(cString: f), "count": Int(sqlite3_column_int(stmt, 1))])
            }
        }
        let hasMore = items.count > limit
        if hasMore { items.removeLast() }
        let nextOffset: Any = hasMore ? (offset + limit) : NSNull()
        return ["items": items, "next_offset": nextOffset, "exported_at": meta.exportedAt]
    }

    func listAgentQueue(args: [String: Any]) throws -> [String: Any] {
        let limit = try clampLimit(args["limit"])
        let offset = try clampOffset(args["offset"])
        let db = try openDB()
        defer { sqlite3_close_v2(db) }
        let meta = try readMeta(db)
        let hasRev = hasRevisionColumn(db)
        let cols = hasRev
            ? "id, title, created, modified, conflict_of, is_pinned, folder, agent_flag, revision"
            : "id, title, created, modified, conflict_of, is_pinned, folder, agent_flag"

        let specificFlag = args["agent_flag"] as? String
        if args.keys.contains("agent_flag"), specificFlag == nil {
            throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "agent_flag は文字列で指定してください。", retryable: false)
        }
        let whereSQL = specificFlag != nil ? "WHERE agent_flag = ?" : "WHERE agent_flag IS NOT NULL"
        let sql = "SELECT \(cols) FROM note \(whereSQL) ORDER BY modified DESC, id ASC LIMIT ? OFFSET ?"
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let stmt else {
            throw MCPErrorPayload(code: "STORE_ERROR", message: "キュー取得クエリの準備に失敗しました。", retryable: false)
        }
        defer { sqlite3_finalize(stmt) }
        let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        var idx: Int32 = 1
        if let specificFlag {
            sqlite3_bind_text(stmt, idx, specificFlag, Int32(specificFlag.utf8.count), transient)
            idx += 1
        }
        sqlite3_bind_int(stmt, idx, Int32(limit + 1))
        sqlite3_bind_int(stmt, idx + 1, Int32(offset))

        var items: [[String: Any]] = []
        while sqlite3_step(stmt) == SQLITE_ROW {
            items.append(summary(from: stmt, hasRevision: hasRev))
        }
        let hasMore = items.count > limit
        if hasMore { items.removeLast() }
        let nextOffset: Any = hasMore ? (offset + limit) : NSNull()
        return ["items": items, "next_offset": nextOffset, "exported_at": meta.exportedAt]
    }
}

// MARK: - MCP JSON-RPC 2.0 サーバー（stdio）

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
    ],
    [
        "name": "nota_read_note",
        "description": "指定した UUID のメモのメタデータと Markdown 本文全文を取得する。",
        "inputSchema": [
            "type": "object",
            "additionalProperties": false,
            "required": ["id"],
            "properties": [
                "id": ["type": "string", "description": "小文字の UUID"],
            ],
        ],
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
    ],
    [
        "name": "nota_list_agent_queue",
        "description": "オートメーションラベル（agent_flag）が付いた未処理メモ一覧を取得する。",
        "inputSchema": [
            "type": "object",
            "additionalProperties": false,
            "properties": [
                "agent_flag": ["type": "string", "description": "特定のラベル識別子（例: memo-night）で絞り込む。省略時はラベル付きの全件。"],
                "limit": ["type": "integer", "minimum": 1, "maximum": 100],
                "offset": ["type": "integer", "minimum": 0],
            ],
        ],
    ],
]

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
private func handleRequest(_ request: [String: Any], reader: ExportReader) {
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
                    "version": "0.1.0",
                ],
            ],
        ])

    case "ping":
        writeLine(["jsonrpc": "2.0", "id": reqID, "result": [:] as [String: Any]])

    case "tools/list":
        writeLine(["jsonrpc": "2.0", "id": reqID, "result": ["tools": toolDefinitions]])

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
            case "nota_search_notes":
                output = try reader.searchNotes(args: args)
            case "nota_read_note":
                guard let noteID = args["id"] as? String else {
                    throw MCPErrorPayload(code: "INVALID_ARGUMENT", message: "id を指定してください。", retryable: false)
                }
                output = try reader.readNote(id: noteID)
            case "nota_list_folders":
                output = try reader.listFolders(args: args)
            case "nota_list_agent_queue":
                output = try reader.listAgentQueue(args: args)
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

private let reader = ExportReader()
while let line = readLine(strippingNewline: true) {
    let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { continue }
    guard let data = trimmed.data(using: .utf8),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        writeLine(["jsonrpc": "2.0", "id": NSNull(), "error": ["code": -32700, "message": "Parse error"]])
        continue
    }
    handleRequest(obj, reader: reader)
}
