---
name: diagram
description: Load when explaining a shape to a person — a loop, a before/after, a flow with branches, who hands what to whom, a breakdown, or numbers as the headline — in a comment or report. Chooses the diagram kind from the relationship being shown, renders it from a JSON spec to SVG, then to a PNG published into the comment.
---

# 図を JSON spec から描く

図は「見た目」からではなく「関係性」から選ぶ。描きたいものが 2 つ以上の
要素の **関係** であるなら、その関係の型が図の種類を決める。以下の手順に
従って spec を書き、`scripts/render.mjs` で SVG を生成してから出す。

## 図の種類を「関係性」で選ぶ

説明しようとしている関係がどの型かを先に特定する。

| 説明したい関係 | 種類 (`kind`) |
| --- | --- |
| 最後のステップが最初に戻る(循環する手順・状態) | `cycle` |
| 変化の前後(改善・リファクタ・移行の効果) | `before_after` |
| 登場人物間の受け渡し(誰が誰に何を渡すか) | `swimlane` |
| 条件分岐(はい/いいえで先が変わる) | `decision` |
| 時間軸に沿ったメッセージ交換(上から下へ時系列) | `sequence` |
| 分解(全体を部分へ割っていく) | `tree` |
| 数値が主役(率・倍率・件数を見せる) | `metrics` |

迷ったら 1 文で説明を書いてみる。その 1 文が上の表のどの行に載るかで
決まる。「手順を説明したい」では不十分 — 手順が **戻ってくる** なら
`cycle`、分岐するなら `decision`、時間軸で参加者が並ぶなら `sequence`。

## 使い方

1. spec(JSON)を書く。書き方と種類ごとの例は
   `scripts/spec.schema.md` にある。まずそちらを読む。
2. render スクリプトに spec を渡して SVG を生成する:

   ```
   bun "${ATOMATON_MACHINERY_ROOT:-.}/.github/atomaton/skills/design/diagram/scripts/render.mjs" spec.json -o out.svg
   ```

   スクリプトは run の作業ディレクトリには無いので、必ずこの形で
   呼ぶ。spec が壊れている場合は、スクリプトが spec のどのフィールドが
   問題かを指摘するので、その通りに直して再実行する。
3. コメントに出すときは PNG が必須(SVG はコメントで絵として表示される
   と確かめていない)。SVG を screenshot スキルの `shot.mjs` に渡して
   ラスタライズする。日本語が豆腐(□)になっていないかは、そのスクリプト
   が検出して止まる。OGP・カードなども同様。

図の内容は spec だけで決まる。レイアウトは固定ジオメトリなので、
座標をいじるより spec の文言・粒度を整えるほうが常に効く。

## 規約

- **`vision` のある run は、生成後に SVG/PNG を read ツールで実際に目視
  確認してから出す。** ラベルの折り返し、矢印の向き、文字のはみ出しは
  spec を見ても わからない。目視確認を 1 回の変更ごとに挟む。`vision` の
  無い run は見られないので、`render.mjs` の spec 検証と `shot.mjs` の
  豆腐検出を通し、コメントに「画像は目視していない」と一行書く。
- **1 図 1 spec。** spec ファイルは図の内容の記録でもあるので、
  図ごとに分けて保存する。

## コメントに出す

1. PNG を `publish_draft` で公開する(`target` は `diagrams/<issue>/<名前>.png`
   のように issue ごとに分ける)。
2. 返ってきた `markdown`(`![alt](raw_url)`)を、その図が説明する箇所の
   コメント本文に貼る。alt は画像から何が読めるかを書く(指針は
   screenshot スキルの「alt テキスト指針」)。
3. `publish_draft` を持たないエージェントは、図を出さず文で説明する。

## ライセンス

このスキルの図の考え方とレンダリングの設計は
**Paldom/diagram-skills (MIT, Copyright (c) 2026 Paldom)** をベースに、
atomaton 向けに簡略化・変更したものである。元の MIT ライセンスの全文は
同ディレクトリの `LICENSE.txt` に記載する。
