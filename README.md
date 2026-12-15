<p align="center">
  <img src="App/Assets.xcassets/AppIcon.appiconset/icon_256.png" width="112" alt="Nota のアイコン">
</p>

# Nota

**エージェントライクな Apple の純正メモ風アプリ**

Nota は、Apple 純正「メモ」の軽快さと視覚的なシンプルさを保ちながら、Markdown ライブプレビュー、Notion 風の `;` クイックコマンド、Raycast 風のショートカットカスタマイズ、Actions Ring 風のラジアルラベル操作、AI エージェント連携向けの MCP サーバーと自動エクスポートを備えた macOS・iOS ネイティブメモアプリです。

## 特徴

- **Apple 純正メモ風のミニマルな体験**: タイムスタンプ一体型キャンバス・日付グループ分け・ピン留め・フォルダ分類・ドラッグで幅を調整できるサイドバー・空メモの自動破棄を備えます。
- **Obsidian・Notion 風 Markdown ライブプレビュー**: カーソルがある行だけ生の Markdown 記号を表示し、それ以外の行は見出し・黒丸リスト・チェックボックス・左バー付き引用・コードブロックとして描画します。行間・文字間隔も設定から調整できます。
- **快適なリスト・画像編集 UX**: Enter による箇条書き・チェックリスト・番号付きリスト・引用の自動継続と空行解除、Tab / Shift+Tab によるインデント増減（2 / 4 スペース切替）、チェックボックスのクリック・タップ切替、複数画像の一括添付に対応します。
- **`;` クイックコマンドと Actions Ring 風ラジアル操作**: 行頭や空白のあとで `;` を打つ、または `⌘K` でコマンドパレットを開き、見出し・完了タスク・コードブロック・ラベル切替を即座に実行できます。右下のフローティングリングからワンタップ・ドラッグでラベルやピン留めを切り替えられ、感度設定は iCloud で同期します。
- **選択範囲の切り出し**: 選択した文章（画像を含む）を新規メモへ移し、元の場所にそのメモへのリンクを残します。文章を選んで `;` を打つか `⌘K` のパレットから実行でき、macOS では右クリックの「新規メモへ切り出す」からも実行できます（iOS はパレットのみ）。切り出したメモは親メモを保持します。
- **AI エージェント連携を前提とした設計**: 3 スロットの汎用オートメーションラベル（`label1` / `label2` / `label3`、名前・識別子・アイコン・色を編集可能）、メモ参照コピー（`nota://notes/<id>`）、保存ごとの自動 Markdown＋SQLite FTS5 エクスポート（`~/.local/share/nota/export`）、および stdio MCP サーバー `nota-mcp`（被リンク・切り出し元の取得 `nota_list_backlinks` を含む。既定は読み取り専用、`--allow-write` とアプリ設定で書き込み対応）を備えます。
- **端末内ファースト＋iCloud 同期**: 本文・添付・メタデータは端末内の SQLite（WAL）へ即時保存し、署名付きビルドでは `CKSyncEngine` と `NSUbiquitousKeyValueStore` で Mac と iPhone 間を同期します。衝突時は上書きせず複製を残します。
- **Apple メモからの移行**: macOS の設定画面から、純正「メモ」アプリのロックされていないメモと添付画像を複製して取り込めます。

## 動作環境

- macOS 14.0 以降（Apple Silicon / Intel）
- iOS 17.0 以降（iPhone）
- Xcode 16 以降 / Swift 6.0
- [XcodeGen](https://github.com/yonaskolb/XcodeGen)（`App/Nota.xcodeproj` 生成用）

## ビルドと実行

### 1. Xcode プロジェクトの生成と macOS アプリのビルド（ローカル保存のみ）

```sh
cd App
xcodegen generate
xcodebuild -project Nota.xcodeproj -scheme Nota-macOS -configuration Release -destination 'platform=macOS' -derivedDataPath build build CODE_SIGN_IDENTITY="-" CODE_SIGNING_ALLOWED=NO
open build/Build/Products/Release/Nota.app
```

### 2. iPhone 実機・Mac 間の iCloud 同期を有効にする

1. `App/Signing.xcconfig.example` を `App/Signing.xcconfig` へコピーします。
2. `DEVELOPMENT_TEAM` をご自身の Apple Developer Team ID に書き換えます。
3. `cd App && xcodegen generate` を実行し、Xcode で `App/Nota.xcodeproj` を開いて `Nota-macOS` と `Nota-iOS`（接続した iPhone 実機）をそれぞれビルド・実行します。

`App/Signing.xcconfig` があるビルドでは `NOTA_CLOUDKIT` と `Nota.entitlements` が有効になり、iCloud Private Database を介した双方向同期が開始されます。

### 3. MCP サーバー `nota-mcp` のビルドと配置

```sh
cd NotaCore
swift build -c release --product nota-mcp
mkdir -p ~/.local/bin
cp .build/release/nota-mcp ~/.local/bin/nota-mcp
```

### 4. テストの実行

```sh
# UI の静的 Lint（リポジトリのルートで実行）
bun scripts/ui-lint.ts

# コアライブラリ（NotaCore）の単体テスト
cd NotaCore && swift test

# macOS アプリ層の単体テスト
cd ../App && xcodegen generate && xcodebuild -project Nota.xcodeproj -scheme Nota-macOS -destination 'platform=macOS' -derivedDataPath build test CODE_SIGN_IDENTITY="-" CODE_SIGNING_ALLOWED=NO
```

幾何・ヒットテストの検査項目、スナップショットの比較条件、Lint の規則は [SwiftUI の UI 自動検証](docs/design/ui-verification.md) に記載しています。

## MCP 連携

設定画面の **MCP** タブから、以下を一元管理できます。

- **MCP 書き込みを許可** トグル（既定は読み取り専用）
- `nota-mcp` 実行ファイルパスとエクスポート先（`~/.local/share/nota/export`）の確認・手動書き出し
- Claude Code・Codex・Gemini CLI・OpenCode 向けの接続設定スニペットのワンクリックコピー
- AI エージェントへそのまま貼り付けられる接続プロンプトのコピー

MCP サーバーの仕様詳細は [docs/design/mcp.md](docs/design/mcp.md) を参照してください。

### Agent Skill

AI エージェントから `nota-mcp` を適切に使い分けるための Agent Skill を [.agents/skills/nota/SKILL.md](.agents/skills/nota/SKILL.md) に同梱しています。お使いのエージェントの skills ディレクトリ（例: `~/.claude/skills/nota`）へ配置またはシンボリックリンクして利用できます。

## ドキュメント

- [機能一覧](docs/feature.md)
- [アーキテクチャガイド](docs/architecture.md)
- [設計仕様（コア・アプリ・同期・エクスポート・MCP）](docs/design/core.md)

## ライセンス

[MIT License](LICENSE)
