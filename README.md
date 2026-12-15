<p align="center">
  <img src="App/Assets.xcassets/AppIcon.appiconset/icon_256.png" width="96" alt="Nota">
</p>

# Nota

Apple 純正「メモ」の操作感を踏襲した、AI エージェント連携向けの macOS / iOS ネイティブメモアプリです。

## Motivation

普段使いの Apple 純正「メモ」は軽快な一方、AI エージェントから扱う上で以下の制約がありました。

- **CLI / MCP の不在**: エージェントから直接検索・参照・編集できる公式インターフェースがない
- **AppleScript 経由の煩雑さ**: 外部操作は AppleScript / JXA での HTML 編集になり、書式の維持や自動化が扱いづらい
- **Markdown 非対応**: Markdown 記法での編集や、ローカルへの自動 Markdown 書き出しに対応していない

純正「メモ」の機能と操作感をそのまま踏襲しつつ、Markdown 編集・自動エクスポート（Markdown + SQLite FTS5）・stdio MCP サーバーを内蔵する形で作り直しました。

## Features

- **Apple 純正「メモ」を踏襲**: フォルダ、ピン留め、日付グループ、iCloud 同期に対応。設定画面から純正「メモ」の取り込みも可能
- **AI エージェント連携**: 保存ごとの Markdown + SQLite FTS5 自動書き出し、URL スキーム参照（`nota://notes/<id>`）、stdio MCP サーバー（`nota-mcp`）を内蔵
- **Markdown ライブプレビュー**: カーソル行のみ生記法を表示。リスト、チェックボックス、引用、コードブロック、画像添付に対応
- **キーボード操作と整理**: `;` クイックコマンド、`⌘K` パレット、ショートカット編集、3 つの汎用ラベルに対応
- **選択範囲の切り出し**: 選択した文章と画像を新規メモへ移し、元の場所にリンクを残す。`;`・`⌘K`・右クリック（macOS）から実行
- **ローカルファースト**: 端末内の SQLite に即時保存。署名付きビルドでは CloudKit で Mac・iPhone 間を同期

詳細は [docs/feature.md](docs/feature.md) を参照。

## Requirements

- macOS 14.0+ / iOS 17.0+
- Xcode 16+ (Swift 6.0) / [XcodeGen](https://github.com/yonaskolb/XcodeGen)
- Apple Developer Program（Mac と iPhone 間の iCloud 同期を使う場合のみ必要）

Nix を使う場合は `nix develop` で XcodeGen と Bun が入ります。Xcode と Swift はシステムの Xcode を使います。

## Build

### macOS App

```sh
cd App
xcodegen generate
xcodebuild -project Nota.xcodeproj -scheme Nota-macOS -configuration Release -destination 'platform=macOS' -derivedDataPath build build CODE_SIGN_IDENTITY="-" CODE_SIGNING_ALLOWED=NO
open build/Build/Products/Release/Nota.app
```

Mac と iPhone 間で iCloud 同期を使う場合は、有料の Apple Developer Program への加入が必要です（無料アカウントでは CloudKit 同期の署名を行えません）。`App/Signing.xcconfig.example` を `App/Signing.xcconfig` にコピーして `DEVELOPMENT_TEAM` を設定し、`cd App && xcodegen generate` 後に Xcode から `Nota-macOS` / `Nota-iOS` をビルドします。

### MCP Server (`nota-mcp`)

```sh
cd NotaCore
swift build -c release --product nota-mcp
mkdir -p ~/.local/bin
cp .build/release/nota-mcp ~/.local/bin/nota-mcp
```

接続設定やプロンプトはアプリ設定の **MCP** タブからコピーできます（既定は読み取り専用、トグルで書き込み許可）。
Agent Skill は [.agents/skills/nota/SKILL.md](.agents/skills/nota/SKILL.md) に同梱しています。

## Tests

```sh
bun scripts/ui-lint.ts
(cd NotaCore && swift test)
(cd App && xcodegen generate && xcodebuild -project Nota.xcodeproj -scheme Nota-macOS -destination 'platform=macOS' -derivedDataPath build test CODE_SIGN_IDENTITY="-" CODE_SIGNING_ALLOWED=NO)
```

## Docs

- [機能一覧](docs/feature.md)
- [アーキテクチャ](docs/architecture.md)
- [設計仕様](docs/design/core.md) / [MCP](docs/design/mcp.md) / [UI 自動検証](docs/design/ui-verification.md)

## License

[MIT](LICENSE)
