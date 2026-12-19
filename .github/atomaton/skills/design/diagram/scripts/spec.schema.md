# diagram spec の書き方

`scripts/render.mjs` は JSON spec を 1 つ読み、SVG ファイルを 1 つ書き出す。

```
bun "${ATOMATON_MACHINERY_ROOT:-.}/.github/atomaton/skills/design/diagram/scripts/render.mjs" spec.json -o out.svg   # ファイルに書き出す
bun "${ATOMATON_MACHINERY_ROOT:-.}/.github/atomaton/skills/design/diagram/scripts/render.mjs" spec.json              # stdout に出す
```

共通フィールド:

| フィールド | 型 | 必須 | 説明 |
| --- | --- | --- | --- |
| `kind` | string | ○ | `cycle` / `before_after` / `swimlane` / `decision` / `sequence` / `tree` / `metrics` |
| `title` | string | | 上部に描かれる見出し |

キャンバスの大きさは種類ごとに固定で、spec からは変えられない。入りきらない
ときは文言を短くするか、要素を減らす。

`labels`・`nodes` 等の配列が空のときは「〜 needs at least one …」というエラー
が出る。エラー文言が spec の該当フィールドを指すので、その通りに直すこと。

## cycle — 最後のステップが最初に戻る

循環する手順・状態。`steps` は 2〜10 個。円環上に配置し、最後から最初へ
戻る矢印を描く。

```json
{ "kind": "cycle", "title": "デプロイの循環",
  "steps": ["計画", "実装", "テスト", "リリース"] }
```

## before_after — 変化の前後

左に「前」、右に「後」。`before` / `after` はそれぞれ項目配列。

```json
{ "kind": "before_after", "title": "リファクタ後の効果",
  "before": ["1ファイル 2000行", "テストなし"],
  "after": ["モジュール分割", "カバレッジ 90%"] }
```

## swimlane — 登場人物間の受け渡し

`lanes`(登場人物)× `steps`(`{ lane, text }`)。`steps` の並びが時系列で、
連続する 2 つの step の間を矢印がつなぐ。レーンが変わると矢印も斜めに渡る。

```json
{ "kind": "swimlane", "title": "申請フロー",
  "lanes": ["ユーザー", "管理者"],
  "steps": [
    { "lane": "ユーザー", "text": "申請を送る" },
    { "lane": "管理者", "text": "承認する" }
  ] }
```

## decision — 条件分岐

`nodes`(`{ id, text, shape }`,`shape` は `box` / `diamond`)と
`edges`(`{ from, to, label? }`)。自由なフローチャート。

配置は edges から決まる。入ってくる辺を持たないノードが 1 段目、そこから
n 本たどった先が n+1 段目で、1 段が 1 行。nodes の並び順は同じ段の中の
左右の順にだけ効く。辺はノードの輪郭から出て輪郭で終わる。段をまたぐ辺
(2 段下へ直接つなぐ辺)は、間のノードを貫くので spec エラーになる。
間のノードを経由する辺に分割すること。手順の途中で前に戻る辺(失敗したら
最初に戻る、など)もエラーになる。循環する手順は `cycle` の方で描く。

```json
{ "kind": "decision", "title": "ビルド判定",
  "nodes": [
    { "id": "a", "text": "テスト通過?", "shape": "diamond" },
    { "id": "yes", "text": "デプロイ", "shape": "box" },
    { "id": "no", "text": "修正する", "shape": "box" }
  ],
  "edges": [
    { "from": "a", "to": "yes", "label": "はい" },
    { "from": "a", "to": "no", "label": "いいえ" }
  ] }
```

## sequence — 時間軸のメッセージ交換

`actors`(参加者)と `messages`(`{ from, to, text }`)。矢印が上から下へ
時系列で並ぶ。

```json
{ "kind": "sequence", "title": "API 呼び出し",
  "actors": ["クライアント", "サーバー"],
  "messages": [
    { "from": "クライアント", "to": "サーバー", "text": "GET /api/items" },
    { "from": "サーバー", "to": "クライアント", "text": "200 OK" }
  ] }
```

## tree — 分解

`root`(文字列)と直下の `children`。`children` の各要素は
`{ "text", "children"? }` で、任意の深さまでネストできる。階層図。

```json
{ "kind": "tree", "title": "責務の分解",
  "root": "フロントエンド",
  "children": [
    { "text": "UI" },
    { "text": "状態管理",
      "children": [ { "text": "store" }, { "text": "actions" } ] }
  ] }
```

## metrics — 数値が主役

`items`(`{ value, label }`)を大きな数字のカードとして並べる。

```json
{ "kind": "metrics", "title": "改善結果",
  "items": [
    { "value": "1.8x", "label": "ビルド速度" },
    { "value": "42%", "label": "バグ削減" }
  ] }
```
