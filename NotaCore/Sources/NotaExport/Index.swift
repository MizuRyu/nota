import Foundation
import NotaModel
import NotaStore
import SQLite3

/// 読み取る側が索引だけから検索の規則を取得できるように、`meta` の `search_hint` に保存する
private let searchHint = """
    検索語が 3 文字以上なら note_fts を MATCH で検索する。検索語は二重引用符で囲み、内側の二重引用符は 2 個にする。\
    FTS5 の trigram は 3 文字未満の検索語で 0 件を返すので、3 文字未満なら note_fts を instr(body, 検索語) > 0 で検索する。\
    note の path は、index.sqlite のディレクトリからの Markdown のファイルのパスである。
    """

/// DELETE のジャーナルは書き込みの後に消え、`-wal` と `-shm` のファイルを作成しない
private let schema = """
    DROP TABLE IF EXISTS note;
    CREATE TABLE note (
      id          TEXT PRIMARY KEY,
      path        TEXT NOT NULL,      -- root からの相対パス。notes/<NoteID>.md
      title       TEXT NOT NULL,      -- Body.title
      body        TEXT NOT NULL,      -- ToDo は表示文字列（メモへのリンクは固定の表示名）、それ以外は Body.searchText
      created     TEXT NOT NULL,      -- ISO 8601
      modified    TEXT NOT NULL,
      conflict_of TEXT,
      is_pinned   INTEGER NOT NULL,
      folder      TEXT,
      agent_flag  TEXT,
      agent_status TEXT,
      session_link TEXT,
      agent_log   TEXT,
      revision    TEXT NOT NULL,
      parent_id   TEXT                -- 切り出し元のメモの ID
    ) STRICT;
    -- 書き出したメモ同士の関係。kind は link（本文の nota://notes/<id>）か parent（parent_id）。src_id から dst_id への向き
    DROP TABLE IF EXISTS edge;
    CREATE TABLE edge (
      src_id TEXT NOT NULL,
      dst_id TEXT NOT NULL,
      kind   TEXT NOT NULL,
      PRIMARY KEY (src_id, dst_id, kind)
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX edge_dst ON edge (dst_id);
    DROP TABLE IF EXISTS note_fts;
    CREATE VIRTUAL TABLE note_fts USING fts5(id UNINDEXED, title, body, tokenize = 'trigram');
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
    """

/// 全部の行を 1 つのトランザクションで置換する。読み取るプロセスは、置換の前か後の索引だけを読む。
/// ファイルを置換する方式は、開いたままの読み取りの接続が古いファイルを読み続けるので使用しない
/// why: ToDo の一覧は、ToDo 以外のメモを読めない呼び出し元にも渡す。メモへのリンクの表示名はリンク先の題名なので、固定の文字列に置換する
private func todoText(of body: Body) -> String {
    Body(body.runs.map { run in
        guard case .link(_, let url) = run, NoteLink.noteID(from: url) != nil else { return run }
        return .link(text: "メモへのリンク", url: url)
    }).plainText
}

func writeIndex(of notes: [Note], to root: URL) throws {
    let database = try IndexDatabase(path: root.appending(path: "index.sqlite").path)
    try database.execute("PRAGMA journal_mode = DELETE; BEGIN IMMEDIATE;")
    // 旧版の索引も同じ接続で再利用できるよう、派生テーブルをトランザクション内で再作成する。
    try database.execute(schema)
    try database.execute("DELETE FROM meta;")
    let exported = Set(notes.map(\.id))
    for note in notes {
        let id = note.id.description
        // 検索用に末尾へ追加したリンク先 URL を ToDo の説明として返さない。
        let searchText = note.body.searchText
        let body = note.folder == Note.todoFolder ? todoText(of: note.body) : searchText
        try database.run("""
            INSERT INTO note (id, path, title, body, created, modified, conflict_of, is_pinned, folder, agent_flag, agent_status, session_link, agent_log, revision, parent_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, [
            id, "notes/\(id).md", note.body.title, body,
            iso8601(note.createdAt), iso8601(note.modifiedAt), note.conflict?.originalID.description,
            note.isPinned ? "1" : "0", note.folder, note.agentFlag,
            note.agentStatus?.rawValue, note.sessionLink, note.agentLog, note.revision.description,
            note.parentID?.description,
        ])
        try database.run("INSERT INTO note_fts (id, title, body) VALUES (?, ?, ?)",
                         [id, note.body.title, searchText])
        // 出力に含まれないメモ（削除済みなど）への辺は作らない。自己リンクも作らない
        var edges = note.body.runs.compactMap { run -> (NoteID, String)? in
            if case .link(_, let url) = run, let target = NoteLink.noteID(from: url) { (target, "link") } else { nil }
        }
        if let parent = note.parentID { edges.append((parent, "parent")) }
        for (target, kind) in edges where target != note.id && exported.contains(target) {
            try database.run("INSERT OR IGNORE INTO edge (src_id, dst_id, kind) VALUES (?, ?, ?)", [id, target.description, kind])
        }
    }
    for (key, value) in [("schema_version", "6"), ("exported_at", iso8601(.now)), ("search_hint", searchHint)] {
        try database.run("INSERT INTO meta (key, value) VALUES (?, ?)", [key, value])
    }
    try database.execute("COMMIT")
    // why: 置き換えた行の元の内容は空きページに残る。以前の版が平文で書いた索引からも秘密を消すため、毎回ファイルを詰め直す
    try database.execute("VACUUM")
}

/// 索引を作成する SQLite の接続。NotaStore の接続の型は internal なので、索引の作成に必要な呼び出しだけを持つ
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
        // 読み取るプロセスが問い合わせの途中でも、失敗させずに終了を待つ
        sqlite3_busy_timeout(handle, 5000)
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
            // 長さを渡す。-1 は最初の NUL までを本文として扱い、後続の文字を失う
            try check(value.map { sqlite3_bind_text(statement, index, $0, Int32($0.utf8.count), transient) }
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
