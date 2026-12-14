# 選択範囲の切り出しの設計

選択した文章を新規メモへ移し、元の場所に新規メモへのリンクを残す機能の設計である。モデルと保存は [core.md](core.md)、同期は [sync.md](sync.md)、書き出しは [export.md](export.md)、MCP は [mcp.md](mcp.md) が正である。この文書は、その 4 つへの変更の決定事項をまとめる。各設計書への反映は別の issue が行う。

## 1. 内部リンクの表現

新しい run 種別は作らず、既存の `.link(text:, url: "nota://notes/<id>")` を使う。`formatVersion` は 1 のままである。

- 理由: 現状のデコードは未知の run 種別で本文全体が失敗するので、新種別を足すと旧版が本文を読めなくなる。link run であれば Markdown の書き出しも `searchText` もそのまま動く。
- 表示名は描画時に解決する。`BodyText.attributedString` が `nota://notes/` のリンクを見つけたら、リンク先の現在のタイトルに差し替える。タイトルが無いときは本文の先頭 20 文字とする（既存のタイトル導出に 20 文字への切り詰めを足す）。
- 保存する `text` はスナップショットである。解決できないとき（削除済み・未同期）と、書き出しと MCP が使う。リンクを編集すると `body(from:)` が解決後のタイトルを保存するので、自然に更新される。
- 書き出しの Markdown と索引でも同じ解決関数でタイトルを差し込む。
- リンクは原子的で、中を編集できない。ユーザーが文字を入力しても `normalize` がリンクを壊さないことを、テストで確認する。

不採用:

- 保存時に表示名を焼き込む方式。タイトルを変えるたびに参照元のメモをすべて書き換えるので、revision の更新と同期の衝突が増える。
- 新 run 種別 `.noteLink(id:)`。`formatVersion` 2 が必要になり、旧版が本文を読めない。

## 2. 親メモの保持

- `notes` テーブルに `parent_id TEXT NULL` を追加し、索引を張る。外部キー制約は付けない。
- CKRecord に任意の文字列項目 `parentID` を足す。`CKReference` にはしない。親の削除が子へ連鎖するのを避けるためである。
- 切り出しでメモを作る時に一度だけ設定し、以後は変更しない。
- 移行は既存の仕組みに従い、`ALTER TABLE ... ADD COLUMN` を 1 本追加する。
- 書き出し索引の `schema_version` は `"4"` にする。
- 親が削除済みのとき、親の名前を灰色で「削除済み」と表示し、戻る導線は出さない。親が未同期で存在しないときは「見つかりません」と表示し、クラッシュしない。
- 衝突で作る複製は、元の `parent_id` を引き継ぐ。

不採用: 本文のリンクから親を導出する案。リンクを消すと親子の関係が消え、単なる参照と区別もできない。

リスク: 旧版の同期が `parentID` を落とすおそれがある。自分の端末だけで使う前提で許容する。

## 3. バックリンク

`index.sqlite` に `edge(src_id, dst_id, kind)` を作る。主キーは 3 列すべてである。

| kind | 意味 |
|---|---|
| `link` | 本文の `nota://notes/<id>` |
| `parent` | `parent_id` |

- 既存の全再構築と同じトランザクションで作る。削除済みのメモは含まない。
- アプリ内にバックリンク用のテーブルは持たない。画面で必要なのは親へ戻る導線だけで、`parent_id` で足りる。
- MCP は索引だけを引く。新しいツール `nota_list_backlinks {id, limit?, offset?}` を足す。戻り値は既存と同じ `{items, next_offset, exported_at}` で、各 item は既存の要約項目に `relations: ["link"|"parent"]` を足したものである。同じ src が複数の種別を持つときは 1 件にまとめ、`relations` に両方を入れる。
- 要約項目と `nota_read_note` の `note` に `parent_id`（無ければ null）を足す。子を下るには `nota_list_backlinks` を呼び、`relations` に `parent` を含む項目を探す。専用のツールは作らない。
- Markdown の front matter に `parent: nota://notes/<id>` を足す。リソース `nota://notes/{id}` は既存のものを使う。

不採用:

- MCP がファイルを走査してバックリンクを求める案。「索引だけを読む」という境界が崩れる。
- ストアに `edge` テーブルを置く案。画面で使う場所が無く、同期と衝突の整合の負担だけが増える。

## 4. UI の接点

### 切り出しの処理

- 純関数 `Body.extract(range:) -> (rest: Body, extracted: Body)` を `NotaModel` に置く。Linux でテストできる。画像 run も選択範囲に含めて移動する。空白だけの選択は不可とし、コマンドも無効にする。
- `EditorController` は次の順で行う。(a) `library` で子メモを作成して保存する。(b) 親のテキストビューの選択範囲を、`applyEdit` でリンクの attributedString に置換する。
- (b) は `shouldChangeText` を通す 1 回の編集なので、Undo は 1 手である。ストアをまたぐ単一トランザクションの API は作らない。(a) と (b) の間でクラッシュしても、メモが重複するだけでデータは失われない。
- Undo は親の文章だけを戻し、子メモは残す。これは意図した動作である。

### 入口

- `;` のトリガー: 非空の選択範囲で `;` を打つと選択が置換されてしまう。そこで `EditorController` の変更判定で入力を握りつぶし、選択を保持したままパレットを開く。通常の `;` は変えない。⌘K も同じ `openQuickCommandPalette()` を通る。
- `QuickCommandAction.extractSelection` を追加し、既定のコマンドに登録する。選択が空のときは一覧から隠す。保存済みの JSON に既定が無い場合の補完は、`AppSettings` の既存の読み込みを確認して合わせる。
- macOS の右クリック: `NoteText` の `menu(for:)` で、選択が非空のときだけ「新規メモへ切り出す」を足す。iOS は初版ではパレットだけとする。

### 表示

- 子メモの編集画面の上部に「↩ 親: <タイトル>」のボタンを置く。押すと親を選択する。
- リンクのクリック: macOS は `NSTextViewDelegate.clickedOnLink`、iOS は `shouldInteractWith` で `nota://notes/` を捕まえ、該当のメモを開く。現状はハンドラが無い。
- 一覧: `NoteRow` で `parent_id` を持つ行に、小さな矢印のアイコンと「<親のタイトル>から」を表示する。解決できないときは「別のメモから」とする。

## 未確認事項

- 既存のタイトル導出が「先頭行」であるかは未確認である。20 文字への切り詰めは、導出した後に足す前提で書いている。
- 旧版が `parentID` を落とす問題の影響は、同期のコードを読んでいないので測っていない。

## 実装の分割

兄弟の sub-issue に分ける。

1. コア（モデルと保存）: `Body.extract`、`parent_id`、リンクの解決、`normalize` のテスト
2. 同期: CKRecord の `parentID`、衝突の複製での引き継ぎ
3. 書き出しと MCP: `edge`、`schema_version` `"4"`、`nota_list_backlinks`、front matter
4. アプリの UI: `EditorController`、パレット、右クリック、親へ戻るボタン、リンクのクリック、`NoteRow`
5. mac での動作確認
