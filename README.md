<p align="center">
  <img src="App/Assets.xcassets/AppIcon.appiconset/icon_256.png" width="128" alt="Nota のアイコン">
</p>

# Nota

[![release](https://img.shields.io/github/v/release/MizuRyu/nota)](https://github.com/MizuRyu/nota/releases)
[![license](https://img.shields.io/github/license/MizuRyu/nota)](LICENSE)

Nota は、Apple 純正「メモ」の操作感を踏襲した、AI エージェント連携向けの macOS / iOS ネイティブメモアプリです。

Markdown のライブプレビューと素早いキーボード操作を保ったまま、自動書き出し（Markdown + SQLite FTS5）・秘密情報の自動伏せ字・内蔵 stdio MCP サーバー（`nota-mcp`）を備えます。

[![純正メモの書き心地でメモを整え、秘密を伏せて AI エージェントと連携する紹介動画](images/nota-demo-ja.gif)](images/nota-demo-ja.mp4)

*機能を紹介する 26 秒の動画です。クリックすると音楽付きで再生します。画面は架空のデータによるイメージで、実機の録画ではありません。*

## 特徴

- **Apple 純正「メモ」の軽快さで書く。** フォルダ、ピン留め、日付グループ、iCloud 同期に対応し、設定画面から純正「メモ」の本文と添付画像を一括取り込みできます（元データは無変更）。
- **カーソル行だけ生記法を見せるライブ Markdown。** 見出し、箇条書き、チェックリスト、引用、コードブロック、太字・取り消し線、画像添付を自然な見た目で編集できます。
- **キーボード中心の整理と切り出し。** `;` クイックコマンド、`⌘K` パレット、選択時の書式ツールバー、Raycast 風ショートカット設定を備え、選択範囲を新規メモへ切り出して参照リンクを残せます。
- **秘密を守って AI エージェントへ渡す。** 保存から 2 秒後に Markdown と SQLite FTS5 索引を自動書き出しし、内蔵の `nota-mcp` から検索・参照・追記できます。API キーやパスワードらしい文字列は書き出しと MCP 応答でだけ自動で `⟦secret:N⟧` に伏せ、画面は平文のまま保ちます。
- **対応状況と作業ログをメモの手元に同期する。** エージェントが `nota_set_status`／`nota-mcp set-status` で進捗を更新すると、メモのステータスバッジと開閉式作業ログに反映され、`nota://notes/<uuid>` と外部セッションを相互に開けます。
- **ローカルファーストで Mac と iPhone を同期する。** 端末内の SQLite に即時保存し、署名付きビルドでは CloudKit（`CKSyncEngine`）で双方向同期します。版不一致時は複製で衝突保護します。

全機能の一覧は [docs/feature.md](docs/feature.md) を参照してください。

## 書き出しの例

保存の 2 秒後に `~/.local/share/nota/export/notes/<NoteID>.md` へ自動書き出しされます。本文の秘密らしい文字列は `⟦secret:N⟧` に自動で置換され、MCP からの書き戻し時に元の値へ復元されます。

```markdown
---
id: 8f3a2c10-0000-4000-8000-000000000001
created: 2026-12-26T09:00:00.000Z
modified: 2026-12-26T09:18:00.000Z
---
ACME API v2 移行メモ

エンドポイント: https://staging.api.acme.example/v2
API_KEY = ⟦secret:1⟧

- [x] OpenAPI 差分を確認
- [ ] Webhook 再送方針を切り出す
```

*架空のデータによる書き出し例です。*

## 背景

普段使いの Apple 純正「メモ」は軽快な一方、AI エージェントから扱う上で以下の制約がありました。

- **CLI / MCP の不在**: エージェントから直接検索・参照・編集できる公式インターフェースがない
- **AppleScript 経由の煩雑さ**: 外部操作は AppleScript / JXA での HTML 編集になり、書式の維持や自動化が扱いづらい
- **Markdown 非対応**: Markdown 記法での編集や、ローカルへの自動 Markdown 書き出しに対応していない

純正「メモ」の操作感をそのまま踏襲しつつ、Markdown 編集・自動エクスポート・秘密の自動伏せ字・stdio MCP サーバーを内蔵する形で作り直しました。

## 動作環境

| 必要なもの | 用途 |
|---|---|
| macOS 14.0+ / iOS 17.0+ | アプリ本体の実行 |
| Xcode 16+ (Swift 6.0) / [XcodeGen](https://github.com/yonaskolb/XcodeGen) | ソースからのビルド（Nix を使う場合は `nix develop` で XcodeGen と Bun が入ります） |
| Apple Developer Program（任意） | Mac と iPhone 間で iCloud（CloudKit）同期を使う場合の署名 |

## ビルドと導入

### macOS App

```sh
cd App
xcodegen generate
xcodebuild -project Nota.xcodeproj -scheme Nota-macOS -configuration Release -destination 'platform=macOS' -derivedDataPath build build CODE_SIGN_IDENTITY="-" CODE_SIGNING_ALLOWED=NO
open build/Build/Products/Release/Nota.app
```

Mac と iPhone 間で iCloud 同期を使う場合は、有料の Apple Developer Program への加入が必要です（無料アカウントでは CloudKit 同期の署名を行えません）。`App/Signing.xcconfig.example` を `App/Signing.xcconfig` にコピーして `DEVELOPMENT_TEAM` を設定し、`cd App && xcodegen generate` 後に Xcode から `Nota-macOS` / `Nota-iOS` をビルドします。

### MCP サーバー (`nota-mcp`)

```sh
scripts/install-nota-mcp.sh --check   # ビルドし、新しい nota-mcp が書き出し済みの索引を読めるかだけ確かめる
scripts/install-nota-mcp.sh           # 確かめた後、既存を退避して ~/.local/bin/nota-mcp を置き換える
```

スクリプトは `NotaCore` の `swift build -c release --product nota-mcp` を毎回一時ディレクトリへ出力し（`NotaCore/.build` は使わない）、新旧の版と、書き出し済みの索引（`~/.local/share/nota/export/index.sqlite`）の `schema_version` を表示します。置き換える直前に、新しい `nota-mcp` 自身を起動して索引を読ませます。起動できないとき、または索引が無い・目印や必須の列が欠けている・形式が異なるときは置き換えずに止まります。索引の問題なら、先に Nota アプリを同じ版に更新して書き出し直してください。

`--force` は索引の確認に通らなくても置き換えます。置き換えた `nota-mcp` の読み取りは `EXPORT_UNAVAILABLE` か `UNSUPPORTED_EXPORT` で失敗し得るため、まだ書き出していない初回の配置などに限って使います。起動できない版や、確認自体が成り立たないとき（`uuidgen` の失敗、応答を解析できない）は `--force` でも置き換えません。

既存の実行ファイルは `nota-mcp.bak-<日時>-<識別子>` として残り、表示される `mv -f` のコマンドで戻せます。古い退避は自動で消しません。

配置後は、Nota の設定画面「MCP」タブから「MCP 書き込みを許可」の切替や、Claude Code・Codex・Gemini CLI・OpenCode 向けの接続スニペット／接続プロンプトをコピーできます。

## 使い方

| キー・操作 | 内容 |
|---|---|
| `;`（行頭または空白の後） / `⌘K` | クイックコマンドパレットを開く（`h1`・`todo`・`code`・`pin`・`label1` 等） |
| 本文を選択（macOS） | 選択時の書式ツールバーを表示（書式切替・新規メモへ切り出し） |
| `⌘F` | 全文検索へフォーカス |
| 編集画面右上の旗メニュー | 対応状況（調査中・対応中・要回答・完了）の切替 |

| こんなとき | こうする |
|---|---|
| 長いメモの一部を別メモへ分けたい | 範囲を選択してツールバーまたは `;` / `⌘K` / 右クリックから「新規メモへ切り出す」を実行 |
| AI エージェントにメモを参照させたい | 一覧の「メモの参照をコピー」またはドラッグで `nota://notes/<uuid>` を渡す |
| AI エージェントに秘密値を見せたくない | 設定不要で常に有効。書き出しと MCP 応答で自動伏せ字化され、画面は平文のまま残る |
| Apple 純正「メモ」から移行したい | macOS 版の設定画面から純正「メモ」を一括取り込み（ロック済みメモは対象外） |

## ドキュメント

- [機能一覧](docs/feature.md)
- [アーキテクチャ](docs/architecture.md)
- [設計仕様](docs/design/core.md) / [エクスポート](docs/design/export.md) / [MCP](docs/design/mcp.md) / [同期](docs/design/sync.md) / [UI 自動検証](docs/design/ui-verification.md)

## ライセンス

[MIT](LICENSE)
