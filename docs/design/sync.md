# 同期と入口の設計

対象は [plan.md](../plan.md) の段階 P5 と P6 である。核が提供する同期の操作と、`CKSyncEngine` の事象ごとの呼び出しは [core.md](core.md) の「同期用の永続データ」の表が正である。

## 同期の有効化

同期のコードは常にコンパイルし、起動だけを本人のチームの設定の有無で切り替える。

- `App/Signing.xcconfig` を Git の管理から除外し、`project.yml` から存在する場合だけ読み込む。内容は `DEVELOPMENT_TEAM`、`CODE_SIGN_ENTITLEMENTS`、`SWIFT_ACTIVE_COMPILATION_CONDITIONS = $(inherited) SCHEDA_CLOUDKIT` の 3 つである。見本を `App/Signing.xcconfig.example` に置く。
- `SCHEDA_CLOUDKIT` が定義されたビルドだけが同期を開始する。iCloud の entitlement の無いビルドで `CKContainer` を作成するとアプリが終了するためである。
- コンテナの識別子は `iCloud.` に bundle ID を続けた値で、`project.yml` の bundle ID の変数から導出する。仮の値は `iCloud.dev.local.scheda` である。コンテナは作成すると削除できないので、本人の承認の後に初めて Xcode の自動署名で登録する。
- ゾーンは private database の 1 つで、名前は `Notes` である。

## 同期の担当

`Shared/` の型 `Sync` 1 つが `CKSyncEngine` を所有し、`CKSyncEngineDelegate` を実装する。`Sync` は `NoteStore` と `SchedaCloud` の変換だけを使用し、画面の状態は持たない。受信を適用した後は `Library` に一覧の再読込を依頼する。

| 契機 | `Sync` の処理 |
|---|---|
| アプリの起動 | `NoteStore.engineState()` からエンジンを作成し、ゾーンの保存と `pendingItems()` の登録を行う |
| `Library` の保存、削除、画像の取り込み | `pendingItems()` を再登録する |
| `CKSyncEngine` の事象 | core.md の表のとおりに核を呼ぶ |
| `applyServer` の失敗 | `setEngineState(nil)` を呼び、そのエンジンを停止する。次の起動で全件を再取得する |

iCloud のアカウントの切り替えは、別のアカウントに本人のメモを送信しないことを優先する。最初に同期したアカウントの `userRecordID` の名前を `UserDefaults` に保存する。起動時と `accountChange` の事象で現在のアカウントと照合し、異なる場合は同期を開始しない。画面の一覧の上に「iCloud のアカウントが最初に同期したアカウントと異なるため、同期を停止しています」と表示する。

## ショートカットと Siri

- `AppIntent` の `NewNoteIntent` 1 つを、Mac と iPhone の両方のアプリの本体に置く。実行すると、アプリを前面に開き、新規メモの編集画面を 1 つ開く。
- `AppShortcutsProvider` に日本語のフレーズを 2 つ登録する。「`<アプリ名>`で新規メモ」と「`<アプリ名>`にメモを書く」である。
- `NewNoteIntent` は、アプリが起動時に設定する静的な `Library` を参照する。保存の層を開けなかった起動では設定されないので、`perform()` はエラーを投げ、ショートカットに「保存の層を開けないため、新規メモを作成できません」を表示する。AppIntents の `@Dependency` は、未登録のときにアプリを終了させるので使用しない。
- SiriKit の拡張と App Group は使用しない。

## 検証

| 段階 | 署名の無い m-work で確認できる内容 | 本人の操作の後に確認する内容 |
|---|---|---|
| P5 | 2 つのアプリのビルド。`SCHEDA_CLOUDKIT` を定義したビルドのコンパイル。`Sync` の事象の処理のうち、`CKSyncEngine` を作成せずに呼べる部分の単体テスト | 実機 2 台での同期。完成の判定の 1 番目と 2 番目 |
| P6 | 2 つのアプリのビルド。アプリの bundle に App Intents のメタデータが含まれること。`NewNoteIntent.perform()` が新規メモを 1 つ選択した状態にする単体テスト | ショートカットと Siri の実行。完成の判定の 3 番目 |
