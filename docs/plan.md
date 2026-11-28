# scheda の実装計画

名前の scheda は仮の名前である。pstack の `figure-it-out` と `multi-phase-plan` の手順で作成した。

## 改訂

2026-11-28 に Codex の `gpt-6.2-sol` がこの計画をレビューし、判定は「修正後に着手」だった。指摘 7 件を次のとおり反映した。段階の番号 P0 から P7 は維持し、段階 P0b を追加した。

| 指摘 | 反映した箇所 |
|---|---|
| 有料の開発チームの確認が無い | P0 の内容 |
| 同期の最初の実証が P5 まで遅い | 段階 P0b を追加 |
| 同期と書き出しに共通するデータの仕様が無い | P1 の仕様 |
| 実データを入れた後の移行の費用を評価していない | 厳密さの水準 |
| 完成の判定が主要な機能の一部と再起動後の状態を観測していない | 完成の判定 |
| P7 の単体の検証と利用経路の検証が混在している | 段階ごとの合格条件、P7 の仕様 |
| 個人用のビルドでの Siri の発話の試験が無い | P6 の仕様 |

## 目的

iPhone と Mac で、Apple メモと同じ手数で書けて、同期される本人専用のメモアプリを作成する。書いたメモは Mac で Markdown と索引に書き出し、エージェントが読める状態にする。

範囲は、T3 Code のスレッド「am #402：完全ミラー私専用アプリ実装」の最後の返答にある 4 項目である。

## 完成の判定

次の 5 つがすべて成立した状態を完成とする。

- [ ] Mac と iPhone のそれぞれで、日本語の本文、画像、リンクを含むメモの作成、再編集、アプリの再起動後の再表示、一覧からの検索が成功する。実機の間の自動の同期は、各方向 5 回の合計 10 回を計測して記録する。計測の起点は保存の確定、終点は相手の端末で本文、画像、リンクが利用できる状態である。条件は、両方の端末でアプリを起動し、同じ Wi-Fi に接続した状態とする。各回は 5 分で打ち切る。
- [ ] 通信を切った両方の端末で同じメモを別々に編集し、再接続と同期の後に、両方の端末で両方の版を開ける。アプリの再起動と再同期の後も、各版が 1 件ずつ残る。
- [ ] iPhone でショートカットを実行した場合と、登録した日本語のフレーズを Siri に発話した場合のそれぞれで、新規メモの編集画面が 1 つ開く。アプリの起動前と起動中の両方の条件で確認する。
- [ ] iPhone と Mac で作成、更新したメモと、衝突で保存した両方の版を、Mac の実際の入口から書き出す。Markdown の画像の参照から画像ファイルを開ける。アプリの外のプロセスが、SQLite からメモの ID と Markdown のパスを取得できる。書き出しを再実行した後に、重複と古い本文が残らない。
- [ ] P1 と P7 のパッケージで、macOS を対象にした `swift test` がすべて成功する。

## 厳密さの水準

取り消せない決定は 3 つある。CloudKit のコンテナの識別子、アプリの bundle ID、Production に昇格した CloudKit のレコード定義である。コンテナは削除も改名もできない。Production に昇格したレコードの型とフィールドは削除できない。この 3 つは `architect` と `arena` で複数の案を比較し、本人の承認を得てから登録する。

変更に移行の作業が必要になる決定は 5 つある。実データを入れる前に確定し、`decision.tsv` に記録する。

| 決定 | 方針 |
|---|---|
| 署名に使用する開発チーム | 本人が選択する。m-home の Xcode には Individual、Company、Personal Team の 3 つが登録されている |
| CloudKit の接続先 | 試作と開発は Development とテスト用のデータで行う。Production の使用は、スキーマの昇格を本人が承認した後とする。Development から Production へメモはコピーされない |
| レコードゾーン | private database に独自のゾーンを 1 つ置く |
| 端末内の保存の形式と画像の保存先 | P0b の結果を反映して P1 で確定する。バックアップと復元の方法を同時に記録する |
| 対応する最小の OS の版 | 本人の iPhone の OS の版と、採用する API で決定する。`CKSyncEngine` は iOS 17 と macOS 14 以上である |

App Intent はアプリの本体で実行する。App Group は、共有の領域が必要な拡張を採用する時点で検討する。SiriKit の拡張は採用しない。

それ以外は取り消せるので、確認を取らずに進め、結果を報告する。

## 段階と依存

| 段階 | 作成する内容 | 依存 | 使用する pstack の手順 |
|---|---|---|---|
| P0 | m-work の開発環境の準備 | 本人の操作 | なし |
| P0b | 同期の試作。Apple の `CKSyncEngine` のサンプルを署名し、Mac と iPhone で動作を確認する | P0、署名、有料のチーム | prototype |
| P1 | 核のパッケージ。メモの型、端末内の保存、変更の記録、衝突時に両方を残す規則 | なし。保存の形式の確定だけ P0b に依存する | `architect`、`arena`、feature、`tdd` |
| P2 | 編集画面の方式の試作。本文に画像とリンクを置く方式を 2 案で比較する | P0 | prototype |
| P3 | macOS のアプリ。一覧、編集、検索。保存は端末内だけ | P0、P1、P2 | feature、`create-verification-skill` |
| P4 | iOS のアプリ。P3 と同じ画面のコードを使用する。iOS のターゲットの動作の確認までとする | P3、シミュレーター | feature |
| P5 | `CKSyncEngine` による同期。P0b の試作を本体に統合する | P4、P0b | `architect`、feature、`interrogate` |
| P6 | ショートカットと Siri からの入口 | P4 の開発ビルドを iPhone に導入できた時点 | feature |
| P7 | Mac での Markdown と索引への書き出し | P1。利用経路の検証は P3 と P5 | feature |

P1 と P7 の変換の処理は、macOS を対象にした Swift Package として作成し、署名もシミュレーターも使用せずに `swift test` で検証する。P5 の検証は実機 2 台と iCloud のサインインが必要で、本人の操作が入る。

作業の判断は `show-me-your-work` の形式で `decision.tsv` に 1 行ずつ記録する。

### 段階ごとの合格条件

| 段階 | 合格条件 |
|---|---|
| P0 | `xcodebuild -checkFirstLaunchStatus` が 0 を返す。iOS のシミュレーターのランタイムが 1 個以上ある。署名用の証明書が 1 個以上ある。有料のチームを選択できる |
| P0b | 署名した Mac と iPhone で、テキスト 1 件と画像 1 枚の手動の送受信、自動の受信、再起動後の再同期が成功する |
| P1 | macOS を対象にした `swift test` が成功する。保存と送信待ちの登録の間でプロセスが終了しても、再起動時に送信待ちが復元される |
| P2 | 同じ画像付きのメモで、2 案の入力の手数と、画像とリンクの保持を比較した記録がある |
| P3 | Mac のアプリで、作成、再編集、再起動後の再表示、検索を操作して確認する |
| P4 | シミュレーターで P3 と同じ操作を確認する |
| P5 | 完成の判定の 1 番目と 2 番目を実機で計測する |
| P6 | 完成の判定の 3 番目を実機で確認する |
| P7 | `swift test` が成功する。P3 の時点で Mac のアプリの実際の入口と出力先の権限を確認する。P5 の統合後に、iPhone で作成したメモをアプリの外のプロセスから読める |

## P1 の仕様

P1 で次を定義する。同じ画像付きのメモを、P2 の編集、P5 のレコードへの変換、P7 の Markdown の生成の 3 つで使用して検証する。

- メモの ID と添付の ID。端末と同期で変化しない値にする。
- 本文の形式。テキスト、画像、リンクの順序を保持する。画像は添付の ID で参照する。
- データの形式の版。
- 衝突の元の版と、残した各版の関係。同じ衝突を再度処理しても版が増加しない識別の規則。
- 画像の実体の保存先。`CKAsset` で受信したファイルは一時の領域に置かれるので、永続の領域に移動する。
- 同期用の永続データ。最後に受理された CloudKit のレコードのシステムフィールド、未送信の変更、`CKSyncEngine` の状態。
- 削除を実装する場合の、編集と削除が競合したときの結果。

## P6 の仕様

アプリの本体の `AppIntent` と `AppShortcutsProvider` で、新規メモの編集画面を前面に開く 1 操作を実装する。アプリの名前を含む日本語のフレーズの発話と、ショートカットからの直接の実行を別々に確認する。

## P7 の仕様

Markdown、添付、SQLite の出力先、更新の契機、再実行時の更新の規則を定義する。FTS5 の `trigram` は 3 文字未満の検索語で 0 件を返すので、3 文字未満の検索は部分一致の検索に切り替える。App Sandbox を有効にする場合は、出力先の選択と、再起動後の出力先へのアクセスを確認する。

## P0 の内容

| 項目 | m-work の状態 | 必要な操作 | 操作する人 |
|---|---|---|---|
| Xcode の初期設定 | 完了。`xcodebuild -checkFirstLaunchStatus` が 0 を返す | なし | なし |
| iOS のシミュレーター | ランタイムが 0 個 | `xcodebuild -downloadPlatform iOS` | エージェント |
| 署名 | 署名用の証明書が 0 個 | Xcode の設定の Accounts で Apple ID にサインインする | 本人 |
| 有料のチームの確認 | Xcode にアカウントが未登録 | サインインの後に、使用するチームを選択する。CloudKit のコンテナの作成には有料の Apple Developer Program のチームが必要である | 本人 |
| iPhone の準備 | 未接続 | ペアリング、信頼、Developer Mode の有効化を、初回の実機の確認でまとめて行う。Mac と同じ iCloud のアカウントを使用する | 本人 |

## 本人が決める項目

- [ ] アプリの名前。仮の名前は scheda である。
- [ ] 署名に使用する開発チーム。
- [ ] bundle ID と CloudKit のコンテナの識別子。登録の前に承認を得る。既存の自作アプリから慣例を読み取れなかった。
- [ ] Production へのスキーマの昇格の時期。
- [ ] リモートのリポジトリを作成するか。作成しない場合、pstack の PR を作成する手順は、ローカルのブランチと commit に置き換える。

## 未確認

- m-home の Xcode に登録されている Individual のチームの加入が現在も有効か。確認方法は、Xcode の設定の Accounts の表示。m-home には有効期間が 1 年のプロビジョニングプロファイルが 8 個あり、最も新しい作成日は 2026-10-07 である。
- iOS のシミュレーターのランタイムの容量。確認方法は、`xcodebuild -downloadPlatform iOS` の出力。
- iOS 27.2 のシミュレーターで、CloudKit の通知から `CKSyncEngine` が自動で受信するか。確認方法は、P0b の試作。
- 本人の iPhone の iOS の版。確認方法は、初回の接続時の表示。
- 本人の端末と言語の設定で、Siri が登録したフレーズを認識するか。確認方法は、P6 の実機の確認。
- Xcode 27.2 での `CKSyncEngine` の API の変更の有無。確認方法は、P0b の着手時の Apple の公式ドキュメントの参照。
- Apple メモの過去のメモの取り込みは、この計画に含めていない。

## 根拠にした一次情報

- CloudKit の有効化とコンテナの制約: https://developer.apple.com/documentation/cloudkit/enabling-cloudkit-in-your-app
- スキーマの昇格とリセット: https://developer.apple.com/documentation/cloudkit/deploying-an-icloud-container-s-schema
- `CKSyncEngine`: https://developer.apple.com/documentation/cloudkit/cksyncengine-5sie5
- Apple の `CKSyncEngine` のサンプル: https://github.com/apple/sample-cloudkit-sync-engine
- App Intents の検証の手順: https://developer.apple.com/documentation/appintents/verifying-your-app-intents-implementation
- FTS5 の `trigram`: https://www.sqlite.org/fts5.html#the_trigram_tokenizer
