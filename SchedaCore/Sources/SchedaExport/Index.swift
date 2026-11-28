import Foundation
import SchedaModel
import SchedaStore
import SQLite3

/// 読み取る側が索引だけから検索の規則を取得できるように、`meta` の `search_hint` に保存する
private let searchHint = """
    検索語が 3 文字以上なら note_fts を MATCH で検索する。検索語は二重引用符で囲み、内側の二重引用符は 2 個にする。\
    FTS5 の trigram は 3 文字未満の検索語で 0 件を返すので、3 文字未満なら note を instr(body, 検索語) > 0 で検索する。\
    note の path は、index.sqlite のディレクトリからの Markdown のファイルのパスである。
    """

/// DELETE のジャーナルは書き込みの後に消え、`-wal` と `-shm` のファイルを作成しない
private let schema = """
    PRAGMA journal_mode = DELETE;
    CREATE TABLE note (
      id          TEXT PRIMARY KEY,
      path        TEXT NOT NULL,      -- root からの相対パス。notes/<NoteID>.md
      title       TEXT NOT NULL,      -- Body.title
      body        TEXT NOT NULL,      -- Body.searchText
      created     TEXT NOT NULL,      -- ISO 8601
      modified    TEXT NOT NULL,
      conflict_of TEXT
    ) STRICT;
    CREATE VIRTUAL TABLE note_fts USING fts5(id UNINDEXED, title, body, tokenize = 'trigram');
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
    """

/// 一時ファイルに全部を作成してから rename で置換する。読み取るプロセスが作成の途中の索引を読まないようにするため
func writeIndex(of notes: [Note], to root: URL) throws {
    // 作成の途中でプロセスが終了した場合の一時ファイルを消去する
    for file in try FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)
    where file.lastPathComponent.hasPrefix(".index-") {
        try FileManager.default.removeItem(at: file)
    }
    let temporary = root.appending(path: ".index-\(UUID().uuidString).sqlite")
    defer { try? FileManager.default.removeItem(at: temporary) }
    // rename の前に接続を閉じるので、接続はこの範囲の外に出さない
    do {
        let database = try IndexDatabase(path: temporary.path)
        try database.execute(schema)
        try database.execute("BEGIN")
        for note in notes {
            let id = note.id.description
            try database.run("""
                INSERT INTO note (id, path, title, body, created, modified, conflict_of) VALUES (?, ?, ?, ?, ?, ?, ?)
                """, [
                id, "notes/\(id).md", note.body.title, note.body.searchText,
                iso8601(note.createdAt), iso8601(note.modifiedAt), note.conflict?.originalID.description,
            ])
            try database.run("INSERT INTO note_fts (id, title, body) VALUES (?, ?, ?)",
                             [id, note.body.title, note.body.searchText])
        }
        for (key, value) in [("schema_version", "1"), ("exported_at", iso8601(.now)), ("search_hint", searchHint)] {
            try database.run("INSERT INTO meta (key, value) VALUES (?, ?)", [key, value])
        }
        try database.execute("COMMIT")
    }
    guard rename(temporary.path, root.appending(path: "index.sqlite").path) == 0 else {
        throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
    }
}

/// 索引を作成する SQLite の接続。SchedaStore の接続の型は internal なので、索引の作成に必要な呼び出しだけを持つ
private final class IndexDatabase {
    private let handle: OpaquePointer

    init(path: String) throws {
        var handle: OpaquePointer?
        let code = sqlite3_open_v2(path, &handle, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, nil)
        guard code == SQLITE_OK, let handle else {
            let message = handle.map { String(cString: sqlite3_errmsg($0)) } ?? "sqlite3_open_v2"
            sqlite3_close_v2(handle)
            throw StoreError.sqlite(code: code, message: message)
        }
        self.handle = handle
    }

    /// 確定していないトランザクションは、閉じる時点で SQLite が取り消してジャーナルを消す
    deinit { sqlite3_close_v2(handle) }

    /// 引数の無い複数の文を順に実行する
    func execute(_ sql: String) throws {
        try check(sqlite3_exec(handle, sql, nil, nil, nil))
    }

    func run(_ sql: String, _ values: [String?]) throws {
        var statement: OpaquePointer?
        try check(sqlite3_prepare_v2(handle, sql, -1, &statement, nil))
        defer { sqlite3_finalize(statement) }
        // SQLITE_TRANSIENT。Swift の文字列は呼び出しの後に解放されるので、SQLite に複製させる
        let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        for (offset, value) in values.enumerated() {
            let index = Int32(offset + 1)
            try check(value.map { sqlite3_bind_text(statement, index, $0, -1, transient) }
                ?? sqlite3_bind_null(statement, index))
        }
        let code = sqlite3_step(statement)
        guard code == SQLITE_DONE else { throw failure(code) }
    }

    private func check(_ code: Int32) throws {
        guard code == SQLITE_OK else { throw failure(code) }
    }

    private func failure(_ code: Int32) -> StoreError {
        .sqlite(code: code, message: String(cString: sqlite3_errmsg(handle)))
    }
}
