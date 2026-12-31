import CloudKit
import Foundation
import os
import NotaCloud
import NotaModel
import NotaStore

/// CKSyncEngine を所有し、事象ごとに docs/design/core.md の「同期用の永続データ」の表のとおりに NoteStore を呼ぶ。
/// 画面の状態は持たない
actor Sync: CKSyncEngineDelegate {
    static let zoneID = CKRecordZone.ID(zoneName: "Notes")
    private static let log = Logger(subsystem: "nota", category: "sync")

    let store: NoteStore
    private weak var library: Library?
    private var engine: CKSyncEngine?

    init(store: NoteStore, library: Library?) {
        self.store = store
        self.library = library
    }

    /// 最初に同期したアカウントと同じアカウントの場合だけ、エンジンを作成してゾーンと送信待ちを登録する
    func start(in container: CKContainer) async {
        guard let user = await currentUser(of: container) else { return }
        guard await admit(user) else { return await stopForAccount() }
        var state: CKSyncEngine.State.Serialization?
        do {
            state = try await store.engineState().map {
                try JSONDecoder().decode(CKSyncEngine.State.Serialization.self, from: $0)
            }
        } catch {
            // 保存した状態を読めない場合は、初期の状態から全件を再取得する。適用は同じ版の再受信で変化しない
            Self.log.error("エンジンの状態を読めない: \(String(describing: error), privacy: .public)")
        }
        engine = CKSyncEngine(.init(database: container.privateCloudDatabase, stateSerialization: state, delegate: self))
        await registerZoneAndPending()
    }

    /// 送信待ちの全件をエンジンに登録する。エンジンは重複を除去する
    func registerPending() async {
        guard let engine else { return }
        do {
            let items = try await store.pendingItems()
            engine.state.add(pendingRecordZoneChanges: items.map { .saveRecord(recordID(of: $0, zoneID: Self.zoneID)) })
        } catch {
            Self.log.error("送信待ちを読めない: \(String(describing: error), privacy: .public)")
        }
    }

    // MARK: - CKSyncEngineDelegate

    func handleEvent(_ event: CKSyncEngine.Event, syncEngine: CKSyncEngine) async {
        // 停止したエンジンの事象は、状態の更新を含めて保存しない
        guard syncEngine === engine else { return }
        do {
            switch event {
            case .stateUpdate(let update):
                return try await store.setEngineState(JSONEncoder().encode(update.stateSerialization))
            case .accountChange(let change):
                return await accountChanged(change.changeType)
            case .fetchedDatabaseChanges(let changes):
                guard changes.deletions.contains(where: { $0.zoneID == Self.zoneID }) else { return }
                try await zoneLost(syncEngine)
            case .fetchedRecordZoneChanges(let changes):
                try await applyFetched(changes.modifications.map(\.record), deleted: changes.deletions.map(\.recordID))
            case .sentRecordZoneChanges(let sent):
                let failed = sent.failedRecordSaves.map { (record: $0.record, error: $0.error) }
                if try await applySent(saved: sent.savedRecords, failed: failed) { try await zoneLost(syncEngine) }
            case .sentDatabaseChanges(let sent):
                // エンジンは再試行できる失敗を登録に残す。残さなかった失敗の後は、record の保存が zoneNotFound で失敗し、
                // zoneLost がゾーンの保存を登録し直す
                for failure in sent.failedZoneSaves {
                    Self.log.error("ゾーンを作成できない: \(String(describing: failure), privacy: .public)")
                }
                return
            default:
                return
            }
        } catch {
            return await abandon(syncEngine, after: error)
        }
        await registerPending()
        await library?.syncDidApply()
    }

    func nextRecordZoneChangeBatch(_ context: CKSyncEngine.SendChangesContext,
                                   syncEngine: CKSyncEngine) async -> CKSyncEngine.RecordZoneChangeBatch? {
        guard syncEngine === engine else { return nil }
        let interval = Library.signposter.beginInterval("nextRecordZoneChangeBatch")
        defer { Library.signposter.endInterval("nextRecordZoneChangeBatch", interval) }
        let changes = Self.attachmentsFirst(syncEngine.state.pendingRecordZoneChanges.filter { context.options.scope.contains($0) })
        return await CKSyncEngine.RecordZoneChangeBatch(pendingChanges: changes) { recordID in
            await self.send(recordID, engine: syncEngine)
        }
    }

    /// 添付のレコードを、メモのレコードより前に並べる。メモが先に届いても画像の無い状態で表示されないための順序で、
    /// 1 回の送信の中の保存順は CloudKit が保証しないため、送信の並びを整えるだけである
    static func attachmentsFirst(_ changes: [CKSyncEngine.PendingRecordZoneChange]) -> [CKSyncEngine.PendingRecordZoneChange] {
        func isAttachment(_ change: CKSyncEngine.PendingRecordZoneChange) -> Bool {
            guard case .saveRecord(let id) = change, case .attachment? = item(of: id) else { return false }
            return true
        }
        return changes.filter(isAttachment) + changes.filter { !isAttachment($0) }
    }

    // MARK: - 事象の適用。CKSyncEngine を作成せずに単体テストで呼ぶ

    /// fetchedRecordZoneChanges。受信した削除は、端末内のデータを再送信する
    func applyFetched(_ records: [CKRecord], deleted: [CKRecord.ID]) async throws {
        let interval = Library.signposter.beginInterval("applyFetched")
        defer { Library.signposter.endInterval("applyFetched", interval) }
        // why: 保存の層は record を名前だけで照合するので、別のゾーンに残った同じ名前の record が Notes の本文を置換する
        for record in records where record.recordID.zoneID == Self.zoneID { try await apply(record) }
        let items = deleted.filter { $0.zoneID == Self.zoneID }.compactMap(Self.item(of:))
        if !items.isEmpty { try await store.forgetServerVersions(of: items) }
        try await pruneIdenticalCopies()
    }

    /// sentRecordZoneChanges。ゾーンが無いために失敗した保存があれば true を返す
    func applySent(saved: [CKRecord], failed: [(record: CKRecord, error: CKError)]) async throws -> Bool {
        for record in saved { try await apply(record) }
        var zoneMissing = false
        for (record, error) in failed {
            switch error.code {
            case .serverRecordChanged:
                // 添付の衝突は同じ内容が既に存在する場合だけなので、サーバーの record の受理を成功として扱う
                if let server = error.serverRecord { try await apply(server) }
            case .unknownItem:
                if let item = Self.item(of: record.recordID) { try await store.forgetServerVersions(of: [item]) }
            case .zoneNotFound:
                zoneMissing = true
            default:
                // エンジンが再試行する一時的な失敗。それ以外の失敗も pending の列に残り、次の起動で再登録される
                Self.log.error("送信の失敗: \(String(describing: error), privacy: .public)")
            }
        }
        try await pruneIdenticalCopies()
        return zoneMissing
    }

    func outgoingRecord(_ recordID: CKRecord.ID) async throws -> CKRecord? {
        let interval = Library.signposter.beginInterval("outgoingRecord")
        defer { Library.signposter.endInterval("outgoingRecord", interval) }
        guard let item = Self.item(of: recordID), let outgoing = try await store.beginSend(item) else { return nil }
        do {
            return try Self.record(of: outgoing)
        } catch {
            // システムフィールドの record のゾーンが zoneID と異なる。ゾーンの ID を変更した後のビルドで発生する
            try await store.forgetServerVersions(of: nil)
            await registerPending()
            guard let resent = try await store.beginSend(item) else { return nil }
            return try Self.record(of: resent)
        }
    }

    /// 保存の層が最初に同期したアカウントを保持し、以後はそのアカウントだけを受理する。
    /// 照合できない場合は、別のアカウントに送信しないことを優先して受理しない
    func admit(_ user: CKRecord.ID) async -> Bool {
        do {
            return try await store.admitSyncAccount(user.recordName)
        } catch {
            Self.log.error("アカウントを照合できない: \(String(describing: error), privacy: .public)")
            return false
        }
    }

    // MARK: - 内部

    private func apply(_ record: CKRecord) async throws {
        switch syncItem(of: record) {
        case .note(let id):
            let note: Note
            do {
                note = try NoteRecord.note(from: record)
            } catch let error as BodyError {
                // why: malformed も unsupportedFormat と同じく保留し、このビルドが読めないサーバーの record を、
                // 端末内のメモの送信で上書きしない
                Self.log.error("読めない record の送信を保留する: \(id.description, privacy: .public) \(String(describing: error), privacy: .public)")
                return try await store.markUnreadable(id)
            }
            if case .keptBoth(let copy) = try await store.applyServer(note, systemFields: systemFields(of: record)) {
                await library?.syncDidKeepBoth(original: id, copy: copy)
            }
        case .attachment:
            let (attachment, file) = try AttachmentRecord.attachment(from: record)
            try await store.applyServer(attachment, file: file, systemFields: systemFields(of: record))
        case nil:
            return
        }
    }

    private func pruneIdenticalCopies() async throws {
        let protected = await library?.draftNoteIDs() ?? []
        let pruned = try await store.pruneIdenticalConflictCopies(excluding: protected)
        if !pruned.isEmpty {
            await library?.syncDidPruneConflictCopies(pruned)
        }
    }

    private func send(_ recordID: CKRecord.ID, engine: CKSyncEngine) async -> CKRecord? {
        do {
            if let record = try await outgoingRecord(recordID) { return record }
            engine.state.remove(pendingRecordZoneChanges: [.saveRecord(recordID)])
        } catch {
            // 送信待ちを残し、次の送信で再試行する
            Self.log.error("送信の record を作成できない: \(String(describing: error), privacy: .public)")
        }
        return nil
    }

    private func accountChanged(_ change: CKSyncEngine.Event.AccountChange.ChangeType) async {
        switch change {
        case .signIn(currentUser: let user), .switchAccounts(previousUser: _, currentUser: let user):
            guard await admit(user) else { return await stopForAccount() }
            // why: エンジンはアカウントの変更で、登録済みのゾーンとレコードの変更を消去する
            await registerZoneAndPending()
        case .signOut:
            return
        @unknown default:
            return
        }
    }

    private func registerZoneAndPending() async {
        engine?.state.add(pendingDatabaseChanges: [.saveZone(CKRecordZone(zoneID: Self.zoneID))])
        await registerPending()
    }

    /// ゾーンが無い。ゾーンを作成し直し、端末内の全件を再送信する
    private func zoneLost(_ engine: CKSyncEngine) async throws {
        engine.state.add(pendingDatabaseChanges: [.saveZone(CKRecordZone(zoneID: Self.zoneID))])
        try await store.forgetServerVersions(of: nil)
    }

    /// 受信した変更を保存できないまま、エンジンの状態だけが進行することを防止する。次の起動で全件を再取得する
    private func abandon(_ engine: CKSyncEngine, after error: any Error) async {
        Self.log.error("適用に失敗したので同期を停止する: \(String(describing: error), privacy: .public)")
        do {
            try await store.setEngineState(nil)
        } catch {
            Self.log.error("エンジンの状態を消去できない: \(String(describing: error), privacy: .public)")
        }
        stop()
    }

    private func stopForAccount() async {
        stop()
        let library = library
        await MainActor.run { library?.accountMismatch = true }
    }

    private func stop() {
        guard let engine else { return }
        self.engine = nil
        // why: handleEvent の中で待つと、エンジンが事象の処理の完了を待つ操作と相互に待つ可能性がある
        Task { await engine.cancelOperations() }
    }

    /// アカウントが無い間と、確認できない間は 1 分ごとに再試行する
    private func currentUser(of container: CKContainer) async -> CKRecord.ID? {
        while !Task.isCancelled {
            do {
                return try await container.userRecordID()
            } catch {
                Self.log.info("iCloud のアカウントを確認できない: \(String(describing: error), privacy: .public)")
                try? await Task.sleep(for: .seconds(60))
            }
        }
        return nil
    }

    // why: record の種別を名前だけから求める。名前はメモが 36 文字、添付が 64 文字で重複しない
    private static func item(of recordID: CKRecord.ID) -> SyncItem? {
        NoteID(recordID.recordName).map(SyncItem.note) ?? AttachmentID(recordID.recordName).map(SyncItem.attachment)
    }

    private static func record(of outgoing: Outgoing) throws -> CKRecord {
        switch outgoing {
        case .note(let note, let fields):
            try NoteRecord.record(for: note, systemFields: fields, zoneID: zoneID)
        case .attachment(let attachment, let file, let fields):
            try AttachmentRecord.record(for: attachment, file: file, systemFields: fields, zoneID: zoneID)
        }
    }
}

extension Library {
    /// NOTA_CLOUDKIT を定義したビルドだけが同期を開始する。iCloud の entitlement の無いビルドで CKContainer を作成すると、
    /// アプリが終了するため
    func startSync() {
        #if NOTA_CLOUDKIT
        guard let bundleID = Bundle.main.bundleIdentifier else { return }
        let sync = Sync(store: store, library: self)
        self.sync = sync
        Task { await sync.start(in: CKContainer(identifier: "iCloud." + bundleID)) }
        #endif
    }
}
