# 同期と入口の設計

対象は [plan.md](../plan.md) の段階 P5 と P6 である。核が提供する同期の操作と、`CKSyncEngine` の事象ごとの呼び出しは [core.md](core.md) の「同期用の永続データ」の表が正である。

## 同期の有効化

同期のコードは常にコンパイルし、起動だけを本人のチームの設定の有無で切り替える。

- `App/Signing.xcconfig` を Git の管理から除外し、`project.yml` から存在する場合だけ読み込む。内容は `DEVELOPMENT_TEAM`、`CODE_SIGN_ENTITLEMENTS`、`SWIFT_ACTIVE_COMPILATION_CONDITIONS = $(inherited) NOTA_CLOUDKIT` の 3 つである。見本を `App/Signing.xcconfig.example` に置く。
- `NOTA_CLOUDKIT` が定義されたビルドだけが同期を開始する。iCloud の entitlement の無いビルドで `CKContainer` を作成するとアプリが終了するためである。
- コンテナの識別子は `iCloud.` に bundle ID を続けた値で、`project.yml` の bundle ID の変数から導出する。仮の値は `iCloud.dev.local.nota` である。コンテナは作成すると削除できないので、本人の承認の後に初めて Xcode の自動署名で登録する。
- ゾーンは private database の 1 つで、名前は `Notes` である。

## 同期の担当

`Shared/` の型 `Sync` 1 つが `CKSyncEngine` を所有し、`CKSyncEngineDelegate` を実装する。`Sync` は `NoteStore` と `NotaCloud` の変換だけを使用し、画面の状態は持たない。受信を適用した後は `Library` に一覧の再読込を依頼する。

| 契機 | `Sync` の処理 |
|---|---|
| アプリの起動 | `NoteStore.engineState()` からエンジンを作成し、ゾーンの保存と `pendingItems()` の登録を行う |
| `Library` の保存、削除、画像の取り込み | `pendingItems()` を再登録する |
| `CKSyncEngine` の事象 | core.md の表のとおりに核を呼ぶ |
| 送信の batch の作成 | 添付の record をメモの record より前に並べる。1 回の送信の中の保存順は CloudKit が保証しないので、並びを整えるだけである |
| 画像の取り込み | 保存・同期する画像は、取り込み前に JPEG へ変換して縮小する（core.md）。送信と受信の容量を抑えて、反映までの時間を短くするためで、元画像は保持しない |
| `applyServer` の失敗 | `setEngineState(nil)` を呼び、そのエンジンを停止する。次の起動で全件を再取得する |
| 受信の変更と削除 | `Notes` のゾーンの record だけを適用する。ほかのゾーンの同じ ID の record で本文を置換しないためである |
| `applyServer` の `keptBoth` | `Library.syncDidKeepBoth` に渡し、編集中のセッションを複製に移す |
| `accountChange` のサインイン | エンジンが登録済みの変更を消去するので、ゾーンの保存とメモの送信を再登録する。`sentDatabaseChanges` の `failedZoneSaves` はログに記録する |

iCloud のアカウントの切り替えは、別のアカウントに本人のメモを送信しないことを優先する。最初に同期したアカウントの `userRecordID` の名前を、保存の層の `meta` の `sync_account` に保存する。照合は `NoteStore.admitSyncAccount(_:)` が 1 つのトランザクションで行う。起動時と `accountChange` の事象で現在のアカウントと照合し、異なる場合は同期を開始しない。保存の層に基準のアカウントが無く、同期の痕跡がある場合は、別の環境から持ち込んだストアとして扱い、同期を開始しない。痕跡は、`system_fields` か `server_revision` を持つ行、`sent_revision` の行、`meta` のエンジンの状態のどれかである。`UserDefaults` に置かない理由は、ストアだけを別の環境に複製した場合に、別のアカウントを初回のアカウントとして受理するためである。画面の一覧の上に「iCloud のアカウントが最初に同期したアカウントと異なるため、同期を停止しています」と表示する。

## 親メモ（parentID）

Note の CKRecord は任意の文字列項目 `parentID` を持つ。`CKReference` にしないのは、親の削除が子の record に連鎖しないようにするため。項目が無い旧 record は `nil` として読む。`parentID` を知らない旧版の同期は項目を落とすことがあるが、自端末のみを前提とするため許容する。受信したメモは `parent_id` を保存し、衝突の複製は元の `parent_id` を引き継ぐ。

## ショートカットと Siri

- `AppIntent` の `NewNoteIntent` 1 つを、Mac と iPhone の両方のアプリの本体に置く。実行すると、アプリを前面に開き、新規メモの編集画面を 1 つ開く。
- `AppShortcutsProvider` に日本語のフレーズを 2 つ登録する。「`<アプリ名>`で新規メモ」と「`<アプリ名>`にメモを書く」である。
- `NewNoteIntent` は、アプリが起動時に設定する静的な `Library` を参照する。保存の層を開けなかった起動では設定されないので、`perform()` はエラーを投げ、ショートカットに「保存の層を開けないため、新規メモを作成できません」を表示する。`perform()` は新規メモの保存のコミットを待ってから結果を返し、保存の失敗は「新規メモを保存できません。」で始まる文言のエラーとして投げる。AppIntents の `@Dependency` は、未登録のときにアプリを終了させるので使用しない。
- SiriKit の拡張と App Group は使用しない。

## 検証

| 段階 | 署名の無い m-work で確認できる内容 | 本人の操作の後に確認する内容 |
|---|---|---|
| P5 | 2 つのアプリのビルド。`NOTA_CLOUDKIT` を定義したビルドのコンパイル。`Sync` の事象の処理のうち、`CKSyncEngine` を作成せずに呼べる部分の単体テスト | 実機 2 台での同期。完成の判定の 1 番目と 2 番目 |
| P6 | 2 つのアプリのビルド。アプリの bundle に App Intents のメタデータが含まれること。`NewNoteIntent.perform()` が新規メモを 1 つ選択した状態にする単体テスト | ショートカットと Siri の実行。完成の判定の 3 番目 |
