import Foundation
import Observation
import os
import NotaModel
import NotaStore

@MainActor @Observable
final class Library {
    /// Instruments の Points of Interest で、画像の貼り付けから保存までの区間を測る
    nonisolated static let signposter = OSSignposter(subsystem: "nota", category: .pointsOfInterest)
    private(set) var notes: [Note] = []
    private var matchingNotes: [Note] = []
    var sections: [NoteSection] { groupNotes(matchingNotes, folder: folderFilter) }
    private(set) var todos: [Note] = []
    var openTodos: [Note] { todos.filter { $0.agentStatus != .done } }
    var showsTodos = false
    private(set) var folders: [String] = []
    /// 削除されていないメモの現在の本文。リンクの表示名、親の表示、一覧の「<親>から」を解決する。
    /// 検索中もリンク先と ToDo の表示には全件を使う
    private(set) var linkTargets: [NoteID: Body] = [:]
    var folderFilter = FolderFilter.all
    var query = "" {
        didSet { Task { await reload() } }
    }
    var selection: NoteID? {
        didSet {
            if showsTodos, let selection, !todos.contains(where: { $0.id == selection }) {
                showsTodos = false
            }
            // 新規作成直後など、まだ編集画面を開いていないメモにも離脱の契機が必要。
            if let oldValue, oldValue != selection, sessions[oldValue] == nil {
                discardIfEmpty(oldValue, leavingSelection: true)
            }
        }
    }
    /// 直近に失敗した操作。画面が表示して nil に戻す
    var failure: String?
    /// エディタ本文にフォーカスが入っているか（macOS サイドバーの選択色切替に使用）
    var isEditorFocused = false
    /// 本文画像のプレビューを重ねて表示しているか（macOS サイドバーのキー移動を抑止するために使用）
    var isPreviewingImage = false
    /// iCloud のアカウントが最初に同期したアカウントと異なるため、同期を停止している
    var accountMismatch = false

    @ObservationIgnored let store: NoteStore
    /// 保存、削除、同期の適用が完了するたびに呼ぶ
    @ObservationIgnored var didWrite: () -> Void = {}
    @ObservationIgnored var sync: Sync?
    /// 編集のセッション。キーはセッションの保存先のメモの ID
    @ObservationIgnored private var sessions: [NoteID: EditSession] = [:]
    @ObservationIgnored private var autosave: Task<Void, Never>?
    @ObservationIgnored private var writing: Task<Void, Never>?
    @ObservationIgnored private var reloads = 0

    init(store: NoteStore) {
        self.store = store
        Task { await start() }
    }

    private func start() async {
        let pruned = await attempt { try await store.pruneIdenticalConflictCopies() } ?? []
        if !pruned.isEmpty {
            await sync?.registerPending()
            didWrite()
        }
        await reload()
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
        let library = Library(store: try NoteStore(directory: .applicationSupportDirectory.appending(path: "Nota/store")))
        library.startSync()
        return library
    }

    /// 空のメモを作成して選択する。保存のコミットの完了を待ち、失敗を投げる
    func newNote() async throws {
        flush()
        let id = NoteID()
        let filter = folderFilter
        try await enqueue { store in
            _ = try await store.save(.empty, for: id, basedOn: nil)
            if case .folder(let name?) = filter { try await store.updateMetadata(for: id, folder: name) }
        }.value
        selection = id
    }

    func showTodos() {
        selection = nil
        showsTodos = true
    }

    func addTodo(_ title: String) async throws {
        let title = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !title.isEmpty else { return }
        try await enqueue { store in
            _ = try await store.save(Body([.text(title)]), for: NoteID(), basedOn: nil, initialFolder: Note.todoFolder)
        }.value
    }

    func setTodoDone(_ done: Bool, for id: NoteID) {
        updateMetadata(for: id, agentStatus: .some(done ? .done : nil))
    }

    /// `parent` から切り出したメモを `body` で作成する。保存のコミットの完了を待ち、失敗を投げる。選択は変えない
    func newChildNote(of parent: NoteID, body: Body) async throws -> NoteID {
        let id = NoteID()
        try await enqueue { store in
            _ = try await store.save(body, for: id, basedOn: nil, parentID: parent)
        }.value
        return id
    }

    /// 全書式を確認できるビューワーサンプルメモを作成して選択する
    func newSampleNote() async throws {
        flush()
        let id = NoteID()
        let filter = folderFilter
        let body = Self.viewerSampleBody
        try await enqueue { store in
            _ = try await store.save(body, for: id, basedOn: nil)
            if case .folder(let name?) = filter { try await store.updateMetadata(for: id, folder: name) }
        }.value
        selection = id
    }

    /// 初回のみ全書式サンプルメモを 1 枚だけ追加する（削除後に再生成はしない）
    func seedViewerSampleIfNeeded(defaults: UserDefaults = .standard) {
        let key = "nota.seededViewerSample.v1"
        guard !defaults.bool(forKey: key) else { return }
        defaults.set(true, forKey: key)
        Task { try? await newSampleNote() }
    }

    static let viewerSampleBody = Body([
        .text("""
        Nota 書式サンプル（全スタイル確認用）

        このメモは Nota が対応するすべての Markdown 装飾と編集 UX を 1 枚で確認するためのサンプルです。カーソルを置いた行だけ生の Markdown 記号が表示され、それ以外の行はライブプレビューで描画されます。

        # 見出し 1（H1）
        ## 見出し 2（H2）
        ### 見出し 3（H3）

        ## 箇条書きリスト（3 段階ネスト・Tab / Shift+Tab 対応）
        - 第 1 階層（黒丸）
          - 第 2 階層（白丸）
            - 第 3 階層（四角）
              - 第 4 階層（ループ）
        - 改行で次の項目を自動継続、空項目で Enter するとリスト終了

        ## チェックリスト（クリック / タップで切替）
        - [ ] 未完了タスク（ボックスをクリックして完了にできます）
        - [x] 完了済みタスク（打ち消し線と琥珀色チェック）
          - [ ] ネストされたサブタスク

        ## 番号付きリスト
        1. 最初のステップ
        2. 改行すると自動で次の番号になります
        3. 空行で Enter すると解除されます

        ## 引用ブロック
        > 引用ブロックは左端を通常本文と揃え、左マージン外側に縦バーを描画します。
        > 複数行の引用も Enter でそのまま続けられます。

        ## インラインコードとコードブロック
        本文中で `nota_list_notes` や `;h1` のようにインラインコードを記述できます。

        ```swift
        struct NotaSample {
            let name = "Nota"
            func greet() -> String { "Hello, \\(name)!" }
        }
        ```

        ## リンクとクイックコマンド
        URL は自動でリンクになります: 
        """),
        .link(text: "https://modelcontextprotocol.io", url: URL(string: "https://modelcontextprotocol.io")!),
        .text("\n\n行頭または空白のあとで `;` を入力するか、`⌘K` を押すとコマンドパレットが開きます。\n---\n"),
    ])

    func updateMetadata(for id: NoteID, isPinned: Bool? = nil, folder: String?? = nil, agentFlag: String?? = nil,
                        agentStatus: AgentStatus?? = nil) {
        write { [self] store in
            guard let change = try await store.updateMetadata(for: id, isPinned: isPinned, folder: folder, agentFlag: agentFlag,
                                                              agentStatus: agentStatus),
                  let session = sessions[id], session.revision == change.previous else { return }
            // 同じ本文を表示中なら、下書きを残して保存の基準だけを新しい版に進める。
            didLoad(change.note, in: session)
        }
    }

    func delete(_ id: NoteID) {
        flush()
        if selection == id { selection = nil }
        write { try await $0.delete(id) }
    }

    func clearConflict(for id: NoteID) {
        write { [self] store in
            guard let change = try await store.clearConflict(for: id),
                  let session = sessions[id], session.revision == change.previous else { return }
            didLoad(change.note, in: session)
        }
    }

    func deleteConflictCopy(_ id: NoteID, openOriginal: NoteID? = nil) {
        flush()
        if selection == id { selection = openOriginal }
        write { try await $0.deleteConflictCopy(id) }
    }

    func draftNoteIDs() -> Set<NoteID> {
        Set(sessions.values.compactMap { $0.draft != nil ? $0.note : nil })
    }

    func syncDidPruneConflictCopies(_ pruned: [PrunedConflictCopy]) {
        guard let selected = selection,
              let match = pruned.first(where: { $0.copyID == selected }) else { return }
        selection = match.originalID
    }

    /// 編集画面を表示する時点で呼ぶ。前の編集画面の下書きを、この画面の読み込みより先に保存する。
    /// 同じメモのセッションが登録に残っていれば、そのセッションを下書き、読み込んだ版、保存できない理由ごと使う
    func openSession(for id: NoteID) -> EditSession {
        flush()
        let session = sessions[id] ?? EditSession(note: id)
        sessions[id] = session
        session.views += 1
        return session
    }

    /// 編集画面を閉じる時点で呼ぶ。下書きを即時に保存する。
    /// 保存できなかった下書きは、同じメモの次の編集画面が表示するまでセッションに保持する
    func close(_ session: EditSession) {
        session.views -= 1
        save(session)
        if !session.isOpen { discardIfEmpty(session.note) }
        retire(session)
    }

    /// 編集の 1 秒後に保存する。閉じた画面の画像の取り込みの結果は即時に保存する
    func edit(_ body: Body, in session: EditSession) {
        session.draft = body
        session.generation += 1
        // 自動保存の失敗を待たずに表示する
        if body.json().count > Body.maxEncodedBytes { session.failure = Self.tooLarge }
        // why: 自動保存は表示中の画面のセッションだけを保存する
        guard session.isOpen else { return save(session) }
        autosave?.cancel()
        autosave = Task {
            try? await Task.sleep(for: .seconds(1))
            if !Task.isCancelled { flush() }
        }
    }

    func flush() {
        autosave?.cancel()
        for session in sessions.values where session.isOpen { save(session) }
    }

    func deactivate() {
        flush()
        var ids = Set(sessions.values.filter(\.isOpen).map(\.note))
        if let selection { ids.insert(selection) }
        for id in ids { discardIfEmpty(id, allowOpen: true) }
    }

    private func discardIfEmpty(_ id: NoteID, leavingSelection: Bool = false, allowOpen: Bool = false) {
        let session = sessions[id]
        if let body = session?.shown, !body.isDiscardable { return }
        let generation = session?.generation
        write { [self] store in
            // 待機中の添付取り込み、再表示、保存失敗の下書きがあれば破棄しない。
            let current = sessions[id]
            guard !(leavingSelection && selection == id), allowOpen || current?.isOpen != true,
                  current == nil || current === session, session?.generation == generation,
                  session?.draft == nil, session?.hasUncommittedInput?() != true,
                  try await store.discardIfEmpty(id) else { return }
            if selection == id, session?.generation == generation { selection = nil }
        }
    }

    /// 開始した書き込みがすべて完了するまで待つ
    func written() async {
        // why: 画像の取り込み中に本文の保存が列に追加される。取り込みだけを待つと保存前の版を読み得る
        while let pending = writing {
            await pending.value
            if writing == pending { return }
        }
    }

    func note(_ id: NoteID) async -> Note? {
        await written()
        return await attempt { try await store.note(id) } ?? nil
    }

    /// 編集画面が最初に表示する本文。実行中の書き込みの完了を待ち、セッションが本文も下書きも持たない場合だけ
    /// 保存の層から読み込む。以後のセッションの保存は、読み込んだ版を基準として渡す
    func content(of session: EditSession) async -> Body? {
        await written()
        if session.shown == nil, let note = await attempt({ try await store.note(session.note) }) ?? nil,
           // why: 読み込みの間に同じセッションの別の画面が表示した本文と版を、後から読んだ版で置換しない
           session.shown == nil {
            didLoad(note, in: session)
        }
        return session.shown
    }

    /// 編集画面が note を表示した時点で呼ぶ。以後のセッションの保存は、note の版を基準として渡す
    func didLoad(_ note: Note, in session: EditSession) {
        session.modifiedAt = note.modifiedAt
        session.body = note.body
        session.agentFlag = note.agentFlag
        session.revision = note.revision
    }

    func attachment(_ id: AttachmentID) async -> Attachment? {
        await attempt { try await store.attachment(id) } ?? nil
    }

    func attachmentFile(_ id: AttachmentID) -> URL? {
        store.attachmentFile(id)
    }

    /// 貼り付けた画像を書き込みの列で取り込み、insert が返す本文をセッションの下書きにする。
    /// 画像は JPEG への変換と縮小を MainActor の外で行ってから保存する。
    /// insert は取り込んだ添付と保存した内容を画面の本文に挿入した結果を返し、挿入できなければ nil を返す
    func importAttachment(_ data: Data, typeIdentifier: String, in session: EditSession,
                          insert: @escaping @MainActor (Attachment, (data: Data, typeIdentifier: String)) -> Body?) {
        perform(in: session) { [self] store in
            let optimizing = Self.signposter.beginInterval("optimizeImage")
            let content = await Task.detached(priority: .userInitiated) {
                ImageOptimizer.optimized(data, typeIdentifier: typeIdentifier)
            }.value
            Self.signposter.endInterval("optimizeImage", optimizing)
            let interval = Self.signposter.beginInterval("importAttachment")
            let imported = await attempt({ try await store.importAttachment(content.data, typeIdentifier: content.typeIdentifier) })
            Self.signposter.endInterval("importAttachment", interval)
            guard let attachment = imported, let body = insert(attachment, content) else { return }
            edit(body, in: session)
            // why: 画像の挿入は、他の端末への反映を 1 秒待たせる理由がない。入力の連打ではないので、待たずに保存する
            if session.isOpen {
                autosave?.cancel()
                save(session)
            }
        }
    }

    /// 同期が元のメモの端末の版を衝突の複製にした。その版を読み込んだセッションの続きの入力を複製に保存し、選択も複製に移す。
    /// 通知より先に発行した保存は、保存の層が複製への保存にする
    func syncDidKeepBoth(original: NoteID, copy: NoteID) async {
        // why: 実行中の保存がセッションの版を進めた後に照合する。進める前の版では、複製になった版を見逃す
        await written()
        // why: 複製の版は複製になった端末の版なので、読み込んだ版はそのまま複製の版である。
        // 別の版を読み込んだセッションの下書きは複製の本文を知らないので、移さずに次の保存で別の複製にする
        guard let session = sessions[original], session.note == original,
              session.revision.map({ conflictCopyID(of: original, localRevision: $0) }) == copy else { return }
        move(session, from: original, to: copy)
    }

    func syncDidApply() async {
        let interval = Self.signposter.beginInterval("syncDidApply")
        defer { Self.signposter.endInterval("syncDidApply", interval) }
        await reload()
        didWrite()
        await reloadOutdatedSessions()
    }

    /// MCP の書き込みを書き込みの列で確定する。permitted は実行の直前に照合し、偽なら何も書き込まない。
    /// 本文が更新された場合は未保存の下書きを残し、次の保存で版を比較して複製にする
    func agentWrite(_ operation: AgentWrite, requestID: UUID,
                    permitted: @escaping @MainActor () -> Bool) async throws -> AgentWriteResult {
        let result = try await enqueue { [self] store in
            let target: (id: NoteID, base: RevisionID?)? = switch operation {
            case .setMetadata(let id, let base, _, _, _): (id, base)
            case .setStatus(let id, let base, _, _, _, _): (id, base)
            case .completeTodo(let id): (id, nil)
            default: nil
            }
            var priorRevision: RevisionID?
            if let target, target.base == nil {
                priorRevision = try? await store.note(target.id)?.revision
            }
            guard permitted() else { throw AgentWritePermissionDenied() }
            let result = try await store.perform(operation, requestID: requestID)
            // why: 本文が同じなので、画面のメタデータの変更と同じく下書きを残して保存の基準だけを進め、複製にしない。
            // 再送は記録済みの古い版を返すので、現在の版と一致する場合だけ進める。別の更新の版に進めると、下書きがその本文を置換する。
            // 確定済みの操作を失敗として応答しないよう、読み取りの失敗では進めないだけにする
            if let target, result.status == .saved, let expectedBase = target.base ?? priorRevision,
               let session = sessions[target.id], session.revision == expectedBase,
               let note = try? await store.note(target.id), note.revision == result.revision,
               // why: 基準版の取得と perform の間に同期が本文を置き換えた場合は下書きの基準を進めない
               note.body == session.body {
                didLoad(note, in: session)
            }
            return result
        }.value
        // why: 応答の前に、一覧の再取得、同期の送信待ちの登録、書き出しの予約を済ませる
        await written()
        await reloadOutdatedSessions()
        return result
    }

    /// 表示中で下書きの無いセッションのうち、保存の層の版と異なるものを読み直す
    private func reloadOutdatedSessions() async {
        for session in Array(sessions.values) {
            // note は保存中の書き込みの完了を待つ。保存中の入力は、保存が版を比較して複製にする
            guard let current = await note(session.note), current.revision != session.revision,
                  session.isOpen, session.draft == nil else { continue }
            session.reload?(session.generation)
        }
    }

    /// 一括取り込みの後に、一覧・書き出し・同期の送信待ちを更新する
    func refreshAfterImport() async {
        await sync?.registerPending()
        await reload()
        didWrite()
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
        perform(in: session) { [self] store in await commit(session, to: store) }
    }

    /// セッションの書き込みを書き込みの列に加える。完了まで、画面を閉じてもセッションを登録に残す
    private func perform(in session: EditSession, _ operation: @escaping @MainActor (NoteStore) async -> Void) {
        session.queuedWrites += 1
        enqueue { [self] store in
            await operation(store)
            session.queuedWrites -= 1
            retire(session)
        }
    }

    /// 表示中の画面も、下書きも、書き込みの列の書き込みも無いセッションを登録から外す
    private func retire(_ session: EditSession) {
        guard !session.isOpen, session.draft == nil, session.queuedWrites == 0,
              let key = sessions.first(where: { $0.value === session })?.key else { return }
        sessions[key] = nil
    }

    /// セッションの保存先と選択を複製に移す。複製の編集画面が同じセッションを使うように、登録のキーも移す
    private func move(_ session: EditSession, from original: NoteID, to copy: NoteID) {
        session.note = copy
        // why: 複製のセッションが既にあれば置換しない。置換すると、そのセッションの画面の入力を自動保存が保存しない
        if sessions[copy] == nil, sessions[original] === session {
            sessions[original] = nil
            sessions[copy] = session
        }
        if selection == original { selection = copy }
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
            session.revision = revision
            move(session, from: target, to: copy)
        case .forked(let copy):
            // 同じ編集画面の続きの入力も複製に保存し、利用者が自分の本文の続きを複製で編集できるようにする。
            // 複製を読めなければ版を nil にして、次の保存が複製を置換せずに別の複製にする
            session.revision = (await attempt { try await store.note(copy) } ?? nil)?.revision
            move(session, from: target, to: copy)
        }
        session.body = body
        session.failure = nil
        // 保存の間の入力は、次の保存まで下書きに残す
        if session.generation == generation { session.draft = nil }
    }

    private static let tooLarge = "本文が上限の大きさを超えているため、保存できません"

    private static func saveFailure(_ error: any Error) -> String {
        if case .bodyTooLarge? = error as? StoreError { return tooLarge }
        return "保存できません。\(error)"
    }

    // why: 自動保存、画面を離れるときの保存、削除が同じメモに続けて届くので、開始の順に 1 件ずつ書き込む
    @discardableResult
    private func enqueue<T>(_ operation: @escaping @MainActor (NoteStore) async throws -> T) -> Task<T, any Error> {
        let previous = writing
        let task = Task { () async throws -> T in
            await previous?.value
            return try await operation(store)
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
        guard let names = await attempt({ try await store.folders() }), generation == reloads else { return }
        // why: 検索で絞った結果にはリンク先が含まれないので、検索中だけ全件を読み直す
        let everything = query.isEmpty ? found : (await attempt({ try await store.notes() }) ?? found)
        guard generation == reloads else { return }
        notes = everything
        matchingNotes = found
        folders = names.filter { $0 != Note.todoFolder }
        todos = everything.filter { $0.folder == Note.todoFolder }.sorted {
            if $0.createdAt != $1.createdAt { return $0.createdAt > $1.createdAt }
            return $0.id.description < $1.id.description
        }
        linkTargets = Dictionary(everything.lazy.filter { $0.deletedAt == nil }.map { ($0.id, $0.body) }) { first, _ in first }
    }
}

struct AgentWritePermissionDenied: Error {}

private extension Body {
    var isDiscardable: Bool { attachmentIDs.isEmpty && title.isEmpty }
}

private extension NoteStore {
    // 同期が本文を置換しても消さないよう、確認と削除を同じ actor で行う。
    func discardIfEmpty(_ id: NoteID) throws -> Bool {
        guard let note = try note(id), note.deletedAt == nil, note.body.isDiscardable else { return false }
        try delete(id)
        return true
    }
}

/// 1 つのメモの編集の状態。Library がメモの ID ごとに 1 つ所有し、同じメモの編集画面はすべて同じセッションを使う
// why: 画面ごとに作ると、画面の開閉の通知と保存の完了の順序によって、下書きと読み込んだ版が別のセッションに分かれる
@MainActor @Observable
final class EditSession {
    /// 保存先。保存が下書きを衝突の複製にした後と、同期がこのセッションの版を衝突の複製にした後は複製
    fileprivate(set) var note: NoteID
    /// 読み込んだ版。保存のたびに保存した版に進める。読み込みの前は nil
    fileprivate(set) var revision: RevisionID?
    fileprivate(set) var agentFlag: String?
    fileprivate(set) var modifiedAt: Date?
    @ObservationIgnored var hasUncommittedInput: (() -> Bool)?
    fileprivate(set) var body: Body?
    /// 未保存の下書き。保存のコミットの成功まで保持する
    fileprivate(set) var draft: Body?
    fileprivate(set) var failure: String?
    /// 入力のたびに 1 増える。読み直しは、読み直しを決めた時点から変わっていない場合だけ表示を置換する
    fileprivate(set) var generation = 0
    /// 同期がこのメモの別の版を適用し、未保存の入力が無い場合に、その時点の入力の世代を渡して呼ぶ
    @ObservationIgnored var reload: ((_ generation: Int) -> Void)?
    @ObservationIgnored fileprivate var views = 0
    @ObservationIgnored fileprivate var queuedWrites = 0

    var shown: Body? { draft ?? body }
    var isOpen: Bool { views > 0 }

    fileprivate init(note: NoteID) {
        self.note = note
    }
}
