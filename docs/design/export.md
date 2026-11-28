# 書き出しのターゲット `SchedaExport` の設計

対象は [plan.md](../plan.md) の段階 P7 である。Mac のアプリが保存しているメモを、エージェントが読める Markdown ファイルと SQLite の索引に書き出す。モデルから Markdown への対応は [core.md](core.md) の「対応の表」が正である。

## 構成

`SchedaCore` のパッケージにターゲット `SchedaExport` を追加する。依存は `SchedaModel`、`SchedaStore`、OS の SQLite3 と UniformTypeIdentifiers である。

書き出しを呼ぶのは Mac のアプリのプロセスだけである。`NoteStore` は書き込むプロセスを 1 つに限定しているので、アプリの外から `NoteStore` を開くコマンドは作成しない。アプリの外のプロセスは、書き出した結果だけを読む。

```swift
public struct ExportSummary: Equatable, Sendable {
    public let notes: Int                 // 書き出しの後に存在するメモのファイルの件数
    public let written: Int               // 内容が変化して書き込んだファイルの件数
    public let removed: Int               // 対応するメモが無くなって削除したファイルの件数
    public let missingAttachments: Int    // 実体が未受信の画像の参照の件数
}
public func export(from store: NoteStore, to root: URL) async throws -> ExportSummary
public func markdown(for note: Note, attachmentPath: (AttachmentID) -> String?) -> String
```

`markdown(for:attachmentPath:)` は純粋関数である。`attachmentPath` は、実体がある添付に対して Markdown のファイルからの相対パスを返し、実体が無い添付に対して nil を返す。

## 出力

```
<root>/
  notes/<NoteID>.md
  attachments/<AttachmentID>.<拡張子>
  index.sqlite
```

- 書き出しは毎回、削除済みでない全部のメモを対象にする。差分の管理はしない。メモが数千件を超えて所要時間が実測で 1 秒を超えた時点で、差分の方式を追加する。
- ファイルは、内容が既存のファイルと異なる場合だけ書き込む。エージェントが更新時刻で変更を判定できるようにするためである。書き込みは一時ファイルへの書き込みと rename で行う。
- `notes/` にあって、削除済みでないメモに対応しない `.md` のファイルは削除する。`attachments/` にあって、書き出したメモが参照しないファイルも削除する。削除の対象は、名前がメモの ID か添付の ID の形式と一致するファイルだけである。出力先は利用者が選択するディレクトリなので、利用者が置いたファイルを削除しないためである。
- 添付の拡張子は `UTType(typeIdentifier)?.preferredFilenameExtension` で求め、求められない場合は `bin` にする。
- `index.sqlite` は、一時ファイルに全部を作成してから rename で置換する。読み取るプロセスが、作成の途中の索引を読まないようにするためである。ジャーナルのモードは DELETE にして、`-wal` と `-shm` のファイルを作成しない。一時ファイルの名前は `.index-<UUID>.sqlite` で、作成の途中でプロセスが終了して残ったファイルは、次の書き出しの開始で消去する。

## Markdown

```markdown
---
id: 0b8f6c1e-…
created: 2026-11-28T02:04:04.123Z
modified: 2026-11-28T02:10:00.000Z
conflict_of: 7d1c…
---
本文
```

- `conflict_of` は衝突の複製だけに出力する。
- `Run.text` は、CommonMark が記法として解釈する文字の前に `\` を付与する。対象は、位置に関係なく `\`、`` ` ``、`*`、`_`、`[`、`]`、`<`、`>`、`&`、`|`、`~` である。行の先頭の空白の後にある `#`、`+`、`-`、`=` と、行の先頭の数字の列に続く `.` と `)` も対象にする。改行は変更しない。
- `Run.link` は `[表示文字列](<URL>)` にする。表示文字列は `Run.text` と同じ規則でエスケープする。URL の中の `<`、`>`、空白はパーセントエンコードする。表示文字列が URL と等しい場合は `<URL>` にする。
- `Run.image` は `![](../attachments/<ID>.<拡張子>)` にする。実体が未受信の場合は、画像の記法を出力せず `<!-- missing-attachment: <ID> -->` を出力する。

## 索引

```sql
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
```

FTS5 の `trigram` は 3 文字未満の検索語で 0 件を返す。読み取る側は、3 文字未満の検索語では `note` の `body` に対する `instr` を使用する。この規則を `index.sqlite` の中の表 `meta` の行 `search_hint` にも文字列で保存し、読み取る側が索引だけから規則を取得できるようにする。

```sql
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;  -- schema_version、exported_at、search_hint
```

## テスト

| 番号 | 検証する振る舞い |
|---|---|
| E01 | 見本のメモの Markdown が、front matter、テキスト、画像の相対パス、リンクを本文の順序で含む |
| E02 | 記法として解釈される文字を含むテキストが、CommonMark の解釈で元の文字列に戻る。対象の文字ごとに 1 件 |
| E03 | 表示文字列が URL と等しいリンクは `<URL>` になり、URL の中の空白と山括弧はパーセントエンコードされる |
| E04 | 実体が未受信の画像は、画像の記法ではなく `missing-attachment` のコメントになる |
| E05 | 書き出しの後に、`notes/` のファイルの集合が削除済みでないメモの ID の集合と一致し、画像のファイルが `attachments/` に存在して内容が一致する |
| E06 | 内容が変化していない再実行は `written` が 0 で、ファイルの更新時刻が変化しない |
| E07 | メモの編集の後の再実行で、そのメモのファイルだけが更新され、古い本文が残らない |
| E08 | メモの削除の後の再実行で、そのメモのファイルと、参照されなくなった画像のファイルが削除される |
| E09 | 衝突の複製は独立したファイルになり、front matter の `conflict_of` と索引の `conflict_of` が元のメモの ID である |
| E10 | 別の SQLite の接続が `index.sqlite` を読み取り専用で開き、3 文字以上の日本語の検索語で `note_fts` から、2 文字の検索語で `instr` から、メモの ID と Markdown のパスを取得できる。パスのファイルが存在する |
| E11 | 再実行の後の `index.sqlite` に、削除したメモの行が無く、`-wal` と `-shm` のファイルが存在しない |
| E12 | 書き出しの形式と一致しない名前のファイルは削除されず、作成の途中で残った索引の一時ファイルは消去される |

E02 の「元の文字列に戻る」は、エスケープした文字列から `\` と直後の 1 文字の組を直後の 1 文字に置換した結果が元の文字列と一致すること、およびエスケープした文字列の中に、`\` が直前に無い対象の文字が存在しないことで検証する。

## 既知の制約

- エスケープは、行の先頭の 4 個以上の空白とタブ、行末の 2 個の空白を対象にしていない。CommonMark は前者を字下げのコードブロック、後者を強制の改行として解釈する。
- 行の先頭にある `missing-attachment` のコメントは HTML のブロックを開始し、同じ行の残りの文字が HTML として解釈される。
- 実際の CommonMark のパーサーでの解釈は検証していない。E02 は文字列の操作で検証している。
- エスケープした Markdown は、表示の結果が本文と一致することを優先している。`\` を含まない本文は、索引の `note.body` から取得できる。

## 省略した機能と追加の条件

- 書き出しの契機は P3 のアプリが決定する。保存と同期の適用の後に呼ぶ案を候補とする。
- 出力先の選択と App Sandbox の権限は P3 で確認する。
- memo-night の索引の試作 `memo-index.ts` との統合はしない。試作は別の入力を対象にしていて、統合の要否は P3 の後に本人が決定する。
