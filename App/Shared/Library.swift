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
    /// 開いている編集画面のセッションと、閉じた画面のうち下書きをまだ保存していないセッション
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

    /// 編集画面を表示する時点で呼ぶ。前の編集画面の下書きを、この画面の読み込みより先に保存する。
    /// 閉じた画面が保存していない同じメモの下書きは、このセッションが引き継いで保存し直す
    func openSession(for id: NoteID) -> EditSession {
        flush()
        let session = EditSession(note: id)
        if let unsaved = sessions.first(where: { !$0.isOpen && $0.note == id }) {
            // why: 閉じた画面の保存の結果を待たずに移す。閉じた画面にも残すと、閉じた画面の保存が進めた版を
            // このセッションが知らないまま次の入力を保存し、衝突の複製を作る
            session.revision = unsaved.revision
            session.draft = unsaved.draft
            session.failure = unsaved.failure
            unsaved.draft = nil
            sessions.removeAll { $0 === unsaved }
        }
        sessions.append(session)
        save(session)
        return session
    }

    /// 編集画面を閉じる時点で呼ぶ。下書きを即時に保存し、以後の読み込みの結果をセッションに適用しない。
    /// 保存できなかった下書きは、同じメモの次の編集画面が引き継ぐまで保持する
    func close(_ session: EditSession) {
        session.isOpen = false
        guard session.draft != nil else { return sessions.removeAll { $0 === session } }
        save(session)
    }

    /// 編集の 1 秒後に保存する
    func edit(_ body: Body, in session: EditSession) {
        session.draft = body
        session.generation += 1
        // 自動保存の失敗を待たずに表示する
        if body.json().count > Body.maxEncodedBytes { session.failure = Self.tooLarge }
        autosave?.cancel()
        autosave = Task {
            try? await Task.sleep(for: .seconds(1))
            if !Task.isCancelled { flush() }
        }
    }

    func flush() {
        autosave?.cancel()
        for session in sessions where session.isOpen { save(session) }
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
        // 引き継いだ下書きの保存には、閉じた画面が下書きを読み込んだ時点の版を渡す
        if session.draft == nil { session.revision = note.revision }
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

    /// 同期が元のメモの端末の版を衝突の複製にした。その版を読み込んだセッションの続きの入力を複製に保存し、選択も複製に移す
    func syncDidKeepBoth(original: NoteID, copy: NoteID) {
        // why: 複製の版は複製になった端末の版なので、読み込んだ版はそのまま複製の版である。
        // 別の版を読み込んだセッションの下書きは複製の本文を知らないので、移さずに次の保存で別の複製にする
        for session in sessions where session.note == original
            && session.revision.map({ conflictCopyID(of: original, localRevision: $0) }) == copy {
            session.note = copy
            if selection == original { selection = copy }
        }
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
        guard session.draft != nil else { return }
        enqueue { [self] store in await commit(session, to: store) }
    }

    // why: 下書き、保存先、版は書き込みの開始の時点で読む。先に開始した保存が、完了の時点でセッションの版を進めるため。
    // 下書きはコミットの成功まで消さない。消した後に失敗すると、画面を離れた時点で本文を回収できない
    private func commit(_ session: EditSession, to store: NoteStore) async {
        guard let body = session.draft else { return }
        let generation = session.generation
        let target = session.note
        let saved: Saved
        do {
            saved = try await store.save(body, for: target, basedOn: session.revision)
        } catch {
            session.failure = Self.saveFailure(error)
            // 閉じた画面には表示できないので、一覧の画面に表示する
            if !session.isOpen { failure = session.failure }
            return
        }
        switch saved {
        case .saved(let revision), .unchanged(let revision):
            session.revision = revision
        case .redirected(let copy, let revision):
            session.note = copy
            session.revision = revision
            if selection == target { selection = copy }
        case .forked(let copy):
            // 同じ編集画面の続きの入力も複製に保存し、利用者が自分の本文の続きを複製で編集できるようにする
            if let note = await attempt({ try await store.note(copy) }) ?? nil {
                session.note = copy
                session.revision = note.revision
            }
            if selection == target { selection = copy }
        }
        session.failure = nil
        // 保存の間の入力は、次の保存まで下書きに残す
        if session.generation == generation { session.draft = nil }
        if !session.isOpen, session.draft == nil { sessions.removeAll { $0 === session } }
    }

    private static let tooLarge = "本文が上限の大きさを超えているため、保存できません"

    private static func saveFailure(_ error: any Error) -> String {
        if case .bodyTooLarge? = error as? StoreError { return tooLarge }
        return "保存できません。\(error)"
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
@MainActor @Observable
final class EditSession {
    /// 保存先。保存が下書きを衝突の複製にした後と、同期がこのセッションの版を衝突の複製にした後は複製
    fileprivate(set) var note: NoteID
    /// 読み込んだ版。保存のたびに保存した版に進める。読み込みの前は nil
    fileprivate(set) var revision: RevisionID?
    /// 未保存の下書き。保存のコミットの成功まで保持する
    fileprivate(set) var draft: Body?
    /// 下書きを保存できない理由。編集画面が表示する
    fileprivate(set) var failure: String?
    /// 入力のたびに 1 増える。読み込みは、読み込みを決めた時点から変わっていない場合だけ表示を置換する
    fileprivate(set) var generation = 0
    /// 閉じたセッションには読み込みの結果を適用しない
    fileprivate(set) var isOpen = true
    fileprivate var reload: ((_ generation: Int) -> Void)?

    fileprivate init(note: NoteID) {
        self.note = note
    }
}
