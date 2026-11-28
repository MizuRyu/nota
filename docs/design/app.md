# アプリの設計

対象は [plan.md](../plan.md) の段階 P2、P3、P4 である。核の型と保存の層は [core.md](core.md)、書き出しは [export.md](export.md) が正である。

## 構成

```
App/
  project.yml             XcodeGen の定義。Xcode のプロジェクトはここから生成し、リポジトリに含めない
  Shared/                 Mac と iPhone で共有する SwiftUI の画面と状態
  macOS/                  Mac だけのコード。書き出しの呼び出し、メニュー
  iOS/                    iPhone だけのコード
```

- ターゲットは `Scheda-macOS` と `Scheda-iOS` の 2 つ。どちらも `SchedaCore` のパッケージをローカルの依存として使用する。
- 対応する最小の OS は iOS 17 と macOS 14 で、`SchedaCore` と同じである。
- bundle ID は `project.yml` の 1 か所の変数で定義する。値は仮の `dev.local.scheda` で、本人の承認の後に確定する。
- 署名は、Mac は「Sign to Run Locally」、iPhone のシミュレーターは署名無しでビルドする。iCloud の entitlement は P5 で、本人のチームが決まった後に追加する。
- Mac は App Sandbox を使用しない。配布しない本人専用のアプリで、書き出し先を本人が読める固定の場所に置くためである。

## 状態

画面の状態は `@MainActor` の `@Observable` の型 `Library` 1 つが所有する。

| 状態 | 内容 |
|---|---|
| `notes` | 一覧に表示する削除済みでないメモ。`NoteStore.notes(matching:)` の結果 |
| `query` | 検索語。変更のたびに `notes` を再取得する |
| `selection` | 選択中のメモの ID |
| 編集のセッション | 編集画面 1 つにつき 1 つ作る参照型 `EditSession`。保存先のメモの ID、読み込んだ版、未保存の下書き、入力の世代、有効かどうかを所有する。アプリ全体で共有する下書きと版は持たない |

編集のセッションの規則は次のとおりである。

- ロードの結果は、要求したセッションにだけ適用する。閉じたセッションには適用しない。
- 読み込んだ版を `save` に渡し、`saved` と `unchanged` の戻り値で更新する。`forked` の場合は、保存先と選択を複製に変更する。
- 下書きは保存のコミットの成功まで保持する。保存できない場合は、編集画面の上部に理由を表示する。閉じた画面の下書きはメモリの上で保持し、同じメモの次の編集画面が引き継ぐ。アプリを終了すると失われる。
- 同期の `applyServer` が `keptBoth` を返した場合、元のメモを編集中のセッションの保存先と読み込んだ版を複製に移し、選択も複製に移す。

`Library` は `NoteStore` を 1 つ所有し、保存、削除、画像の取り込みを `NoteStore` に委ねる。画面は `NoteStore` を直接呼ばない。

保存の層の置き場は、Application Support の下の `Scheda/store` である。

## 編集画面

本文の編集は、Mac は `NSTextView`、iPhone は `UITextView` を SwiftUI に埋め込んで実装する。SwiftUI の `TextEditor` は、iOS 17 と macOS 14 で本文の中に画像を置けないためである。

`Body` と属性付き文字列の変換は、`Shared/` の 1 つのファイルが所有する。

| `Run` | 属性付き文字列 |
|---|---|
| `.text` | 属性の無い文字列 |
| `.link(text:url:)` | `.link` 属性を持つ範囲 |
| `.image(id)` | 添付の ID を保持する `NSTextAttachment` の部分型の 1 文字 |

- 同期が開いているメモに別の版を適用した場合、編集画面は本文を読み直す。読み直しは、予約した時点の入力の世代を記録し、表示を置換する直前に世代が変わっていない場合だけ適用する。未保存の入力があれば読み直さず、次の保存が衝突の複製を作る。
- 編集の 1 秒後に保存する。画面を離れるときとアプリが背面に移るときは即時に保存する。
- 画像は、貼り付けとドラッグで追加する。`NoteStore.importAttachment` で取り込んでから、本文に添付を挿入する。
- 本文に URL を入力すると、リンクとして保存する。
- 一覧の題名は `Body.title`、副題は更新の日付と本文の 2 行目である。
- 衝突の複製は、一覧で題名の前に「衝突の複製」を表示する。

## 画面

| 画面 | Mac | iPhone |
|---|---|---|
| 一覧 | `NavigationSplitView` の左の列。上に検索欄 | `NavigationStack` の最初の画面。上に検索欄、右下に新規メモのボタン |
| 編集 | 右の列 | 一覧から遷移する画面 |
| 新規メモ | メニューの「新規メモ」と ⌘N | 右下のボタン |
| 削除 | 一覧の項目の右クリックと ⌫ | 一覧の項目の左へのスワイプ |

## 書き出し

Mac だけが書き出す。書き出し先は `~/.local/share/scheda/export` で、保存の 2 秒後と、メニューの「書き出し」で実行する。書き出しの失敗はアプリを止めず、メニューの下に最後の結果を表示する。

## 検証

- 起動の引数 `-SchedaDemo` を指定すると、保存の層を一時のディレクトリに作成し、見本のメモ 3 件を入れて起動する。DEBUG のビルドだけで有効にする。画面の画像の取得と、操作の確認に使用する。
- Mac の画面の画像は `screencapture -l <ウィンドウの ID>`、iPhone の画面の画像は `xcrun simctl io booted screenshot` で取得する。

## P2 の比較を省略した理由

計画の P2 は、本文に画像とリンクを置く方式を 2 案で比較する段階だった。候補は TextKit の `NSTextView` と `UITextView`、および SwiftUI の `TextEditor` である。`TextEditor` は iOS 17 と macOS 14 で属性付き文字列と画像を扱えないので、比較を実施せずに TextKit を採用した。

未確認: 本人の iPhone の OS が 26 以上の場合、`TextEditor` の属性付き文字列への対応で比較の結論が変わるか。確認方法は、本人の iPhone の OS の版の確認と Apple の公式ドキュメントの参照。
