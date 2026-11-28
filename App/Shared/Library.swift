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
    @ObservationIgnored private var draft: (id: NoteID, body: Body, loaded: Loaded?)?
    @ObservationIgnored private var loaded: Loaded?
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

    /// 空のメモを作成して選択する。保存のコミットの完了を待ち、失敗を投げる
    func newNote() async throws {
        flush()
        let id = NoteID()
        try await enqueue { _ = try await $0.save(.empty, for: id, basedOn: nil) }.value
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
        draft = (id, body, loaded?.editor == id ? loaded : nil)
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
        write { [self] _ in try await save(draft.body, of: draft.id, in: draft.loaded) }
    }

    /// 開始した書き込みがすべて完了するまで待つ
    func written() async {
        await writing?.value
    }

    func note(_ id: NoteID) async -> Note? {
        await written()
        return await attempt { try await store.note(id) } ?? nil
    }

    /// 編集画面が本文を表示した時点で呼ぶ。以後の編集画面の保存は、note の版を読み込んだ時点の版として渡す。
    /// reload は、同期がこのメモの別の版を適用し、未保存の入力が無い場合に呼ぶ
    func didLoad(_ note: Note, reload: @escaping () -> Void) {
        loaded = Loaded(editor: note.id, revision: note.revision, reload: reload)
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
        // note は保存中の書き込みの完了を待つ。保存中の入力は、保存が版を比較して複製にする
        guard let loaded, loaded.editor == selection, loaded.note == selection,
              let current = await note(loaded.note), current.revision != loaded.revision,
              draft == nil, self.loaded === loaded else { return }
        loaded.reload()
    }

    /// 書き込みの失敗を failure に表示する
    func write(_ operation: @escaping @MainActor (NoteStore) async throws -> Void) {
        enqueue { [self] store in _ = await attempt { try await operation(store) } }
    }

    /// 操作の失敗を failure に表示する
    func attempt<T>(_ operation: () async throws -> T) async -> T? {
        do {
            return try await operation()
        } catch {
            failure = String(describing: error)
            return nil
        }
    }

    private func save(_ body: Body, of id: NoteID, in loaded: Loaded?) async throws {
        let target = loaded?.note ?? id
        switch try await store.save(body, for: target, basedOn: loaded?.revision) {
        case .saved(let revision), .unchanged(let revision):
            loaded?.revision = revision
        case .forked(let copy):
            // 同じ編集画面の続きの入力も複製に保存し、利用者が自分の本文の続きを複製で編集できるようにする
            if let loaded, let note = try await store.note(copy) {
                loaded.note = copy
                loaded.revision = note.revision
            }
            if selection == target { selection = copy }
        }
    }

    // why: 自動保存、画面を離れるときの保存、削除が同じメモに続けて届くので、開始の順に 1 件ずつ書き込む
    @discardableResult
    private func enqueue(_ operation: @escaping @MainActor (NoteStore) async throws -> Void) -> Task<Void, any Error> {
        let previous = writing
        let task = Task {
            await previous?.value
            try await operation(store)
        }
        writing = Task {
            _ = await task.result
            await sync?.registerPending()
            await reload()
            didWrite()
        }
        return task
    }

    private func reload() async {
        reloads += 1
        let generation = reloads
        guard let found = await attempt({ [store, query] in try await store.notes(matching: query) }) else { return }
        // 検索語の入力が速いと、古い検索語の結果が後から届く
        if generation == reloads { notes = found }
    }
}

/// 編集画面が読み込んだメモと、保存に渡す読み込んだ時点の版。保存のたびに保存した版に進める
// why: 読み込むたびに作り直す。読み直しより前の入力の保存が、読み直しより前の版を渡すようにするため
@MainActor
private final class Loaded {
    let editor: NoteID
    /// 保存先。保存が複製を作った後は複製
    var note: NoteID
    var revision: RevisionID
    let reload: () -> Void

    init(editor: NoteID, revision: RevisionID, reload: @escaping () -> Void) {
        self.editor = editor
        note = editor
        self.revision = revision
        self.reload = reload
    }
}
