# 外部アプリと Nota の初回接続

1. **MCP を登録する**
   Mac で Nota を起動し、設定 → MCP →「MCP 書き込みを許可」を有効にする。連携先の stdio MCP サーバーに名前 `nota`、起動コマンド `~/.local/bin/nota-mcp --allow-write` を登録する。`~` を展開しないクライアントでは実行ファイルの絶対パスと引数を分ける。読み取り結果が古い場合は「今すぐ書き出す」を実行する。
2. **対応状況を自動で同期する場合はフックを設定する**
   アプリ側のアダプタで対象メモの UUID を `NOTE_ID`、そのセッションの URL を `NOTA_SESSION_LINK` に設定する。Nota 側の共通コマンドを prompt・stop フックで呼ぶ。URL がなければ `--link` を省略する。

   ```sh
   # prompt
   ~/.local/bin/nota-mcp set-status "$NOTE_ID" --status working --link "$NOTA_SESSION_LINK"
   # stop で作業完了時のみ実行。回答待ちなら needs_answer を使う
   ~/.local/bin/nota-mcp set-status "$NOTE_ID" --status done --append-log "- 済：作業完了"
   ```

   `--log` は全文置換、`--append-log` は改行区切りの追記。併用不可。上限は UTF-8 で全文 16,384 バイト。`clear`・空文字は解除。CLI は毎回新しい要求 ID を発行するため、応答不明時は追記前にログを確認する。
3. **疎通を確認する**
   `NOTE_ID` に検証用メモの UUID を設定する。次のコマンドはそのメモの対応状況を「対応中」に変更し、結果を 1 行で表示する。

   ```sh
   ~/.local/bin/nota-mcp set-status "$NOTE_ID" --status working >/dev/null 2>&1 && echo OK || echo 'NG（Nota の起動・書き込み許可・メモ ID を確認）'
   ```
