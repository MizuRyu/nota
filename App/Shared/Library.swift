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
    /// 開いている編集画面のセッション
    @ObservationIgnored private var sessions: [EditSession] = []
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

    /// 編集画面を表示する時点で呼ぶ。前の編集画面の下書きを、この画面の読み込みより先に保存する
    func openSession(for id: NoteID) -> EditSession {
        flush()
        let session = EditSession(note: id)
        sessions.append(session)
        return session
    }

    /// 編集画面を閉じる時点で呼ぶ。下書きを即時に保存し、以後の読み込みの結果をセッションに適用しない
    func close(_ session: EditSession) {
        session.isOpen = false
        sessions.removeAll { $0 === session }
        save(session)
    }

    /// 編集の 1 秒後に保存する
    func edit(_ body: Body, in session: EditSession) {
        session.draft = body
        session.generation += 1
        autosave?.cancel()
        autosave = Task {
            try? await Task.sleep(for: .seconds(1))
            if !Task.isCancelled { flush() }
        }
    }

    func flush() {
        autosave?.cancel()
        sessions.forEach(save)
    }

    /// 開始した書き込みがすべて完了するまで待つ
    func written() async {
        await writing?.value
    }

    func note(_ id: NoteID) async -> Note? {
        await written()
        return await attempt { try await store.note(id) } ?? nil
    }

    /// 編集画面が本文を表示した時点で呼ぶ。以後のセッションの保存は、note の版を読み込んだ時点の版として渡す。
    /// reload は、同期がこのメモの別の版を適用し、未保存の入力が無い場合に、その時点の入力の世代を渡して呼ぶ
    func didLoad(_ note: Note, in session: EditSession, reload: @escaping (_ generation: Int) -> Void) {
        session.revision = note.revision
        session.reload = reload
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
        for session in sessions {
            // note は保存中の書き込みの完了を待つ。保存中の入力は、保存が版を比較して複製にする
            guard let current = await note(session.note), current.revision != session.revision,
                  session.isOpen, session.draft == nil else { continue }
            session.reload?(session.generation)
        }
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

    private func save(_ session: EditSession) {
        guard let body = session.draft else { return }
        session.draft = nil
        write { [self] store in try await commit(body, of: session, to: store) }
    }

    // why: 保存先と版は書き込みの開始の時点で読む。先に開始した保存が、完了の時点でセッションの版を進めるため
    private func commit(_ body: Body, of session: EditSession, to store: NoteStore) async throws {
        let target = session.note
        switch try await store.save(body, for: target, basedOn: session.revision) {
        case .saved(let revision), .unchanged(let revision):
            session.revision = revision
        case .forked(let copy):
            // 同じ編集画面の続きの入力も複製に保存し、利用者が自分の本文の続きを複製で編集できるようにする
            if let note = try await store.note(copy) {
                session.note = copy
                session.revision = note.revision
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

/// 編集画面 1 つの状態。Library が作成と破棄を管理し、画面ごとの読み込みと保存はこのセッションの値だけを使う
// why: 状態をアプリ全体で 1 つにすると、閉じた画面の読み込みや別の画面の入力が、表示中の画面の保存の基準を置換する
@MainActor
final class EditSession {
    /// 保存先。保存が衝突の複製を作った後は複製
    fileprivate(set) var note: NoteID
    /// 読み込んだ版。保存のたびに保存した版に進める。読み込みの前は nil
    fileprivate(set) var revision: RevisionID?
    /// 未保存の下書き
    fileprivate(set) var draft: Body?
    /// 入力のたびに 1 増える。読み込みは、読み込みを決めた時点から変わっていない場合だけ表示を置換する
    fileprivate(set) var generation = 0
    /// 閉じたセッションには読み込みの結果を適用しない
    fileprivate(set) var isOpen = true
    fileprivate var reload: ((_ generation: Int) -> Void)?

    fileprivate init(note: NoteID) {
        self.note = note
    }
}
