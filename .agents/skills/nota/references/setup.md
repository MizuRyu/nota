# 外部クライアント・ハーネスの初回接続

1. **MCP サーバーを登録する**
   Nota を起動し、**設定 → MCP → MCP 書き込みを許可** を有効にする。接続先の stdio MCP 設定に名前 `nota`、実行ファイル `$HOME/.local/bin/nota-mcp`（`~` 非展開環境では絶対パス）、引数 `["--allow-write"]` を登録する。参照結果が古い場合は **設定 → MCP → 今すぐ書き出す** を実行する。
2. **自動ステータス同期アダプタを接続する（任意）**
   クライアントがセッションを再表示できる URL を持つ場合は環境変数 `NOTA_SESSION_LINK` に渡す（無ければ `--link` を省略する）。親セッションのユーザー入力から `nota://notes/<小文字uuid>` を抽出し、着手時・回答待ち時・完了時に Port CLI を呼ぶ（委譲された子エージェントでは親のリンクを上書きしないよう呼び出しを省く）。

   ```sh
   "$HOME/.local/bin/nota-mcp" set-status "$NOTE_ID" --status working --link "$NOTA_SESSION_LINK"
   "$HOME/.local/bin/nota-mcp" set-status "$NOTE_ID" --status needs_answer
   "$HOME/.local/bin/nota-mcp" set-status "$NOTE_ID" --status done --append-log "同期の設定が完了しました"
   ```

   `--log` は全文置換、`--append-log` は改行追記（併用不可、上限 UTF-8 16,384 バイト、`clear` または空文字で解除）。
3. **1 行で疎通を確認する**
   検証用メモの小文字 UUID を `NOTE_ID` に入れ、応答 JSON の返却と終了コードで判定する。

   ```sh
   out=$("$HOME/.local/bin/nota-mcp" set-status "$NOTE_ID" --status working 2>/dev/null) && test -n "$out" && echo OK || echo 'NG（nota-mcp の版・Nota 起動・書き込み許可・UUID を確認）'
   ```
