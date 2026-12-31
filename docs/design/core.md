# 核のパッケージ `NotaCore` の設計

対象は [plan.md](../plan.md) の段階 P1 である。端末内の保存の形式は、P0b の同期の試作の結果で変更する可能性がある。変更の影響は `NotaStore` の内部と移行の手順に収まる。

## 構成

Swift Package は 1 つで、置き場は `NotaCore/`。`platforms` は `.macOS(.v14)` と `.iOS(.v17)`、言語モードは Swift 6、外部のパッケージへの依存は 0 個である。

| ターゲット | 所有する状態 | import する OS の framework | 役割 |
|---|---|---|---|
| `NotaModel` | 無し。値の型と純粋関数だけ | Foundation、CryptoKit | ID、本文、メモ、衝突の判定 |
| `NotaStore` | 引数で受け取るディレクトリの `nota.sqlite`、`blobs/`、`tmp/`。書き込むプロセスは 1 つ | SQLite3 | 保存、検索、送信待ち、同期用の永続データ |
| `NotaCloud` | 無し | CloudKit | モデルと `CKRecord` の相互変換 |
| `NotaFixtures` | 無し | 無し | 日本語の本文、PNG 1 枚、リンク 1 個を含む共通の見本のメモ |

`NotaStore` と `NotaCloud` は相互に依存しない。`NotaStore` の公開の API には SQL の型もテーブルの名前も出現しない。`CKSyncEngine` のインスタンスは P5 のアプリが所有し、核はエンジンの状態を不透明な `Data` として保存する。`NotaFixtures` は、P2、P5、P7 が同じ画像付きのメモで検証するための入力である。

## 型と関数

```swift
// ---- NotaModel ----
public struct NoteID: Hashable, Sendable, LosslessStringConvertible {
    public init()                          // 乱数の UUID
    public init?(_ description: String)    // 小文字の UUID 文字列だけを受理する
}
public struct RevisionID: Hashable, Sendable, LosslessStringConvertible {
    public init()
    public init?(_ description: String)
}
public struct AttachmentID: Hashable, Sendable, LosslessStringConvertible {
    public init(contentOf data: Data)      // SHA-256
    public init?(_ description: String)    // 小文字の 16 進 64 文字だけを受理する
}
public enum Run: Equatable, Sendable {
    case text(String)
    case image(AttachmentID)
    case link(text: String, url: URL)
}
public enum BodyError: Error, Equatable { case unsupportedFormat(Int), malformed }
public struct Body: Equatable, Sendable {
    public static let formatVersion = 1
    public static let maxEncodedBytes = 800_000
    public static let empty: Body
    public let runs: [Run]
    public init(_ runs: [Run])                                  // 正規化を適用する
    public init(json: Data, formatVersion: Int) throws(BodyError)
    public func json() -> Data
    public var title: String { get }                            // 空白でない最初の行
    public var searchText: String { get }                       // テキスト、リンクの表示文字列、URL
    public var attachmentIDs: [AttachmentID] { get }            // 出現順、重複無し
}
public struct ConflictOrigin: Equatable, Sendable {
    public let originalID: NoteID
    public let baseRevision: RevisionID?    // 分岐の元。端末が最後に受理したサーバーの版
    public let serverRevision: RevisionID   // 元の ID に残った版
    public let localRevision: RevisionID    // 複製になった版
}
public struct Note: Equatable, Sendable, Identifiable {
    public let id: NoteID
    public var body: Body
    public var revision: RevisionID         // 端末での保存と削除のたびに新しい値
    public var createdAt: Date              // ミリ秒に切り捨てる
    public var modifiedAt: Date
    public var deletedAt: Date?
    public let conflict: ConflictOrigin?
}
public struct Attachment: Equatable, Sendable, Identifiable {
    public let id: AttachmentID
    public let typeIdentifier: String       // UTType の識別子
}
public enum SyncItem: Hashable, Sendable { case note(NoteID), attachment(AttachmentID) }
public struct NoteSnapshot: Equatable, Sendable {
    public let body: Body
    public let isPinned: Bool
    public let folder: String?
    public let agentFlag: String?
    public let agentStatus: AgentStatus?
    public let sessionLink: String?
    public let agentLog: String?
    public let parentID: NoteID?
    public let conflict: ConflictOrigin?
    public init(of note: Note)
}
public struct LocalState: Sendable {
    public let note: Note
    public let hasPendingChange: Bool
    public let baseRevision: RevisionID?
    public let base: NoteSnapshot?
    public let sentRevisions: Set<RevisionID>
}
public enum Resolution: Equatable, Sendable {
    case takeServer, keepLocal, merge(Note), keepBoth(copy: Note)
}
public func resolve(local: LocalState?, server: Note, mergedRevision: RevisionID = RevisionID()) -> Resolution
public func mergeAgentLog(_ a: String?, _ b: String?) -> String?
public func conflictCopyID(of original: NoteID, localRevision: RevisionID) -> NoteID

// ---- NotaStore ----
public enum Outgoing: Sendable {
    case note(Note, systemFields: Data?)
    case attachment(Attachment, file: URL, systemFields: Data?)
}
public enum Applied: Equatable, Sendable { case tookServer, keptLocal, merged, keptBoth(copy: NoteID) }
public struct PrunedConflictCopy: Equatable, Sendable {
    public let copyID: NoteID
    public let originalID: NoteID
}
public enum StoreError: Error {
    case newerSchema(found: Int), bodyTooLarge, attachmentHashMismatch, attachmentFileMissing
    case sqlite(code: Int32, message: String)
}
public actor NoteStore {
    public init(directory: URL) throws      // 作成、移行、tmp/ の消去を実行する

    // 編集と表示
    public func save(_ body: Body, for id: NoteID, basedOn revision: RevisionID?, at date: Date = .now) throws -> Saved
    public func delete(_ id: NoteID, at date: Date = .now) throws
    public func clearConflict(for id: NoteID, at date: Date = .now) throws -> (previous: RevisionID, note: Note)?
    public func deleteConflictCopy(_ id: NoteID, at date: Date = .now) throws
    public func pruneIdenticalConflictCopies(excluding protectedIDs: Set<NoteID> = [], at date: Date = .now) throws -> [PrunedConflictCopy]
    public func note(_ id: NoteID) throws -> Note?
    public func notes(matching query: String = "") throws -> [Note]
    public func importAttachment(_ data: Data, typeIdentifier: String) throws -> Attachment
    public func attachment(_ id: AttachmentID) throws -> Attachment?
    public nonisolated func attachmentFile(_ id: AttachmentID) -> URL?   // 実体が無ければ nil

    // 同期。呼び出すのは P5 だけ
    public func pendingItems() throws -> [SyncItem]                      // 添付が先、メモが後
    public func beginSend(_ item: SyncItem) throws -> Outgoing?          // 送信待ちでなければ nil
    public func applyServer(_ note: Note, systemFields: Data) throws -> Applied
    public func applyServer(_ attachment: Attachment, file: URL?, systemFields: Data) throws
    public func markUnreadable(_ id: NoteID) throws
    public func admitSyncAccount(_ account: String) throws -> Bool   // 照合の基準のアカウントと照合し、無ければ保存する
    public func forgetServerVersions(of items: [SyncItem]?) throws       // nil は全件
    public func engineState() throws -> Data?
    public func setEngineState(_ data: Data?) throws
}

// ---- NotaCloud ----
public enum NoteRecord {
    public static let recordType = "Note"
    public static func record(for note: Note, systemFields: Data?, zoneID: CKRecordZone.ID) throws -> CKRecord
    public static func note(from record: CKRecord) throws -> Note        // BodyError を投げる
}
public enum AttachmentRecord {
    public static let recordType = "Attachment"
    public static func record(for attachment: Attachment, file: URL, systemFields: Data?,
                              zoneID: CKRecordZone.ID) throws -> CKRecord
    public static func attachment(from record: CKRecord) throws -> (Attachment, file: URL?)
}
public func syncItem(of record: CKRecord) -> SyncItem?
public func recordID(of item: SyncItem, zoneID: CKRecordZone.ID) -> CKRecord.ID
public func systemFields(of record: CKRecord) -> Data
```

`save` は新規の作成と更新を兼用する。`revision` は、編集画面が本文を読み込んだ時点の版である。判定と書き込みは 1 つのトランザクションで行う。

```swift
public enum Saved: Equatable, Sendable {
    case saved(RevisionID)       // 置換した。編集画面は次の保存にこの版を渡す
    case unchanged(RevisionID)   // 本文が同じで何も変更しなかった
    case forked(NoteID)          // 読み込んだ後に別の版が保存されていたので、本文を衝突の複製として保存した
    case redirected(NoteID, RevisionID)  // 同期の keepBoth が読み込んだ版を複製に移していたので、その複製に保存した
}
```

| 行の状態 | 結果 |
|---|---|
| 行が無い | 新規に作成して `saved` |
| 行の版が `revision` と等しい | 本文が同じなら `unchanged`、異なれば置換して `saved`。削除済みの行は復活する |
| 行の版が `revision` と異なり、本文が同じで、削除済みでない | `unchanged` |
| 行の版が `revision` と異なり、`conflict.originalID` が `id` で `conflict.localRevision` と版が `revision` と等しい複製がある | その複製に通常の保存を行い `redirected`。同期の `keepBoth` が、編集画面の読み込んだ版を複製に移した場合である |
| 行の版が `revision` と異なる。上の行以外 | 元の行を変更せず、本文を衝突の複製として保存して `forked`。複製の ID と `ConflictOrigin` は衝突の規則の `keepBoth` と同じ規則で作る |

読み込んだ版を受け取る理由は、編集画面が読み込んだ後に同期が適用したサーバーの版を、古い本文で警告無しに置換しないためである。版を受け取らない `save` で置換すると、次の送信は規則 5 で `keepLocal` になり、相手の端末の編集が消える。`beginSend` は、メモとシステムフィールドの読み出しと、送信した版の記録を 1 つのトランザクションで実行する。

## ID

| 対象 | 値 | 文字列の表現 |
|---|---|---|
| メモ | 作成した端末が 1 回生成する乱数の UUID | 小文字の 36 文字。record の名前と Markdown のファイル名に使用する |
| 版 | 端末での保存と削除のたびに生成する乱数の UUID。受信の適用ではサーバーの値を複製する | 小文字の 36 文字。record のフィールド `revision` |
| 衝突の複製 | `SHA-256("nota-conflict-1" ‖ 元のメモの UUID 16 バイト ‖ 端末の版の UUID 16 バイト)` の先頭 16 バイトに、RFC 9562 の版 8 と variant のビットを設定した UUID | メモと同じ |
| 添付 | ファイルの全バイトの SHA-256 | 小文字の 16 進 64 文字。record の名前と blob のファイル名に使用する |

record の名前の長さが 36 文字と 64 文字で異なるので、メモと添付の名前は重複しない。添付は内容が変化しないので、添付の衝突は「同じ内容が既に存在する」の 1 種類だけである。

## 本文

本文は `Run` の配列で、配列の順序がテキスト、画像、リンクの順序である。改行は `text` の中の `\n` で表現する。段落、太字、見出しは範囲外である。

`Body.init` の正規化は 3 つである。隣接する `text` を結合する。空の `text` を除去する。表示文字列が空の `link` は、表示文字列を URL の文字列にする。

保存と送信の符号化は JSON の配列である。run は次の 3 つの形のどれかで、未知のキーと未知の種別は `BodyError.malformed`、`Body.formatVersion` を超える版は `BodyError.unsupportedFormat` で拒否する。

```json
[{"text":"買う物\n"},{"image":"9f86d081884c7d65…"},{"link":"https://example.com/a","text":"店のページ"}]
```

キーの集合が `{text}` なら `text`、`{image}` なら `image`、`{link, text}` なら `link` である。`json()` は `sortedKeys` で出力する。

編集画面の方式への依存は無い。属性付き文字列の方式は、添付の属性を `image`、リンクの属性の範囲を `link`、残りを `text` に変換する。ブロックの一覧の方式は、ブロックの境界を `\n` に変換する。変換のコードは編集画面が所有し、核は UI の型を import しない。

## 端末内の保存

```
<directory>/
  nota.sqlite        WAL、synchronous=FULL
  blobs/<添付の ID>    画像の実体。拡張子は付与しない。追加だけで、上書きも削除もしない
  tmp/                 blob を書き込む途中のファイル。init が空にする
```

```sql
-- PRAGMA user_version = 1
CREATE TABLE note (
  id          TEXT PRIMARY KEY,
  body        TEXT NOT NULL,              -- 本文の JSON
  search_text TEXT NOT NULL,              -- Body.searchText の大文字と小文字、全角と半角を統一した文字列
  revision    TEXT NOT NULL,
  created_at  INTEGER NOT NULL,           -- 1970 年からのミリ秒
  modified_at INTEGER NOT NULL,
  deleted_at  INTEGER,
  conflict_original_id TEXT, conflict_base_revision TEXT,
  conflict_server_revision TEXT, conflict_local_revision TEXT
) STRICT;
CREATE TABLE attachment (id TEXT PRIMARY KEY, type_identifier TEXT NOT NULL) STRICT;
CREATE TABLE sync_record (                -- メモと添付の両方。行は note か attachment と 1 対 1
  record_name     TEXT PRIMARY KEY,
  kind            INTEGER NOT NULL,       -- 0 はメモ、1 は添付
  pending         INTEGER NOT NULL,       -- 1 は未送信の保存がある。メモだけ。添付は参照から求める
  unreadable      INTEGER NOT NULL DEFAULT 0, -- 1 は、このビルドが読めない版をサーバーが保持している
  system_fields   BLOB,                   -- 最後に受理された record。NULL は未受理
  server_revision TEXT,                   -- 最後に受理されたサーバーの版。メモだけ
  base_snapshot   TEXT                    -- 最後に受理されたサーバーの版の内容（JSON）。3-way マージ専用の端末内データ
) STRICT;
CREATE TABLE sent_revision (              -- 送信を開始し、結果が未確定の版
  record_name TEXT NOT NULL, revision TEXT NOT NULL,
  PRIMARY KEY (record_name, revision)
) STRICT;
CREATE TABLE meta (key TEXT PRIMARY KEY, value BLOB) STRICT;  -- engine_state、engine_state_format
```

取り込む前に、アプリは画像を JPEG（品質 0.85）に変換し、長辺を 2048 px までに縮小する。元の画像は保持しない。理由は、貼り付けた写真の PNG が数 MB から十数 MB になり、再エンコードと同期の待ちが長くなるためである。アルファのある画像、複数フレームの画像、変換後のほうが大きい画像は変換せず、上限以内の JPEG は元のまま取り込む。核は取り込まれたバイト列をそのまま保存し、変換を知らない。変換は `App/Shared/ImageOptimizer.swift` が行う。

画像の取り込みは、`tmp/` への書き込み、`fsync`、`blobs/<ID>` への rename、`attachment` と `sync_record` の行の挿入の順で実行する。受信した `CKAsset` のファイルは、`applyServer` が `tmp/` に複製し、SHA-256 を ID と照合してから同じ手順で確定する。不一致は `attachmentHashMismatch` で拒否する。同じ ID の blob が既にあれば、複製を消去して成功を返す。

検索は `instr(search_text, ?)` の全件走査で、空白で分割した語のすべてを含むメモを `modified_at` の降順で返す。削除済みのメモは返さない。2 文字の日本語の検索語も一致する。走査の時間が実測で 100 ms を超えた時点で FTS5 に変更する。

符号化した本文が `Body.maxEncodedBytes` を超える `save` は `bodyTooLarge` で拒否する。

### 版と移行

| 版 | 保持する場所 | 上げる条件 | 移行の方法 |
|---|---|---|---|
| SQLite のスキーマ | `PRAGMA user_version` | テーブルと列の変更 | `init` が、番号順の移行を 1 つのトランザクションで実行する。コードより新しい版のファイルは `newerSchema` で拒否し、書き込まない。移行の前の複製は、最初の移行を追加する時点で、SQLite のバックアップ用の API を使用して実装し、テストを追加する。ファイルの複製は、WAL の反映が完了していない場合にコミット済みの変更を欠落させる |
| 本文の形式 | record の `formatVersion` | run の種別とキーの変更 | record の読み込みは過去の全部の版に対応し、書き込みは最新の版だけにする。端末内の `body` の列は版を保持しないので、同時に追加するスキーマの移行で全部の行を最新の版に書き換える |
| record の定義 | CloudKit のスキーマ | フィールドの追加 | 追加だけを行う。確定は P5 の承認の事項である |

このビルドが読めない版の record を受信した場合、P5 は `markUnreadable` を呼ぶ。`pendingItems` と `beginSend` は `unreadable = 1` のメモを返さないので、古いビルドは新しい版を上書きしない。`setEngineState` はエンジンの状態と同時に `Body.formatVersion` を保存し、`engineState` は保存した版がコードの版より古い場合に nil を返す。更新後のビルドはエンジンを初期の状態で開始して全件を再取得し、`applyServer` の成功が `unreadable` を 0 に戻す。`forgetServerVersions` も `unreadable` を 0 に戻す。ゾーンの消失の後は、保留を解除する record がサーバーに存在しないためである。システムフィールドの無い保存は、サーバーに record が残っている場合に `serverRecordChanged` で失敗するので、読めない版を上書きしない。端末内の未送信の編集は、通常の衝突の規則で処理される。

バックアップは、アプリを終了した状態でディレクトリの全体を複製する。復元は、アプリを終了した状態でディレクトリの全体を置換し、次の起動で P5 が `forgetServerVersions(of: nil)` と `setEngineState(nil)` を呼ぶ。

## 同期用の永続データ

変更の記録は操作の履歴ではなく、record ごとの `pending` の 1 ビットである。`CKSyncEngine` は `.saveRecord(recordID)` に対して現在の record の全体を要求するので、操作の順序を保存する必要が無い。

`save` と `delete` は 1 つのトランザクションで、`note` の行の更新とメモの `pending = 1` を実行する。添付の送信待ちは保存せず、`system_fields` が NULL の添付を、削除済みを含むメモの本文が参照しているかどうかから求める。どのメモも参照していない添付は送信しない。参照の追加と取り込みの順序、参照の消去のどれでも、送信待ちは参照と一致する。

P5 が核を呼ぶ箇所は次の表で全部である。

| `CKSyncEngine` の事象 | 核の呼び出し |
|---|---|
| 起動の直後。`save`、`delete`、`importAttachment`、`applyServer`、`forgetServerVersions` の直後 | `pendingItems()` の全件を `state.add(pendingRecordZoneChanges:)` に渡す。エンジンは重複を除去する。`importAttachment` は、先に保存したメモが参照している添付を送信待ちにする |
| `nextRecordZoneChangeBatch` | `beginSend`。nil の場合は `state.remove` を呼ぶ |
| `sentRecordZoneChanges` の `savedRecords` | `applyServer` |
| `failedRecordSaves` の `serverRecordChanged` | エラーの `serverRecord` を `applyServer` に渡す。`serverRecord` が `unsupportedFormat` の場合は `markUnreadable`。添付の場合も同じで、同じ内容が既に存在するので成功として扱う |
| `failedRecordSaves` の `unknownItem`、受信した record の削除 | `forgetServerVersions`。システムフィールドを消去して `pending = 1` にし、端末内のデータを再送信する |
| `failedRecordSaves` の `zoneNotFound`、ゾーンの削除 | `.saveZone` を登録してから `forgetServerVersions(of: nil)` |
| ゾーンの ID の変更 | `forgetServerVersions(of: nil)`。`NotaCloud` は、システムフィールドの record の ID が引数のゾーンと一致しない場合に例外を投げる |
| `fetchedRecordZoneChanges` の `modifications` | `applyServer`。本文を復号できない record は、`unsupportedFormat` と `malformed` のどちらも `markUnreadable` にしてログに記録する |
| `applyServer` が例外を投げた | `setEngineState(nil)` を呼び、そのエンジンからの後続の `stateUpdate` を保存しない。次の起動で全件を再取得する。受信した変更を保存できないまま、エンジンの状態だけが進行することを防止する |
| `stateUpdate` | `setEngineState` |

プロセスが終了する時点ごとの復元は次のとおりである。

| 終了の時点 | 再起動の時点の状態 | 復元 |
|---|---|---|
| `save` のコミットの前 | メモの変更も送信待ちも無い | 復元の対象が無い |
| `save` のコミットの後、`state.add` の前 | `pending = 1` が SQLite にある | 起動の直後の `pendingItems()` と `state.add` が登録する |
| サーバーが保存を受理した後、`applyServer` の前 | `pending = 1`、`sent_revision` に送信した版がある | 受信か再送信の衝突で同じ版が戻る。規則 3 か規則 4 が適用され、複製は作成されない |
| `applyServer` のコミットの後、`setEngineState` の前 | エンジンが同じ record を再度配信する | `pending = 0` なので規則 2 になり、同じ内容で上書きする |
| blob の rename の後、行の挿入の前 | 行の無い blob が残る | 同じ画像の再取り込みは同じパスになる。処置は不要である |

## 衝突の規則

`applyServer(_ note:systemFields:)` は、1 つのトランザクションで `resolve` の判定と結果の書き込みを実行する。受信、送信の成功、送信の衝突の 3 つの経路が同じ関数を通過する。`resolve` は上の行から判定し、最初に成立した行の結果を返す。

| 順序 | 条件 | 結果 | 理由 |
|---|---|---|---|
| 1 | 端末内に行が無い | `takeServer` | 新規の受信 |
| 2 | 端末内に未送信の変更が無い。または、端末内の版が受理済みのままである。または、端末内の版が生成時のままの複製である | `takeServer` | 端末に失う変更が無い。受理済みのままの版は、版が `baseRevision` と等しいメモで、`forgetServerVersions` が再送信のために送信待ちにする。生成時のままの複製は、版が `conflict.localRevision` と等しいメモで、同じ衝突の再処理で再生成される。どちらもバックアップの復元の後に発生し、サーバーが保持する新しい編集や削除と対面する |
| 3 | サーバーの版が端末内の版と等しい | `takeServer` | 自端末の送信が受理された |
| 4 | サーバーの版が `sentRevisions` にある | `keepLocal` | 自端末の過去の送信が受理され、その後に編集した |
| 5 | サーバーの版が `baseRevision` と等しい | `keepLocal` | サーバーは分岐の元から変化していない |
| 6 | サーバーの版が削除済みで、端末内の版が削除済みでない | `keepLocal` | 編集が削除より優先する |
| 7 | 端末内の版が削除済み | `takeServer` | 編集が削除より優先する。両方が削除済みの場合は結果が同じ |
| 8 | 両方の本文が等しい、またはローカル `base` により片側だけの本文変更とメタデータ変更の直交性が確認できる | `takeServer`・`keepLocal`・`merge` のいずれか | 3-way 判定と可換・決定論的タイブレークでメタデータを統合し、複製を作らない。統合結果がサーバー版と内容一致すれば `takeServer`（`pending = 0`・新版発行なし）で収束し、端末版と一致すれば `keepLocal`、両側の変更を含めば `merge`（新版発行・`pending = 1`）とする |
| 9 | 上のどれでもない（両側が本文を変更した、または `base` が不明で本文が異なる） | `keepBoth` | 本文の競合を安全に保護する |

どの結果でも、`system_fields`、`server_revision`、`base_snapshot` をサーバーの版に更新する。`takeServer` は本文、時刻、版をサーバーの値にして `pending = 0` にする。`keepLocal` は本文を変更せず `pending = 1` を維持し、次の送信でサーバーを上書きする。`merge` は統合したメモを新しい版で書き込み `pending = 1` にして送信する。`sent_revision` は、`pending = 1` を維持する `keepLocal` と `merge` ではサーバーの版と一致した行だけを削除し、それ以外ではそのメモの全行を削除する。`keepLocal` や `merge` で全行を削除すると、結果が未確定の送信が後から戻った時点で、他の端末の編集と誤認して複製を作成する。時刻は判定に使用しない。端末の時計の誤差で古い版が優先される事象を防止するためである。

規則 8 のメタデータ統合は、2 端末が互いに受信しても無限同期ピンポンが起きないよう、すべての項目で可換かつ決定論的とする。`base` がある項目は「片側だけ `base` から変化していれば変化側を採用」を優先し、両側が変更した場合と `base` が不明な場合は次のタイブレークに従う。

| 項目 | 両側変更／`base` 不明時の決定論的規則 |
|---|---|
| `agentLog` | 行の重複を除去し、共通接頭辞を保ったうえで残余行を辞書順で並べて統合する（UTF-8 16,384 バイト上限超過時は先頭の古い行から落とす） |
| `agentStatus` | 進行度優先（`done` > `needs_answer` > `working` > `investigating` > 未設定） |
| `isPinned` | `true` 優先（論理和） |
| `folder`・`agentFlag`・`sessionLink`・`parentID` | 非 nil 優先。両方非 nil なら文字列表現の辞書順最大 |
| `conflict` | 独立化（`clearConflict`）は一方向操作のため、どちらかが `nil` なら `nil` |

本文を変えない同期適用・マージ・メタデータ更新・`clearConflict` で進んだ版の連鎖はストア内で保持し、編集画面が直前の版を基準に自動保存しても不必要な `forked` を発生させない。

`clearConflict(for:)` は `conflict` を `nil` にして新しい版を発行し送信待ちにする。`deleteConflictCopy(_:)` は原本が生存していれば複製に不足分の `agentLog` を原本へ統合したうえで複製を論理削除する。`pruneIdenticalConflictCopies(excluding:)` は起動時と同期適用後に呼び、`conflict != nil`・`revision == conflict.localRevision`（生成後に未編集）・原本生存・`copy.body == original.body` の 4 条件をすべて満たす複製だけを対象に、不足分の `agentLog` を原本へ統合して論理削除する。

`keepBoth` は 1 つのトランザクションで次を書き込む。元の ID の行は、サーバーの版で置換して `pending = 0` にする。複製の行は、ID が `conflictCopyID(of: 元の ID, localRevision: 端末内の版)`、本文、時刻、版が端末内の値、`conflict` が分岐の元、サーバーの版、端末内の版の 3 つを保持し、`pending = 1` で送信される。同じ ID の行が既に存在する場合は書き込まない。存在の判定は削除済みの行を含む。利用者が複製を編集した後の再処理で、編集を上書きしないためである。

版が増加しない根拠は 3 つある。処理は 1 つのトランザクションなので、途中の終了は処理の全体を取り消す。処理の後の元の行は `pending = 0` なので、同じサーバーの版の再配信は規則 2 になる。複製の ID は元の ID と端末内の版だけで決定するので、どの経路で同じ衝突を処理しても同じ行になる。

削除は `deletedAt` を設定した保存として送信し、record の削除は送信しない。削除済みの行は本文と添付の参照を保持し、`notes(matching:)` は返さない。

添付の `applyServer` は、実体が `blobs/` に無い場合だけファイルを取り込み、システムフィールドを保存する。実体もファイルも無い場合は `attachmentFileMissing` を投げ、行を作成しない。添付の行は、実体と同時にだけ存在する。

## 対応の表

`CKRecord` への対応。ゾーンの ID は P5 が引数で指定する。この表は Development 用の案で、Production への昇格の前に本人の承認を得る。

| record の種別 | フィールド | CloudKit の型 | 値 |
|---|---|---|---|
| `Note` | record の名前 | 文字列 | `NoteID` の文字列 |
| `Note` | `formatVersion` | Int64 | `Body.formatVersion`。本文の復号の前に判定する |
| `Note` | `body` | String、`encryptedValues` | 本文の JSON |
| `Note` | `revision` | String | `RevisionID` の文字列 |
| `Note` | `createdAt`、`modifiedAt` | Date | 利用者の操作の時刻 |
| `Note` | `deletedAt` | Date | 削除済みでなければ設定しない |
| `Note` | `conflictOriginalID`、`conflictBaseRevision`、`conflictServerRevision`、`conflictLocalRevision` | String | `ConflictOrigin` の各値。複製でなければ設定しない |
| `Attachment` | record の名前 | 文字列 | `AttachmentID` の文字列 |
| `Attachment` | `typeIdentifier` | String | UTType の識別子 |
| `Attachment` | `asset` | `CKAsset` | `blobs/<ID>` のファイル |

`record(for:systemFields:zoneID:)` は、`systemFields` がある場合はシステムフィールドから record を復元してフィールドを設定し、無い場合は新規の record を生成する。メモから添付への `CKRecord.Reference` は設定しない。

Markdown への対応。生成のコードはターゲット `NotaExport` が所有し、規則の詳細は [export.md](export.md) が正である。

| モデル | Markdown |
|---|---|
| メモ 1 件 | ファイル 1 個。名前は `NoteID` の文字列に `.md` を付与する |
| `id`、`createdAt`、`modifiedAt`、`conflict.originalID` | YAML の front matter の `id`、`created`、`modified`、`conflict_of`。時刻は ISO 8601 |
| `Run.text` | CommonMark が記法として解釈する文字の前に `\` を付与する。対象は `\`、`` ` ``、`*`、`_`、`[`、`]`、`<`、`#` を含み、P7 で一覧を確定する。改行は変更しない。行の先頭の 4 桁以上の字下げは、最初の空白を文字参照にする |
| `Run.image` | `![](../attachments/<ID>.<拡張子>)`。拡張子は `typeIdentifier` から求める。実体が未受信の場合は、画像の記法の代わりに `<!-- missing-attachment: <ID> -->` を出力する |
| `Run.link` | `[表示文字列](<URL>)`。表示文字列が URL と等しい場合は `<URL>` |
| 削除済みのメモ | ファイルを生成せず、既存のファイルを削除する |

## テスト

Swift Testing で作成し、macOS を対象にした `swift test` で実行する。`NoteStore` のテストはテストごとの一時ディレクトリを使用する。

| 番号 | ターゲット | 検証する振る舞い |
|---|---|---|
| T01 | Model | `Body.init` が隣接するテキストを結合し、空のテキストを除去する |
| T02 | Model | 見本のメモの JSON の往復で、テキスト、画像、リンクの順序と値が一致する |
| T03 | Model | 未知のキーは `malformed`、新しい版は `unsupportedFormat` になる |
| T04 | Model | `NoteID` と `RevisionID` は小文字の文字列と往復して大文字を拒否し、`AttachmentID` は既知の SHA-256 の値と一致する |
| T05 | Model | `conflictCopyID` は同じ入力で同じ ID、異なる版で異なる ID を返し、UUID の版が 8 である |
| T06 | Model | `resolve` が衝突の規則の 9 行を、各行で最初に成立する入力に対して表の結果で返す |
| T07 | Model | `keepBoth` の複製が端末内の本文と、3 つの版を保持する `ConflictOrigin` を持つ |
| T08 | Store | 見本のメモを保存し、ストアを開き直した後に同じ `Note` を取得できる |
| T09 | Store | 同一の本文の `save` は版も `modifiedAt` も送信待ちも変更しない |
| T10 | Store | `save` の直後にストアを破棄して開き直すと、メモと未受理の添付が `pendingItems()` に含まれ、添付が先に並ぶ |
| T11 | Store | 同じ画像の 2 回の取り込みは同じ ID を返し、blob は 1 個である |
| T12 | Store | 2 文字の日本語、大文字と小文字、全角と半角の検索語が一致し、削除済みのメモは一致しない |
| T13 | Store | 未送信の変更が無いメモは、サーバーの版で上書きされる |
| T14 | Store | 未送信の編集と内容が異なるサーバーの版で、元の ID がサーバーの版、複製が端末内の版になり、複製だけが送信待ちになる |
| T15 | Store | 同じサーバーの版を 2 回適用しても、メモと送信待ちの件数が変化しない。ストアを開き直した後も同じである |
| T16 | Store | 複製を編集した後に同じ衝突を再度処理しても、複製の本文が残る |
| T17 | Store | `beginSend` の後に編集し、送信した版がサーバーから戻った場合、新しい編集が残り、複製は作成されない |
| T18 | Store | 送信した版と端末内の版が等しい場合、`applyServer` の後に送信待ちが空になり、次の編集の `beginSend` が保存したシステムフィールドを返す |
| T19 | Store | 未送信の編集がある状態で分岐の元の版を再度受信しても、編集が残り、複製は作成されない |
| T20 | Store | 編集と削除の競合の 3 通りで、編集が残り、メモの件数が増加しない |
| T21 | Store | 受信した添付のファイルが `blobs/` に複製され、ハッシュが一致しないファイルは拒否されて行もファイルも残らない |
| T22 | Store | `forgetServerVersions` の後に、対象が送信待ちになり、システムフィールドが nil になる |
| T23 | Store | `markUnreadable` のメモは `pendingItems` と `beginSend` から除外され、`applyServer` の成功で復帰する |
| T24 | Store | エンジンの状態が往復し、nil の設定で消去され、古い本文の版で保存した状態は nil になる |
| T25 | Store | 新規のディレクトリでスキーマが作成され、新しい `user_version` のファイルは拒否されて変更されない |
| T26 | Store | 上限を超える本文の `save` は `bodyTooLarge` になり、何も書き込まれない |
| T27 | Cloud | 複製と削除済みを含むメモが `CKRecord` と往復し、`body` が `encryptedValues` にだけ存在する |
| T28 | Cloud | システムフィールドから復元した record が、同じ record の ID とゾーンを保持し、別のゾーンの指定は拒否される |
| T29 | Cloud | `formatVersion` が 2 の record は `unsupportedFormat` になる |
| T30 | Cloud | 添付の record の `CKAsset` が blob のファイルを指し、逆変換で同じ `Attachment` になる |
| T31 | Store | 送信の結果が未確定の間に分岐の元の版を再度受信し、その後に編集しても、送信した版が戻った時点で複製は作成されない |
| T32 | Store | 生成時のままの複製は、サーバーが保持する同じ複製の編集で置換され、メモの件数が増加しない |
| T33 | Store | 生成時のままの複製は、サーバーが保持する同じ複製の削除で削除され、再送信されない |
| T34 | Store | 読めない版として保留したメモは、`forgetServerVersions` の後に送信待ちに復帰する |
| T35 | Store | 実体もファイルも無い添付の適用は拒否され、行が残らない |
| T36 | Store | 添付の送信待ちは、未受理の添付をメモが参照しているかどうかと常に一致する |
| T37 | Store | `save` の直後にプロセスが強制終了しても、メモと送信待ちが残る。別のプロセス `NotaCrashProbe` を SIGKILL で終了させて検証する |
| T38 | Store | 復元の後に、受理済みのままの版は、サーバーの新しい編集で置換され、複製は作成されない |
| T39 | Store | 復元の後に、受理済みのままの版は、サーバーの削除で削除され、再送信されない |
| T40 | Store | 取り込みが先、参照が後の添付は送信待ちになり、参照が消えると送信待ちから外れる |
| T48 | Store | 基準のアカウントが無く、`server_revision`、`sent_revision`、エンジンの状態のどれかを持つストアを、`admitSyncAccount` が拒否する |
| T49 | Store | `keepBoth` の後に元の ID と端末の版で `save` すると、既存の複製への保存の `redirected` になり、メモが 2 件のままである |
| T46 と T47 | Store | `admitSyncAccount` が初回のアカウントを保存して同じアカウントだけを受理し、基準のアカウントが無くシステムフィールドを持つストアを拒否する |
| T41 から T45 | Store | `save` の読み込んだ版の判定。一致する版での置換、異なる版での複製の作成と元の行の不変、本文が同じ場合の `unchanged`、新規、削除済みの行 |

P1 の合格条件の「保存と送信待ちの登録の間の終了」は T10 と T37 が検証する。コミットの途中の終了は検証していない。本文と送信待ちが同じトランザクションであることを根拠にする。

## 省略した機能と追加の条件

- 添付の record と blob の削除、削除済みのメモの record の削除は実装しない。追加する条件は、`blobs/` の合計が実測で 1 GB を超えた時点か、iCloud の容量の警告が表示された時点である。
- 変更の通知の API は作成しない。P3 で、同期の適用の後に一覧を再読込する契機が必要になった時点で追加する。
- iCloud のアカウントの切り替えの処理は実装済みで、[sync.md](sync.md) が正である。以下はこの節の作成の時点の案である。iCloud のアカウントの切り替えの処理は P5 の設計で決定する。別のアカウントに本人のメモを送信しないために、同期を開始したアカウントの識別子を `meta` に保存して起動時に照合する案を候補とする。`meta` はキーと値の表なので、スキーマの移行は不要である。アカウントの照合は、送信待ちの登録より先に実行する。

## 設計の経緯

pstack の `arena` の手順で、Fable 5.2、Opus 5.5、Gemini 4 Neon の 3 つが同じ課題の設計書を作成し、Codex の `gpt-6.2-sol` が 6 つの基準で採点した。

| 項目 | 内容 |
|---|---|
| 土台 | Fable 5.2 の案。サーバーの版の適用が 1 つの関数に集約され、公開の API が最小だった。採点者の推奨と一致した |
| Opus 5.5 の案から移植 | 保存ごとの版の ID と `ConflictOrigin`。土台は CloudKit の更新日時の大小と内容のハッシュで自端末の送信を判別していたが、更新日時の単調な増加は Apple の仕様で確認できず、内容のハッシュは他の端末が同じ内容を送信した場合にも一致する。時刻のミリ秒への切り捨ても移植した |
| Gemini 4 Neon の案から移植 | 画像の書き込みの `fsync` の順序と、Markdown での未受信の添付の明示 |
| 採用しなかった要素 | 削除で本文を空にする規則。FTS5 と LIKE の併用。画像の寸法とキャプション。読めない record の保留用の表。エンジンに登録済みかを記録する列 |
| 採点者が挙げた 3 案に共通する抜け | ゾーンの再作成、受信の保存に失敗した場合の再取得、読めない版を受信した古いビルドの送信の停止、Markdown のエスケープを反映した。アカウントの切り替えは P5 の設計に送った |
| 実装のレビュー | Codex の `gpt-6.2-sol` が実装を確認し、不具合 4 件を再現した。復元の後の複製の増加、ゾーンの消失の後に保留が解除されない事象、実体の無い添付の受理、添付の送信待ちと参照の不一致である。テスト T32 から T36 で再現してから修正した。2 回目のレビューは、復元の後に受理済みの版まで未送信の編集として扱う不具合を再現した。T38 と T39 で再現してから、規則 2 に受理済みのままの版を追加した |

## 未確認

- `CKSyncEngine` が、同じ record の古い版を新しい版の後に配信することがあるか。ある場合、規則 2 が新しい版を古い版で上書きする。`applyServer` を A、B、A の順で呼ぶと本文が A に戻ることは再現済みである。確認方法は P0b の試作である。変更タグと版の ID で判定できるのは同じ版かどうかまでで、新旧は判定できない。配信の順序が保証されない場合は、P5 がサーバーの現行の版を再取得する。
- record の上限の 1 MB という値。`Body.maxEncodedBytes` はこの値を前提にしている。確認方法は Apple の公式ドキュメント。
- バックアップから復元した後の再同期の挙動。確認方法は P5 の実機の確認。
- `body` を `encryptedValues` に置く場合の制約。確認方法は P0b の試作。
