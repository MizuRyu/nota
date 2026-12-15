# Nota アーキテクチャガイド

Nota のパッケージ構成、データフロー、保存・同期・エクスポート・MCP の責任境界を説明します。

## 全体構成

Nota は Swift Package のコア層（`NotaCore`）と、macOS / iOS 向けのネイティブアプリ層（`App`）に分離されています。

```mermaid
flowchart TB
    subgraph App["App（SwiftUI + AppKit / UIKit）"]
        UI["NotaApp / NoteList / NoteEditor / SettingsView"]
        Ctrl["EditorController + BodyText"]
        Lib["Library（@MainActor @Observable）"]
        Sync["Sync（CKSyncEngine 橋渡し）"]
        Exp["Exporter（macOS 自動書き出し）"]
        Imp["AppleNotesImporter（macOS 移行）"]
    end

    subgraph Core["NotaCore（Swift Package）"]
        Model["NotaModel（Body / Run / Note / Resolve）"]
        Store["NotaStore（SQLite WAL actor）"]
        Cloud["NotaCloud（CKRecord 変換）"]
        Export["NotaExport（Markdown + FTS5 索引）"]
    end

    subgraph External["外部・永続層"]
        DB[("nota.sqlite + blobs/")]
        iCloud[("iCloud Private DB + KVS")]
        OutDir[("~/.local/share/nota/export/")]
        MCP["AI エージェント / nota-mcp"]
    end

    UI --> Lib
    UI --> Ctrl
    Ctrl --> Lib
    Lib --> Store
    Lib --> Sync
    Lib --> Exp
    Imp --> Lib
    Sync --> Cloud
    Exp --> Export
    Store --> Model
    Cloud --> Model
    Export --> Store
    Store --> DB
    Sync --> iCloud
    Export --> OutDir
    MCP --> OutDir
```

## レイヤーと責任境界

### `NotaCore`（UI 非依存のコア層）

- **`NotaModel`** (`NotaCore/Sources/NotaModel/`):
  - `Note`・`Body`・`Run`（`.text` / `.link` / `.image`）・`NoteID`・`RevisionID`・`AttachmentID` を定義します。
  - 本文は装飾属性を保存せず、プレーンな run 列と添付参照のみを正本とします。
  - `Resolve.swift` は同期時の版比較と衝突複製ルールを純粋関数として持ちます。
- **`NotaStore`** (`NotaCore/Sources/NotaStore/`):
  - 単一 `actor`（`NoteStore`）が SQLite（WAL モード）と内容ハッシュベースの添付 blob ファイルを管理します。
  - すべての保存は `base_revision` を検証し、版が食い違う場合は原本を上書きせず衝突複製を作成します。
- **`NotaCloud`** (`NotaCore/Sources/NotaCloud/`):
  - `Note` と `Attachment` を `CKRecord` へ相互変換します。本文は `encryptedValues` へ格納します。
- **`NotaExport`** (`NotaCore/Sources/NotaExport/`):
  - ストアのスナップショットから `notes/<NoteID>.md`（YAML front matter 付き）と、trigram FTS5 索引を持つ `index.sqlite` を原子的に書き出します。

### `App`（macOS / iOS アプリ層）

- **`App/Shared/Library.swift`**:
  - UI の単一の状態源（`@MainActor @Observable`）。保存・メタデータ更新・削除を直列キューで `NoteStore` へ流し、完了後に一覧再取得・`Sync` 通知・`Exporter` 予約を行います。
  - 編集中の画面ごとに `EditSession` を管理し、1 秒のデバウンス自動保存と画面離脱時の即時保存を保証します。
- **`App/Shared/BodyText.swift` / `EditorController.swift`**:
  - `Body` と `NSAttributedString` の相互変換、URL 自動検出、Markdown ライブプレビュー装飾、リスト編集 UX（Enter 継続・空行解除・Tab インデント・チェックボックストグル）、クイックコマンド（`;` トリガー）を純粋ロジックと共通コントローラで処理します。
  - ライブプレビューは元の UTF-16 長さを変えずに表示属性のみを付与するため、カーソル位置・選択範囲・添付参照・Undo がずれません。
  - クイックコマンドの行頭書式変更や完了切替は行全体を置換せず、トリガー削除と行頭プレフィックス変更の最小パッチに分けて適用するため、同一行の画像添付や名前付きリンクを破壊しません。
- **`App/macOS/NoteText.swift` / `App/iOS/NoteText.swift`**:
  - プラットフォーム固有のテキストビュー（`NSTextView` / `UITextView`）をラップし、引用の左アクセントバー・黒丸箇条書き・チェックボックスのカスタム描画、キーコマンド横取り（IME 変換中を除く）、macOS ポップオーバー / iOS 候補バーを提供します。
- **`App/Shared/AppSettings.swift`**:
  - 日付書式・新規メモ開始スタイル・タブインデント幅・3 スロットのオートメーションラベル・クイックコマンド・キーボードショートカット・MCP 設定を管理します。CloudKit 有効ビルドでは `NSUbiquitousKeyValueStore` で端末間同期します。

## データの不変条件

1. **本文の正本は Markdown テキスト＋添付参照のみ**: フォントサイズや黒丸・チェックボックスなどの視覚装飾は表示時に毎回導出し、DB へ保存しません。
2. **単一プロセス所有**: `nota.sqlite` と `CKSyncEngine` を扱うのは Nota アプリ本体のみです。外部ツールや `nota-mcp` は読み取り専用エクスポート（`~/.local/share/nota/export/`）を参照し、書き込みは将来的にアプリ内 IPC を経由する設計です。
3. **非破壊の衝突処理**: 同期や外部更新で基準版が一致しない場合、データ消失を防ぐため原本を保持したまま衝突複製を作成します。

## 詳細設計書

各サブシステムの仕様と受入条件は `docs/design/` にあります。

- [コアとデータモデルの設計](design/core.md)
- [アプリ層とセッション管理の設計](design/app.md)
- [iCloud 同期の設計](design/sync.md)
- [エクスポート形式の設計](design/export.md)
- [Nota MCP Server の設計](design/mcp.md)
- [選択範囲の切り出しの設計](design/extract.md)
