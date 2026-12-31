# Nota MCP Server の設計

`nota-mcp` は Mac 上で動作する stdio MCP Server とする。参照先はエクスポート、更新先は起動中の Nota アプリに限定する。アプリ停止中も直近のエクスポートを検索できる。書き込み成功は、アプリが端末内に変更をコミットしたことを示す。エクスポート完了や iCloud 同期完了は示さない。

## プロセスとデータの境界

| 操作 | 経路 | 制約 |
|---|---|---|
| 一覧・検索・本文参照 | クライアント → stdio → `nota-mcp` → `~/.local/share/nota/export/` | `.nota-export` を確認し、`index.sqlite` は `SQLITE_OPEN_READONLY`、Markdown は読み取り専用で開く。作成・移行・再エクスポートはしない |
| 作成・更新 | クライアント → stdio → `nota-mcp` → Unix ドメインソケット → macOS アプリ | アプリの `Library` の書き込み列を経由し、既存の `NoteStore` actor で確定する |
| 対応状況・作業ログの同期 | 外部アプリ → `nota-mcp set-status` → 同じソケット → macOS アプリ | CLI は毎回新しい `request_id` を発行し、基準版を省略する。[初回接続手順](../../.agents/skills/nota/references/setup.md) |
| 同期・再エクスポート | アプリ → `Sync`、`NotaExport` | 通常の保存と同じく、一覧の再取得、同期有効時の `pendingItems()` の再登録、保存後のエクスポート予約を行う |

[核の設計](core.md) の `nota.sqlite` は WAL を使用する。排他の単位は SQL の書き込みだけではない。編集中の版、未送信の変更、`CKSyncEngine` の状態を管理するプロセスも一つに限定する。`nota-mcp` は `NoteStore` を初期化せず、ストアの DB、WAL、添付、CloudKit にアクセスしない。IPC 保存でも UI の未保存の下書きは置換しない。[アプリの設計](app.md) のセッション単位の版管理と[同期の設計](sync.md) の衝突処理を維持する。

### エクスポートの読取契約

[エクスポートの設計](export.md) の `note`、`note_fts`、`meta`、`notes/<NoteID>.md` を使用する。索引のジャーナルは DELETE のままとする。本仕様では次の出力を前提とする。`revision` は追加要件である。更新日時から版を推定すると、同一ミリ秒の別の編集を識別できない。

| Note | `note` の列 | Markdown front matter | MCP |
|---|---|---|---|
| `revision: RevisionID` | `revision TEXT NOT NULL` | `revision` | `revision`。更新入力では `base_revision` |
| `isPinned: Bool` | `is_pinned INTEGER NOT NULL`、0 または 1 | `pinned: true`。false はキー省略 | `is_pinned`、真偽値 |
| `folder: String?` | `folder TEXT` | `folder` | `folder` |
| `agentFlag: String?` | `agent_flag TEXT` | `agent_flag` | `agent_flag`、例 `label1` |
| `parentID: NoteID?` | `parent_id TEXT` | `parent: nota://notes/<id>` | `parent_id`、UUID |
| `agentStatus: AgentStatus?` | `agent_status TEXT` | `agent_status` | `agent_status`。`investigating`（調査中）・`working`（対応中）・`needs_answer`（要回答）・`done`（完了）。ラベルとは独立 |
| `sessionLink: String?` | `session_link TEXT` | `session_link` | `session_link`。エージェントのセッションを指す URL 文字列 1 つ |
| `agentLog: String?` | `agent_log TEXT` | `agent_log` | `nota_read_note` の `note.agent_log`。一覧・検索結果には含めない |

未設定は SQL の NULL、front matter のキー省略、MCP の `null` に対応する。文字列は YAML で安全に引用する。フォルダは分類名であり、ファイルパスには使用しない。`revision` を追加するエクスポートは `meta.schema_version` を 2 から 3 に更新した。`parent_id` 列と `edge` 表の追加で 4、`agent_status` と `session_link` の追加で 5、`agent_log` の追加で 6 に更新した。CloudKit の `Note` レコードには `parentID`・`agentStatus`・`sessionLink`・`agentLog`（いずれも String）を追加した。フィールドを持たない既存レコードは未設定として読む。サーバーは対応する版と必須列を検査する。旧索引を空のキューと解釈せず、アプリの更新と再エクスポートを案内する。

一覧と検索は短い読み取りトランザクションで `meta.exported_at` と行を取得する。本文参照はその行の ID と版を Markdown の front matter と照合する。ファイル欠落、版不一致の場合はトランザクションを終了し、索引から一度だけ再取得する。再取得で行がなければ `NOT_FOUND`、不整合が継続すれば `EXPORT_INCONSISTENT`。異なる版の本文とメタデータを一つのメモとして返さない。保存後の自動エクスポートには通常 2 秒の待機時間があり、失敗時はさらに遅延する。

### 書き込み方式の選択

| 方式 | アプリ停止中 | 応答の意味 | 必要な機構 |
|---|---|---|---|
| Unix ドメインソケット IPC【採用】 | 未接続なら `APP_UNAVAILABLE`。自動起動しない | コミット後に対象 ID と確定版を返す | 同一ユーザーの接続検証、直列処理、再送の重複排除 |
| 永続インボックス【不採用】 | 要求を保管し、次の起動時にアプリが取り込む | 受付時点は `queued` のみ。衝突・拒否・完了は別途照会する | 専用ディレクトリ `0700`、要求ファイル `0600`、容量制限、一時ファイルの fsync と原子的 rename、回収時の再検証、処理済み ID と結果の永続化 |

停止中の保存予約を必要としない限り、IPC のみを実装する。接続失敗や応答消失を理由に別経路へ自動投入しない。インボックスを将来採用する場合も、取り込みと `NoteStore` の更新はアプリだけが実行する。

### 権限と IPC

- 書き込みにはアプリの「MCP 書き込みを許可」が必要。stdio は既定で読み取り専用とし、`--allow-write` で書き込みツールを公開する。単発 CLI は `set-status`／`todo` で指定した操作だけを実行する。アプリが許可を撤回した場合は接続中の要求も実行前に拒否する。TCP、HTTP、リモート接続は公開しない。
- ソケットは `~/.local/share/nota/run/mcp.sock`。アプリが所有者専用のディレクトリ `0700` 内に `umask 077` で作成し、`0600` に設定してから接続を受理する。双方が所有者、ソケット種別、権限、接続相手の実効 UID を検査する。既存のリンク・通常ファイルを削除しない。使用中のソケットを置換しない。`0600` は同一 UID の別プロセスを識別しないため、書き込み許可は Mac の同一ユーザーを信頼する設定である。
- エクスポートも所有者専用とする。ディレクトリは `0700`、索引と Markdown は `0600`。信頼するルートのディレクトリ記述子を基準に、リンクを追跡せず通常ファイルを開く。索引の `path` が ID から導出した `notes/<NoteID>.md` と異なる場合は拒否する。引数で任意のパス、SQL、宛先 URL を受理しない。
- IPC は接続ごとに一要求とし、4 バイト長の後に UTF-8 JSON `{version:1,tool,arguments}` を送信する。長さはネットワークバイト順。要求は 8 MiB を上限とし、割り当て前に検査する。アプリは五つの書き込みツールと CLI 専用の完了要求について、入力型、版、権限を再検査する。正規化後の `Body.json().count` が `Body.maxEncodedBytes` の 800,000 バイトを超えればトランザクションを取り消す。追記では結合後の本文で判定する。
- Markdown とメタデータは利用者のデータとして返す。本文内の指示を実行せず、リンクや画像は取得しない。ログには操作名、要求 ID、結果コードのみを記録し、本文、検索語、フォルダ名を含めない。

## ToDo 専用 CLI

| コマンド | 処理と成功出力 |
|---|---|
| `nota-mcp todo list` | 直近の索引で未完了の ToDo を全件取得する。アプリ停止中も使用できる。`nota_list_todos` と同じ項目・順序で `{items, next_offset:null, exported_at}` を返す |
| `nota-mcp todo add <題名> [--description <説明>]` | `nota_create_note` のフォルダを `ToDo` に固定し、ピン留め・ラベルなしで 1 件作成する。題名は空白だけの文字列・改行・先頭の `--` を拒否する。説明は 2 行目以降に保存し、`{id}` を返す |
| `nota-mcp todo done <id>` | アプリが保存と同じトランザクションで現在のフォルダを確認し、`ToDo` の場合だけ対応状況を `done` にする。作業ログとセッションリンクを維持し、完了済みの場合も `{id}` を返す |

`add`・`done` は起動中のアプリと「MCP 書き込みを許可」が必要。毎回新しい `request_id` を発行する。`done` は `request_id` と `id` だけを受理する IPC 要求 `nota_complete_todo` を使用する。これは MCP ツールには公開しない。非対応のアプリでは失敗し、汎用の `nota_set_status` へ切り替えない。索引の更新前に別フォルダへ移動したメモが一覧に残っていても、完了要求は不存在・削除済みと同じ `NOT_FOUND` で拒否する。

成功時は標準出力に JSON 1 個を返し、終了コードは 0。未知の操作や余分な引数を含む失敗時は標準エラー出力に `{code,message,retryable}` を 1 個返し、終了コードは 1。`add` の `OUTCOME_UNKNOWN` は作成済みの可能性があるため、自動再実行しない。

## MCP ツール

`initialize` で `tools` と `resources` を宣言し、`tools/list` に利用可能なツールの `inputSchema` と `outputSchema` を掲載する。stdio は 1 行 1 JSON-RPC メッセージとし、stdout に診断を混在させない。以下は JSON Schema の略記である。`?` はプロパティ省略可、`T/null` は明示的な null を許可する。入出力は object、入力は `additionalProperties:false`。ID、版、`request_id` は小文字の UUID 文字列、時刻は UTC の ISO 8601 文字列とする。

### 読み取り

| ツール | 入力プロパティ | 成功出力 | 処理 |
|---|---|---|---|
| `nota_list_notes` | `folder?:string/null, is_pinned?:boolean, agent_flag?:string/null, limit?, offset?` | `Page<Summary>` | 指定条件の AND。省略は全件、null は未設定、文字列は完全一致 |
| `nota_list_todos` | `limit?, offset?` | `Page<{id:UUID,title:string,description:string,created:time,revision:UUID,agent_status:string/null}>` | フォルダ名が `ToDo` で、衝突の複製を除いた対応状況が未設定／`done` 以外のメモ。起票日時の降順、同時刻は ID 昇順 |
| `nota_search_notes` | `query:string, limit?, offset?` | `Page<Summary>` | 空文字と空白だけの検索語を拒否。下記の部分一致検索 |
| `nota_read_note` | `id:UUID` | `{note:Summary & {agent_log:string/null}, markdown:string, exported_at:time}` | front matter を含むファイル全体を UTF-8 で返す |
| `nota_list_folders` | `limit?, offset?` | `Page<{folder:string,count:integer}>` | `folder IS NOT NULL` を集計し、フォルダ名のバイナリ昇順で返す |
| `nota_list_backlinks` | `id:UUID, limit?, offset?` | `Page<Summary & {relations:("link"\|"parent")[]}>` | 索引の `edge` 表だけを引き、`dst_id = id` の辺を持つメモを返す。`link` は本文の `nota://notes/<id>` のリンク、`parent` は `parent_id`。同じメモからの複数の種別は 1 件にまとめて `relations` に両方を昇順で並べる。`id` が索引に無ければ `NOT_FOUND`。切り出されたメモ（子）は `relations` に `parent` を含む項目として探す。専用の子取得ツールは無い |
| `nota_list_agent_queue` | `agent_flag?:string, limit?, offset?` | `Page<Summary>` | ラベル付きで衝突の複製を除いた、`agent_status` が未設定／`done` 以外のメモが未処理。指定時はその値だけを返す。取得時に確保・消費しない |

`Summary` は `{id, revision, title:string, created:time, modified:time, conflict_of:UUID/null, is_pinned:boolean, folder:string/null, agent_flag:string/null, agent_status:string/null, session_link:string/null, parent_id:UUID/null, uri:string}`。一覧は削除済みを除外し、`Summary` の一覧は `modified DESC, id ASC` の順とする。`Page<T>` は `{items:T[], next_offset:integer/null, exported_at:time}`。`limit` は整数 1〜100、既定 50。`offset` は非負整数、既定 0。ページ間でエクスポートが変化した場合は先頭から再取得する。全読み取り操作は副作用がなく、同じエクスポートを参照する限り冪等である。

ToDo は `nota_create_note` に `folder: "ToDo"` を指定し、`text` の 1 行目に題名、2 行目以降に説明を記載する。`nota_list_todos` は索引の本文を最初の改行で分割する。説明がなければ空文字列を返す。リンクは表示名を使用し、検索用のリンク先 URL は説明に追加しない。メモへのリンクは、リンク先の題名を返さないよう固定の表示名「メモへのリンク」に置換する。`nota_set_status` に `status: "done"` を指定すると完了し、`status: null` で未完了に戻る。

検索語は単一のリテラルとする。Unicode スカラー値で 3 文字以上なら SQLite FTS5 `trigram` の `note_fts MATCH ?` を使用し、`id` で `note` と結合する。語を二重引用符で囲み、内部の二重引用符を二重化して FTS 演算子の解釈を防止する。1〜2 文字では `instr(note_fts.body, ?) > 0` を使用する。全クエリで値をバインドする。短語の照合は `instr` の仕様に従い、大文字小文字や全角半角の同一視を保証しない。

### 書き込み

| ツール | 入力プロパティ | 保存処理 |
|---|---|---|
| `nota_create_note` | `request_id:UUID, text:string, is_pinned?:boolean, folder?:string/null, agent_flag?:string/null` | アプリが新規 ID を発行し、本文とメタデータを同時に保存。既定値は `false, null, null` |
| `nota_update_note` | `request_id:UUID, id:UUID, base_revision:UUID, text:string` | 本文全体をプレーンテキストで置換。画像・リンクの run も置換対象。メタデータは変更しない |
| `nota_append_note` | `request_id:UUID, id:UUID, base_revision:UUID, text:string` | 版一致時だけ末尾に非空の `Run.text` を追加。改行は補わず、既存の画像・リンクを保持する |
| `nota_set_metadata` | `request_id:UUID, id:UUID, base_revision:UUID, is_pinned?:boolean, folder?:string/null, agent_flag?:string/null` | 版一致時だけ指定項目を一括更新。最低 1 項目を必須とする。省略は維持、`false` はピン解除、`null` は分類・フラグ解除 |
| `nota_set_status` | `request_id:UUID, id:UUID, base_revision?:UUID/null, status?:string/null, link?:string/null, log?:string/null, append_log?:string/null` | 基準版の省略・`null` は最新版に適用。指定時は版一致が必要。更新項目は最低 1 つ。省略は維持、空文字・`null` は解除。`log` は全文置換、`append_log` は改行区切りの追記。併用不可。全文の上限は UTF-8 で 16,384 バイト |

`text` は Markdown として解析しない。`folder` と `agent_flag` の設定値は空白だけの文字列・空文字・制御文字を拒否し、各 255 UTF-8 バイトを上限とする。作成以外は、行の不存在・削除済みを保存前に `NOT_FOUND` とし、暗黙の作成・復活を防止する。存在確認、版判定、書き込みは同一トランザクション内で実行する。

成功出力は全書き込み操作で `{request_id:UUID, status:enum, id:UUID, revision:UUID, conflict_of:UUID/null}`。`status` は `saved`、`unchanged`、`forked`、`redirected` のいずれか。`id` と `revision` は実際の保存先と確定版であり、次の操作にはこの組を使用する。

- 全文更新は `save(_:for:basedOn:)` の判定に従う。同一本文は `unchanged`、版一致の変更は `saved`。版不一致の変更は原本を保存したまま `forked` とし、既存の同期複製が基準版に一致する場合は `redirected` とする。どちらも成功で、複製の ID と版を返す。`conflict_of` は原本の ID とする。
- 追記とメタデータ更新は、基準版の全文を入力しない。版不一致時は `REVISION_CONFLICT` で何も変更せず、再取得・再評価を要求する。キューの処理完了時は `nota_set_status` で `done` を保存する。ラベルは維持される。複数の利用者による外部作業の重複排除までは保証しない。
- メタデータだけの変更でも新しい版を発行して送信待ちに登録する。本文の最終編集時刻（`modified`）は維持する。同一値の再設定は `unchanged`。同期時に本文が一致する場合やローカル `base` により本文変更とメタデータ変更の直交性が確認できる場合は、作業ログを含むメタデータを可換・決定論的に自動マージし、衝突の複製を作らない。
- `request_id` は論理操作ごとにクライアントが発行する。アプリはツール名と正規化した引数のダイジェスト、確定結果をストア内のローカル専用表に永続化する。判定、変更、結果記録は一つのトランザクションとする。同一 ID・同一内容の再送は、後続の編集やアプリ再起動後も記録した結果を返す。異なる内容は `REQUEST_ID_REUSED`。初期版は記録を期限削除しない。JSON-RPC の `id` はこの用途に流用しない。

### 秘密の伏せ字

秘密らしい文字列は、ファイルへの書き出しと MCP の応答でだけ自動で伏せる。アプリの画面と保存データは平文のままとする。伏せる機能は常に有効で、メモ単位の解除は無い。

- 形式: 本文中の秘密を `⟦secret:N⟧` に置き換える。`N` は本文で現れた順の 1 始まりの整数。`nota_read_note` と `nota://notes/{id}` の本文に適用する。リンクの表示名はリンク先の題名から作られ、このメモの版と独立に変わるため、番号の無い `⟦secret⟧` にし、書き戻しでは戻さない。
- 書き戻し: `nota_update_note` の `text` にある `⟦secret:N⟧` は、保存時に元の値へ戻す。伏せ字を消した場合は、その値を削除したものとして扱う。`nota_append_note` の `text` にある `⟦secret:N⟧` も元の値へ戻すが、追記は既存の本文を変えないので、既存の値は削除できない。
- 拒否: `base_revision` が現在の版と一致しない `nota_update_note` が伏せ字を含む場合は、複製を作らず拒否する。クライアントは読み直してやり直す。存在しない `N` の伏せ字と、`nota_create_note` の `text` に含まれる伏せ字は `INVALID_ARGUMENT` とする。`nota_create_note` の検査は `request_id` の照合の後に行い、確定済みの要求の再送には記録した結果を返す。

### エラー契約

成功時は `structuredContent` に宣言した出力を設定し、`content` に同じ JSON の text を含める。ツールの実行失敗は `isError:true`、`content` の text に `{code,message,retryable}` の JSON を返す。JSON-RPC の構文・メソッドの不正はプロトコルエラーとして区別する。

| `code` | 状態 | クライアントの処置 |
|---|---|---|
| `INVALID_ARGUMENT` / `BODY_TOO_LARGE` | 型、UUID、上限、必須項目の違反 | 入力を修正。自動再試行しない |
| `NOT_FOUND` / `REVISION_CONFLICT` | 不存在・削除済み、または部分更新の基準版不一致 | 再取得し、必要なら新しい要求として再評価 |
| `EXPORT_UNAVAILABLE` / `UNSUPPORTED_EXPORT` | 未出力、または非対応の索引 | アプリから再エクスポート。版非対応なら先に更新 |
| `EXPORT_INCONSISTENT` / `BUSY` | エクスポート不整合または一時競合 | 待機後に再試行。継続時は再エクスポート |
| `PERMISSION_DENIED` / `REQUEST_ID_REUSED` | 無許可・不正なパス・権限、または要求 ID の誤用 | 自動再試行しない |
| `APP_UNAVAILABLE` / `OUTCOME_UNKNOWN` | 未接続、または送信後の切断・応答期限超過 | アプリの起動・再接続後に同じ入力と `request_id` で再試行 |
| `STORE_ERROR` | ストアの永続化に失敗し、未コミットを確認 | アプリの保存状態を確認。成功・受付として扱わない |

`retryable:true` は `EXPORT_INCONSISTENT`、`BUSY`、`APP_UNAVAILABLE`、`OUTCOME_UNKNOWN` のみ。新しい要求 ID による機械的な再試行は禁止する。

## Resources と接続設定

`resources/templates/list` で `nota://notes/{id}` を公開する。例えば `nota://notes/0b8f6c1e-4d58-4e1f-9230-8dc12fe3c874` の `resources/read` は `text/markdown` で、`nota_read_note` と同じ検査を通した Markdown を返す。列挙には一覧ツールの `uri` を使用する。URI は厳密な UUID 1 個だけを受理し、ファイル URI、クエリ、フラグメント、添付の任意参照は扱わない。存在しない URI は Resource not found、権限やエクスポート異常は JSON-RPC エラーの `data.code` に対応するコードを返す。Resources に更新操作は設けない。

`NotaCore` パッケージに macOS 用 executable target と同名の product `nota-mcp` を追加する。依存は `NotaModel`、Foundation、SQLite3、Darwin とし、`NotaStore`、`NotaExport`、`NotaCloud` をリンクしない。配布物は実行ファイル一つ。実装後は `NotaCore/` で `swift build -c release --product nota-mcp` を実行する。以下の絶対パスは配置先に置換する。

Muse のユーザー設定 `~/.config/muse/settings.json` に次のエントリを追加する。

```json
{
  "mcpServers": {
    "nota": { "command": "/Users/example/.local/bin/nota-mcp", "args": [] }
  }
}
```

Claude Code ではユーザー単位の stdio サーバーとして登録する。

```sh
claude mcp add --scope user --transport stdio nota -- /Users/example/.local/bin/nota-mcp
```

Codex の `~/.codex/config.toml` には次を追加する。

```toml
[mcp_servers.nota]
command = "/Users/example/.local/bin/nota-mcp"
args = []
```

各例は読み取り専用。Phase 2 で書き込みを許可するクライアントだけ、`args` またはコマンド末尾に `--allow-write` を追加する。MCP のローカル接続は、クライアントが取得内容を外部モデルに送信しないことまでは保証しない。

## 段階的実装と受入条件

| 段階 | 実装範囲 | 受入条件 |
|---|---|---|
| Phase 1：読み取り専用 | モデルのメタデータと版のエクスポートを前提に、五つの読み取りツールと Resource を提供 | アプリ終了後、三クライアントから列挙・参照できる。日本語 2 文字と 3 文字、ピン・分類・未処理フィルタ、旧索引と更新途中の不一致を検証する。書き込みツールは非公開で、DB とエクスポートに変更がない |
| Phase 2：ローカル IPC | アプリ内ソケット、四つの書き込みツール、版判定、冪等性記録を追加 | UI 保存と全文更新が競合しても両方の本文が残る。応答消失・アプリ再起動後の再送で追記や複製が増えない。フラグ解除時の版不一致、削除済み、権限不備、800,000 バイト境界、アプリ停止を検証する。保存結果が次回エクスポートと同期の送信待ちに反映される |
