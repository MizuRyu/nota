import Foundation
import Observation
import SchedaModel
import SchedaStore

@MainActor @Observable
final class Library {
    private(set) var notes: [Note] = []
    var query = "" {
        didSet { Task { await reload() } }
    }
    var selection: NoteID?
    /// 直近に失敗した操作。画面が表示して nil に戻す
    var failure: String?
    /// iCloud のアカウントが最初に同期したアカウントと異なるため、同期を停止している
    var accountMismatch = false

    @ObservationIgnored let store: NoteStore
    /// 保存、削除、同期の適用が完了するたびに呼ぶ
    @ObservationIgnored var didWrite: () -> Void = {}
    @ObservationIgnored var sync: Sync?
    @ObservationIgnored private var draft: (id: NoteID, body: Body)?
    @ObservationIgnored private var autosave: Task<Void, Never>?
    @ObservationIgnored private var writing: Task<Void, Never>?
    @ObservationIgnored private var reloads = 0

    init(store: NoteStore) {
        self.store = store
        Task { await reload() }
    }

    static func open() throws -> Library {
        #if DEBUG
        if let demo = demoDirectory {
            try? FileManager.default.removeItem(at: demo)
            let library = Library(store: try NoteStore(directory: demo.appending(path: "store")))
            library.seedDemo()
            return library
        }
        #endif
        let library = Library(store: try NoteStore(directory: .applicationSupportDirectory.appending(path: "Scheda/store")))
        library.startSync()
        return library
    }

    func newNote() {
        flush()
        let id = NoteID()
        write { _ = try await $0.save(.empty, for: id, basedOn: nil) }
        selection = id
    }

    func delete(_ id: NoteID) {
        flush()
        if selection == id { selection = nil }
        write { try await $0.delete(id) }
    }

    /// 編集の 1 秒後に保存する
    func edit(_ body: Body, of id: NoteID) {
        if draft?.id != id { flush() }
        draft = (id, body)
        autosave?.cancel()
        autosave = Task {
            try? await Task.sleep(for: .seconds(1))
            if !Task.isCancelled { flush() }
        }
    }

    func flush() {
        autosave?.cancel()
        guard let draft else { return }
        self.draft = nil
        write { store in _ = try await store.save(draft.body, for: draft.id, basedOn: store.note(draft.id)?.revision) }
    }

    /// 開始した書き込みがすべて完了するまで待つ
    func written() async {
        await writing?.value
    }

    func note(_ id: NoteID) async -> Note? {
        await written()
        return await attempt { try await store.note(id) } ?? nil
    }

    func attachment(_ id: AttachmentID) async -> Attachment? {
        await attempt { try await store.attachment(id) } ?? nil
    }

    func attachmentFile(_ id: AttachmentID) -> URL? {
        store.attachmentFile(id)
    }

    func importAttachment(_ data: Data, typeIdentifier: String) async -> Attachment? {
        let attachment = await attempt { try await store.importAttachment(data, typeIdentifier: typeIdentifier) }
        await sync?.registerPending()
        return attachment
    }

    func syncDidApply() async {
        await reload()
        didWrite()
    }

    // why: 自動保存、画面を離れるときの保存、削除が同じメモに続けて届くので、開始の順に 1 件ずつ書き込む
    func write(_ operation: @escaping @Sendable (NoteStore) async throws -> Void) {
        let previous = writing
        writing = Task {
            await previous?.value
            await attempt { try await operation(store) }
            await sync?.registerPending()
            await reload()
            didWrite()
        }
    }

    private func reload() async {
        reloads += 1
        let generation = reloads
        guard let found = await attempt({ [store, query] in try await store.notes(matching: query) }) else { return }
        // 検索語の入力が速いと、古い検索語の結果が後から届く
        if generation == reloads { notes = found }
    }

    private func attempt<T>(_ operation: () async throws -> T) async -> T? {
        do {
            return try await operation()
        } catch {
            failure = String(describing: error)
            return nil
        }
    }
}
