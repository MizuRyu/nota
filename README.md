<p align="center">
  <img src="App/Assets.xcassets/AppIcon.appiconset/icon_256.png" width="96" alt="Nota">
</p>

# Nota

Apple 純正「メモ」は AI エージェントから扱いづらいため、同じ機能・使用感を踏襲して作った macOS / iOS 向けメモアプリです。

保存ごとの Markdown 書き出しと MCP サーバーを内蔵しており、普段どおりメモを取りながら AI エージェントから検索・参照・編集できます。

## 主な機能

- **Apple 純正「メモ」を踏襲**: フォルダ、ピン留め、日付グループ、iCloud 同期に対応。設定画面から純正「メモ」の取り込みも可能
- **AI エージェント連携**: Markdown 自動書き出し、メモ参照リンク（`nota://notes/<id>`）、MCP サーバー（`nota-mcp`）を内蔵
- **Markdown ライブプレビュー**: カーソル行のみ記法を表示。リスト、チェックボックス、引用、コードブロック、画像添付に対応
- **ショートカットと整理**: `;` クイックコマンド、`⌘K` パレット、キー割り当て編集、3 つの汎用ラベルに対応
- **ローカルファースト**: 端末内の SQLite に即時保存。署名付きビルドでは CloudKit で Mac・iPhone 間を同期

詳細は [docs/feature.md](docs/feature.md) を参照。

## 要件

- macOS 14.0+ / iOS 17.0+
- Xcode 16+ (Swift 6.0) / [XcodeGen](https://github.com/yonaskolb/XcodeGen)

## ビルド

### macOS アプリ（ローカル保存）

```sh
cd App
xcodegen generate
xcodebuild -project Nota.xcodeproj -scheme Nota-macOS -configuration Release -destination 'platform=macOS' -derivedDataPath build build CODE_SIGN_IDENTITY="-" CODE_SIGNING_ALLOWED=NO
open build/Build/Products/Release/Nota.app
```

iCloud 同期を有効にする場合は `App/Signing.xcconfig.example` を `App/Signing.xcconfig` にコピーして `DEVELOPMENT_TEAM` を設定し、`cd App && xcodegen generate` 後に Xcode から `Nota-macOS` / `Nota-iOS` をビルドします。

### MCP サーバー (`nota-mcp`)

```sh
cd NotaCore
swift build -c release --product nota-mcp
mkdir -p ~/.local/bin
cp .build/release/nota-mcp ~/.local/bin/nota-mcp
```

接続設定やプロンプトはアプリ設定の **MCP** タブからコピーできます（既定は読み取り専用、トグルで書き込み許可）。
Agent Skill は [.agents/skills/nota/SKILL.md](.agents/skills/nota/SKILL.md) に同梱しています。

## テスト

```sh
bun scripts/ui-lint.ts
(cd NotaCore && swift test)
(cd App && xcodegen generate && xcodebuild -project Nota.xcodeproj -scheme Nota-macOS -destination 'platform=macOS' -derivedDataPath build test CODE_SIGN_IDENTITY="-" CODE_SIGNING_ALLOWED=NO)
```

## ドキュメント

- [機能一覧](docs/feature.md)
- [アーキテクチャ](docs/architecture.md)
- [設計仕様](docs/design/core.md) / [MCP](docs/design/mcp.md) / [UI 自動検証](docs/design/ui-verification.md)

## ライセンス

[MIT](LICENSE)
