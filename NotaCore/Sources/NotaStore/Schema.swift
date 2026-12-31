import Foundation

/// `migrations[n]` は版 n から版 n + 1 への移行。版は `PRAGMA user_version` に保持する
let migrations = [
    """
    CREATE TABLE note (
      id          TEXT PRIMARY KEY,
      body        TEXT NOT NULL,              -- 本文の JSON
      search_text TEXT NOT NULL,              -- Body.searchText の大文字と小文字、全角と半角を統一した文字列
      revision    TEXT NOT NULL,
      created_at  INTEGER NOT NULL,           -- 1970 年からのミリ秒
      modified_at INTEGER NOT NULL,
      deleted_at  INTEGER,
      conflict_original_id TEXT, conflict_base_revision TEXT,
      conflict_server_revision TEXT, conflict_local_revision TEXT
    ) STRICT;
    CREATE TABLE attachment (id TEXT PRIMARY KEY, type_identifier TEXT NOT NULL) STRICT;
    CREATE TABLE sync_record (                -- 行は note か attachment と 1 対 1
      record_name     TEXT PRIMARY KEY,
      kind            INTEGER NOT NULL,       -- 0 はメモ、1 は添付
      pending         INTEGER NOT NULL,       -- 1 は未送信の保存がある。メモだけ。添付は参照から求める
      unreadable      INTEGER NOT NULL DEFAULT 0, -- 1 は、このビルドが読めない版をサーバーが保持している
      system_fields   BLOB,                   -- 最後に受理された record。NULL は未受理
      server_revision TEXT                    -- 最後に受理されたサーバーの版。メモだけ
    ) STRICT;
    CREATE TABLE sent_revision (              -- 送信を開始し、結果が未確定の版
      record_name TEXT NOT NULL, revision TEXT NOT NULL,
      PRIMARY KEY (record_name, revision)
    ) STRICT;
    CREATE TABLE meta (key TEXT PRIMARY KEY, value BLOB) STRICT;
    """,
    """
    ALTER TABLE note ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE note ADD COLUMN folder TEXT;
    ALTER TABLE note ADD COLUMN agent_flag TEXT;
    """,
    """
    CREATE TABLE agent_request (              -- MCP の書き込みの確定結果。端末内だけに保持し、同期しない
      request_id  TEXT PRIMARY KEY,
      digest      BLOB NOT NULL,              -- ツール名と正規化した引数の SHA-256
      status      TEXT NOT NULL,
      note_id     TEXT NOT NULL,
      revision    TEXT NOT NULL,
      conflict_of TEXT
    ) STRICT;
    """,
    """
    ALTER TABLE note ADD COLUMN parent_id TEXT;  -- 切り出し元のメモ。外部キーは置かない
    CREATE INDEX note_parent_id ON note (parent_id);
    """,
    """
    ALTER TABLE note ADD COLUMN agent_status TEXT;
    ALTER TABLE note ADD COLUMN session_link TEXT;
    """,
    "ALTER TABLE note ADD COLUMN agent_log TEXT;",
    "ALTER TABLE sync_record ADD COLUMN base_snapshot TEXT;",
]

/// コードより新しい版のファイルには何も書き込まずに拒否する
func migrate(_ database: Database) throws {
    let version = Int(try database.rows("PRAGMA user_version").first?.first?.integer ?? 0)
    guard version <= migrations.count else { throw StoreError.newerSchema(found: version) }
    try database.execute("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;")
    guard version < migrations.count else { return }

    try database.transaction {
        for sql in migrations[version...] { try database.execute(sql) }
        try database.execute("PRAGMA user_version = \(migrations.count)")
    }
}
