---
name: screenshot
description: Load when explaining something to a person as an image — a summary card, a comparison table, or a step list as PNG — or when any run must deliver a raster image. Renders self-contained HTML with playwright-core and a system Chrome, then publishes the PNG into the comment.
---

# HTML を指定サイズで PNG にする

画像として見せるもの(サマリーカード・比較表・手順)は、HTML を
テンプレートに書いて `scripts/shot.mjs` でレンダリングし、PNG にする。

## 手順

1. `templates/` からテンプレートを選び、中のサンプル文を置き換えて
   HTML を作る(テンプレートは自己完結:インライン CSS、外部依存なし)。
2. `scripts/shot.mjs` で PNG にする:

   ```
   bun "${ATOMATON_MACHINERY_ROOT:-.}/.github/atomaton/skills/design/screenshot/scripts/shot.mjs" card.html card.png --width 1200 --height 630
   ```

   スクリプトは run の作業ディレクトリには無いので、必ずこの形で呼ぶ。
   - `--full-page` でページ全体を撮る(指定サイズで切り取りたくないとき)
   - `--wait-ms N` でレンダリング後の待ち時間を足す
   - 日本語が豆腐(□)になっていれば終了コード 1 で止まる(次の節)
3. スクリプトは **playwright-core(npm)** と **システム Chrome** を使う
   (`channel: 'chrome'`, `args: ['--no-sandbox']`)。環境に playwright-core
   が無い場合、または Chrome が見つからない場合、スクリプトの doctor
   チェックが `bun add playwright-core` と Chrome のインストールを案内
   する。その案内に従って導入してから再実行する。

## 日本語が豆腐になるとき

画像の中の文字が □ になるのは、その環境のどのフォントにもその字が無い
ときである。フォントの無い環境では、英数字だけの画像は正しく出て、日本語
だけが空の箱になる。

`scripts/shot.mjs` はレンダリングのあとにページの日本語を 1 字ずつ描いて、
どのフォントにも無い字を検出する。見つけたら PNG を書いたうえで警告を出し、
終了コード 1 で止まる。目視確認の代わりではなく、画像を見られないときや
見落としたときに箱を納品しないための歯止めである。

直し方は 2 つ。

1. フォントを入れる(権限が要るので、環境の準備として行う)
   - Debian/Ubuntu: `sudo apt-get install -y fonts-noto-cjk`
   - macOS: `brew install --cask font-noto-sans-cjk`
2. HTML に `@font-face` で埋め込む(権限が無いとき)。`file://` の
   ページから `file://` のフォントは読めないので、フォントは `data:`
   URL にする。woff2 を base64 にして
   `src: url("data:font/woff2;base64,...") format("woff2")` と書く。

## テンプレートの選び方

| 見せたいもの | テンプレート |
| --- | --- |
| 1 つの要約を見出し + 本文 + 強調の 3 段で見せる(サマリー、結論、数値) | `summary-card.html` |
| 2 つ以上の選択肢を項目ごとに並べて比べる(ツール比較、before/after) | `comparison-table.html` |
| 順番に従う手順を見せる(セットアップ、ワークフロー) | `steps.html` |

## 規約

- **テンプレートから逸脱した HTML を自由に作ってよい。** テンプレートは
  出発点であり上限ではない。文字数が合わない、色を変えたい、段を増やしたい
  場合は HTML を直接編集してよい。ただし自己完結(インライン CSS のみ)と
  ライトテーマだけは保つ。
- **`vision` のある run は、生成後に必ず PNG を read ツールで目視確認
  してから出す。** 文字の折り返し・はみ出し、余白の崩れは HTML を見ても
  わからない。確認は 1 回の変更ごとに挟む。`vision` の無い run は見られ
  ないので、`shot.mjs` の豆腐検出を通し、コメントに「画像は目視して
  いない」と一行書く。

## コメントに出す

1. PNG を `publish_draft` で公開する(`target` は `images/<issue>/<名前>.png`
   のように issue ごとに分ける)。
2. 返ってきた `markdown`(`![alt](raw_url)`)を、その画像が説明する箇所の
   コメント本文に貼る。alt は次の指針に従う。
3. `publish_draft` を持たないエージェントは、画像を出さず文で説明する。

## alt テキスト指針

PNG を文字で囲んで出すとき、画像の内容をスレッドの言語(日本語)で
具体的に書く。「グラフ」「比較表」では alt として機能しない。画像から
**何が読めるか** を書く。

- 悪い例: `グラフ` / `比較表` / `図`
- 良い例: `Bun 移行前後のビルド時間比較。平均 12.4 秒から 3.1 秒に短縮`

読み手が画像を見えない場合に、同じ情報が alt だけで伝わる長さを目指す。
数値・件名・結論は alt に入れる。
