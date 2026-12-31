# 書き出しのターゲット `NotaExport` の設計

対象は [plan.md](../plan.md) の段階 P7 である。Mac のアプリが保存しているメモを、エージェントが読める Markdown ファイルと SQLite の索引に書き出す。モデルから Markdown への対応は [core.md](core.md) の「対応の表」が正である。

## 構成

`NotaCore` のパッケージにターゲット `NotaExport` を追加する。依存は `NotaModel`、`NotaStore`、OS の SQLite3 と UniformTypeIdentifiers である。

書き出しを呼ぶのは Mac のアプリのプロセスだけである。`NoteStore` は書き込むプロセスを 1 つに限定しているので、アプリの外から `NoteStore` を開くコマンドは作成しない。アプリの外のプロセスは、書き出した結果だけを読む。

```swift
public struct ExportSummary: Equatable, Sendable {
    public let notes: Int                 // 書き出しの後に存在するメモのファイルの件数
    public let written: Int               // 内容が変化して書き込んだメモと画像のファイルの件数。索引は数えない
    public let removed: Int               // 対応するメモが無くなって削除したメモと画像のファイルの件数
    public let missingAttachments: Int    // 実体が未受信の画像の参照の件数
}
public enum ExportError: Error, Equatable { case foreignDirectory }
extension NoteStore {
    public func export(to root: URL) throws -> ExportSummary
}
public func markdown(for note: Note, attachmentPath: (AttachmentID) -> String?) -> String
```

`export(to:)` は `NoteStore` の actor の中で実行し、途中に中断点を持たない。同じストアからの書き出しは 1 件ずつ実行され、各回は同じ時点のメモと添付を出力する。後から開始した書き出しの結果が、先に開始した書き出しの結果で上書きされることは無い。書き出しの間は、ストアへの保存が待機する。

`markdown(for:attachmentPath:)` は純粋関数である。`attachmentPath` は、実体がある添付に対して Markdown のファイルからの相対パスを返し、実体が無い添付に対して nil を返す。

## 出力

```
<root>/
  .nota-export          書き出しが作成した出力先であることを示す空のファイル
  notes/<NoteID>.md
  attachments/<AttachmentID>.<拡張子>
  index.sqlite
```

- 出力先は利用者が選択するディレクトリである。`.nota-export` が無い出力先は、空の場合だけ受理して `.nota-export` を作成する。既存の項目がある場合は `foreignDirectory` で拒否し、何も変更しない。
- 書き出しは毎回、削除済みでない全部のメモを対象にする。差分の管理はしない。メモが数千件を超えて所要時間が実測で 1 秒を超えた時点で、差分の方式を追加する。
- ファイルは、内容が既存のファイルと異なる場合だけ書き込む。エージェントが更新時刻で変更を判定できるようにするためである。書き込みは一時ファイルへの書き込みと rename で行う。
- `notes/` にあって、削除済みでないメモに対応しない `.md` のファイルは削除する。`attachments/` にあって、書き出したメモが参照しないファイルも削除する。削除の対象は、名前がメモの ID か添付の ID の形式と一致する通常のファイルだけである。ディレクトリとリンクは削除しない。
- 添付の拡張子は `UTType(typeIdentifier)?.preferredFilenameExtension` で求め、求められない場合は `bin` にする。
- `index.sqlite` は、全部の行を 1 つのトランザクションで置換する。読み取るプロセスは、置換の前か後の索引だけを読む。開いたままの読み取りの接続は、次の問い合わせで新しい内容を読む。ファイルを置換する方式は、開いたままの接続が古いファイルを読み続けるので使用しない。ジャーナルのモードは DELETE にして、`-wal` と `-shm` のファイルを作成しない。
- 処理の順序は、メモと画像のファイルの書き込み、索引の更新、不要になったファイルの削除である。索引が指すファイルは、索引の更新まで存在する。

## 秘密の伏せ字化

- 本文（Markdown の front matter より後ろ）と索引の `note.title`・`note.body`・`note_fts` の `title`・`body` は、`SecretRedactor.redact` で秘密（API キー・秘密鍵・パスワード類・カード番号）を `⟦secret:N⟧` にした本文から作る。`Run.text` が対象で、N は本文の全体で出現順の通し番号である。`Run.link` の表示名は、リンク先の本文の秘密を切り詰める前に番号の無い `⟦secret⟧` にしてから作る。題名は伏せ字化後の本文の先頭行である。元の値は書き出し先のどのファイルにも残らない。索引は毎回 `note_fts` を作り直し、確定後に `VACUUM` で空きページを除くので、以前の版が平文で書いた索引の内容も残らない。
- front matter には本文由来の値を入れない。`nota://notes/<UUID>` のリンクの辺（`edge`）は従来どおり作る。UUID・リンク・commit ID・URL は検出の対象でなく、伏せられない。
- 既定で常に有効であり、メモ単位の解除は無い。`NoteStore` と画面の本文は平文のままである。
- 伏せ字化は `Export.swift` が `SecretRedactor.redact(_: Body)` で、Markdown と索引を作る前に 1 回だけ行う。MCP の書き戻し（`NoteStore+Agent.swift` の `restoringSecrets`）も保存済みの本文に同じ関数を使うので、同じ版の本文なら N が一致する。
- 既存の書き出しの書き直し: 書き出しは毎回、全メモの内容を既存のファイルと比較する。伏せ字化で内容が変わるメモの Markdown は、アプリの更新後の最初の書き出しで書き直される。索引は毎回全行を置換する。伏せ字化だけでは `schema_version` は変更しない。

## Markdown

```markdown
---
id: 0b8f6c1e-…
created: 2026-11-28T02:04:04.123Z
modified: 2026-11-28T02:10:00.000Z
conflict_of: 7d1c…
parent: nota://notes/3a9e…
---
本文
```

- `agent_log` は作業ログがある場合だけ、改行をエスケープした文字列として出力する。本文の伏せ字化・全文検索の対象外。
- `conflict_of` は衝突の複製だけに出力する。
- `parent` は切り出して作成したメモ（`parentID` を持つメモ）だけに出力する。
- `Run.link` が `nota://notes/<id>` で、書き出すメモに解決できる場合、表示文字列にはリンクに保存した文字列ではなくリンク先の現在のタイトル（`NoteLink.displayTitle`）を使う。索引の `title`・`body` にも同じ文字列を使う。
- `Run.text` は、CommonMark が記法として解釈する文字の前に `\` を付与する。対象は、位置に関係なく `\`、`` ` ``、`*`、`_`、`[`、`]`、`<`、`>`、`&`、`|`、`~`、`!` である。`!` は、テキストの末尾にあると直後のリンクを画像の記法にする。行の先頭の空白の後にある `#`、`+`、`-`、`=` と、行の先頭の数字の列に続く `.` と `)` も対象にする。改行は変更しない。
- 本文の行の先頭の空白とタブが 4 桁以上の字下げ（タブは次の 4 の倍数の桁まで進める）になる場合、その行の最初の空白を文字参照（`&#32;` または `&#9;`）にする。字下げのコードブロックにせず、空白の文字を残すためである。字下げの後の文字は複数の run にまたがるので、本文の全体で判定する。空白だけの行は空行のまま変更しない。
- `Run.link` は、表示文字列が URL と等しい場合も含めて `[表示文字列](<URL>)` にする。表示文字列は `Run.text` と同じ規則でエスケープする。山括弧で囲む宛先は文字参照を解釈するので、URL の中の `&` は `&amp;` にする。URL の中の空白と山括弧は、`URL` の型が符号化済みである。自動リンクの記法は、文字参照の解釈がパーサーで異なるので使用しない。
- `Run.image` は `![](../attachments/<ID>.<拡張子>)` にする。実体が未受信の場合は、画像の記法を出力せず `<!-- missing-attachment: <ID> -->` を出力する。

## 索引

```sql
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
CREATE VIRTUAL TABLE note_fts USING fts5(id UNINDEXED, title, body, tokenize = 'trigram');

-- 書き出したメモ同士の関係。src_id のメモが dst_id のメモを指す
CREATE TABLE edge (
  src_id TEXT NOT NULL,
  dst_id TEXT NOT NULL,
  kind   TEXT NOT NULL,           -- 'link'（本文の nota://notes/<id>）または 'parent'（parent_id）
  PRIMARY KEY (src_id, dst_id, kind)
) STRICT, WITHOUT ROWID;
```

`edge` は `note` と同じトランザクションで全部を作り直す。削除済みメモは `note` にも `edge` にも無く、削除済みメモへの辺、自己リンクも作らない。同じリンクが本文に複数あっても 1 行にする。`meta.schema_version` は `"6"` である。

FTS5 の `trigram` は 3 文字未満の検索語で 0 件を返す。ToDo の `note.body` は説明に検索用の URL が混入しないよう表示文字列だけを保持する。`note_fts.body` は全メモでリンク先 URL を含むため、3 文字未満の検索語ではこの列に対する `instr` を使用する。この規則を `index.sqlite` の中の表 `meta` の行 `search_hint` にも文字列で保存し、読み取る側が索引だけから規則を取得できるようにする。

```sql
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;  -- schema_version、exported_at、search_hint
```

## テスト

| 番号 | 検証する振る舞い |
|---|---|
| E01 | 見本のメモの Markdown が、front matter、テキスト、画像の相対パス、リンクを本文の順序で含む |
| E02 | 記法として解釈される文字を含むテキストが、CommonMark の解釈で元の文字列に戻る。対象の文字ごとに 1 件 |
| E03 | リンクは `[表示文字列](<URL>)` になり、直前の `!` で画像にならず、URL の中の `&` が文字参照として解釈されない。Foundation の Markdown のパーサーで、宛先と種別が保存した値と一致することを確認する |
| E04 | 実体が未受信の画像は、画像の記法ではなく `missing-attachment` のコメントになる |
| E05 | 書き出しの後に、`notes/` のファイルの集合が削除済みでないメモの ID の集合と一致し、画像のファイルが `attachments/` に存在して内容が一致する |
| E06 | 内容が変化していない再実行は `written` が 0 で、ファイルの更新時刻が変化しない |
| E07 | メモの編集の後の再実行で、そのメモのファイルだけが更新され、古い本文が残らない |
| E08 | メモの削除の後の再実行で、そのメモのファイルと、参照されなくなった画像のファイルが削除される |
| E09 | 衝突の複製は独立したファイルになり、front matter の `conflict_of` と索引の `conflict_of` が元のメモの ID である |
| E10 | 別の SQLite の接続が `index.sqlite` を読み取り専用で開き、3 文字以上の日本語の検索語で `note_fts` から、2 文字の検索語で `instr` から、メモの ID と Markdown のパスを取得できる。パスのファイルが存在する |
| E11 | 再実行の後の `index.sqlite` に、削除したメモの行が無く、`-wal` と `-shm` のファイルが存在しない |
| E12 | 書き出しの形式と一致しない名前のファイルと、名前が一致するディレクトリは削除されない |
| E13 | 書き出しの印が無く、既存の項目がある出力先は拒否され、何も変更されない |
| E14 | 本文の途中に NUL があっても、索引の本文は後続の文字を保持する |
| E16 | 再実行の前から開いている読み取りの接続が、再実行の後に新しい内容を読める |
| E17 | 本文のリンクと `parent_id` から `edge` が作られ（`link`・`parent`・両方）、削除済みメモの辺が無い。front matter に `parent` が出力され、内部リンクの表示名が現在のタイトルになる |
| E18 | 行の先頭の 4 桁以上の字下げ（本文の先頭、空行の後、タブ、空白とタブの混在、字下げの後のリンク）が、Foundation の Markdown のパーサーでコードブロックにならず、空白とタブの並びを含む本文の文字とリンクの宛先が残る。字下げの先頭の空白だけが文字参照になり、字下げの後に `missing-attachment` のコメントが続く行も同じである。旧形式のファイルは次の書き出しで 1 回だけ書き直される |

E02 の「元の文字列に戻る」は、エスケープした文字列から `\` と直後の 1 文字の組を直後の 1 文字に置換した結果が元の文字列と一致すること、およびエスケープした文字列の中に、`\` が直前に無い対象の文字が存在しないことで検証する。

## 既知の制約

- エスケープは、行末の 2 個の空白を対象にしていない。CommonMark は強制の改行として解釈するが、本文の改行の位置に `<br>` が出るだけで、文字は欠落しない。
- 行の先頭にある `missing-attachment` のコメントは HTML のブロックを開始し、同じ行の残りの文字が HTML として解釈される。CommonMark と GFM のパーサーでは、その行のエスケープの `\` が表示に残り、`<` で始まる文字列とリンクの記法が表示から欠落または露出する。
- テキストのエスケープの多くは、実際の CommonMark のパーサーで検証していない。E02 は文字列の操作で検証している。リンクは E03、字下げは E18 が Foundation のパーサーで検証している。
- GFM の拡張の自動リンクは、`\` で区切られない。本文に書いた URL の中の `_`、`~`、`&` 等に付与した `\` が、リンクの宛先と表示に残る。
- メモと画像のファイルと索引は、同時には切り替わらない。書き出しが途中で失敗すると、新しい Markdown と古い索引が残り、次の成功した書き出しで一致する。読み取る側は、索引の `path` のファイルが存在しない場合に索引を問い合わせ直す。版ごとのディレクトリを作成して一括で切り替える方式は、読み取る側の実装が存在する P3 の後に、不一致が実際に問題になった時点で追加する。
- エスケープした Markdown は、表示の結果が本文と一致することを優先している。`\` を含まない本文は、索引の `note.body` から取得できる。
- 字下げの先頭の空白は `&#32;`（タブは `&#9;`）として Markdown に残る。nota-mcp の `nota_read_note` は Markdown を加工せず返すので、読み手が文字参照を復号せずに `nota_update_note` へ渡すと、文字参照が本文の文字として保存される。復号を応答と読み手のどちらで行うかは未決定で、`MCPReaderTests` に既知の不具合として記録している。

## 省略した機能と追加の条件

- 書き出しの契機は P3 のアプリが決定する。保存と同期の適用の後に呼ぶ案を候補とする。
- 出力先の選択と App Sandbox の権限は P3 で確認する。
