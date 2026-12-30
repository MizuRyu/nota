import Foundation
import NotaModel
import Observation
#if os(macOS)
import AppKit
typealias PlatformTextView = NSTextView
#else
import UIKit
typealias PlatformTextView = UITextView
#endif

/// クイックコマンドパレットの表示状態
struct QuickCommandMenuState: Equatable {
    var triggerRange: NSRange
    var query: String
    var commands: [QuickCommand]
    var selectedIndex: Int
}

/// 編集画面の text view の delegate。Mac と iPhone で同じ手順で読み込み、整形し、保存する
@MainActor
final class EditorController: NSObject {
    let library: Library
    let session: EditSession
    let settings: AppSettings?
    var onQuickCommandChange: ((QuickCommandMenuState?) -> Void)?
    var onImageClick: ((Data) -> Void)?
    private(set) var quickCommandState: QuickCommandMenuState? {
        didSet {
            if oldValue != quickCommandState {
                onQuickCommandChange?(quickCommandState)
            }
        }
    }
    private weak var textView: PlatformTextView?
    #if os(macOS)
    /// why: ウインドウの UndoManager は記録の対象を保持せず、メモを切り替えて閉じた画面の記録を残すので、
    /// 取り消しが解放済みの本文を呼び出す。記録を画面ごとに保持し、画面と同時に破棄する
    let textUndoManager = UndoManager()
    #endif
    private var seen: Set<NSTextAttachment> = []
    private var activeLines: NSRange?
    private var styling = false
    private var lastLength = 0
    /// X のポストの表示テキストを取得する。テストでスタブに差し替える
    var linkTitle: (XPost, URL) async -> String? = { post, url in await LinkText.oEmbedTitle(for: post, original: url) }

    private var startStyle: NoteStartStyle {
        settings?.startStyle ?? .title
    }

    private var indentSpaces: Int {
        settings?.tabIndentSpaces ?? 2
    }

    private var lineSpacing: EditorLineSpacing {
        settings?.editorLineSpacing ?? .standard
    }

    private var letterSpacing: EditorLetterSpacing {
        settings?.editorLetterSpacing ?? .normal
    }

    init(library: Library, session: EditSession, settings: AppSettings? = nil) {
        self.library = library
        self.session = session
        self.settings = settings
        super.init()
        // why: 同じメモの画面が 2 つある間は、後に作成した画面が表示を続けるので、その画面が同期の後に読み直す
        session.reload = { [weak self] generation in
            guard let self else { return }
            Task { await self.reload(since: generation) }
        }
    }

    /// 設定変更（開始スタイル等）の直後に装飾を再適用する
    func refreshDecoration() {
        guard let textView, !styling, !isComposing(textView) else { return }
        styling = true
        defer { styling = false }
        let storage = storage(of: textView)
        let selection = selection(in: textView)
        BodyText.update(storage) {
            BodyText.decorate($0, selection: selection, startStyle: startStyle, indentSpaces: indentSpaces,
                              lineSpacing: lineSpacing, letterSpacing: letterSpacing)
        }
        updateTypingAttributes(in: textView)
        #if os(macOS)
        textView.needsDisplay = true
        #else
        textView.setNeedsDisplay()
        textView.scrollRangeToVisible(textView.selectedRange)
        #endif
    }

    /// 他のメモへのリンクを開く。開けるメモがあれば true
    func openLink(_ url: URL) -> Bool {
        guard let id = NoteLink.noteID(from: url) else { return false }
        // why: 開けないメモ（削除済み・未同期）のリンクも true を返し、OS の URL 起動に渡さない
        if library.linkTargets[id] != nil { library.selection = id }
        return true
    }

    /// リンク先のタイトルが変わったとき、開いている本文のリンクの表示名を差し替える。
    /// 保存はしない。表示名は次の編集で本文と一緒に保存する
    private func refreshLinkTitles() {
        guard let textView, !styling, !isComposing(textView) else { return }
        let storage = storage(of: textView)
        var changes: [(range: NSRange, title: String)] = []
        storage.enumerateAttribute(.link, in: NSRange(location: 0, length: storage.length)) { value, range, _ in
            guard let url = value as? URL, NoteLink.noteID(from: url) != nil else { return }
            let shown = (storage.string as NSString).substring(with: range)
            let title = NoteLink.displayTitle(of: url, storedText: shown) { [library] in library.linkTargets[$0] }
            if title != shown { changes.append((range, title)) }
        }
        guard !changes.isEmpty else { return }
        replaceLinkTitles(changes, in: textView)
    }

    /// changes は位置の昇順で、重ならない。差し替えは入力ではないので、取り消しとやり直しも含めて保存しない
    private func replaceLinkTitles(_ changes: [(range: NSRange, title: String)], in textView: PlatformTextView) {
        let storage = storage(of: textView)
        styling = true
        defer { styling = false }
        var selected = currentSelection(in: textView)
        var restore: [(range: NSRange, title: String)] = []
        var delta = 0
        storage.beginEditing()
        for change in changes {
            let range = NSRange(location: change.range.location + delta, length: change.range.length)
            let shown = (storage.string as NSString).substring(with: range)
            let attributes = storage.attributes(at: range.location, effectiveRange: nil)
            storage.replaceCharacters(in: range, with: NSAttributedString(string: change.title, attributes: attributes))
            let length = change.title.utf16.count
            let start = moved(selected.location, replacing: range, withLength: length)
            selected = NSRange(location: start, length: moved(NSMaxRange(selected), replacing: range, withLength: length) - start)
            restore.append((NSRange(location: range.location, length: length), shown))
            delta += length - range.length
        }
        storage.endEditing()
        // why: 差し替えで縮んだ長さを基準にしないと、続けて貼った Markdown リンクを入力の増加と見なさない
        lastLength = storage.length
        textView.selectedRange = selected
        #if os(macOS)
        // why: NSTextView の記録を通すと、取り消しとやり直しが通常の編集として保存する。
        // 記録を通さずに置換するだけでは、記録の範囲が本文とずれ、取り消しが入力と別の文字を消す
        textView.undoManager?.registerUndo(withTarget: self) { [weak textView] controller in
            guard let textView else { return }
            controller.replaceLinkTitles(restore, in: textView)
        }
        #endif
    }

    /// 置換より後の位置は同じ文字へ、置換の中の位置は置換後の文字列の中へ動かす
    private func moved(_ position: Int, replacing range: NSRange, withLength length: Int) -> Int {
        position >= NSMaxRange(range) ? position + length - range.length : min(position, range.location + length)
    }

    private func observeLinkTargets() {
        withObservationTracking {
            _ = library.linkTargets
        } onChange: { [weak self] in
            Task { @MainActor in
                guard let self else { return }
                self.refreshLinkTitles()
                self.observeLinkTargets()
            }
        }
    }

    /// 最初の表示で呼ぶ。セッションの下書きか本文を表示する
    func load(into textView: PlatformTextView) async {
        self.textView = textView
        observeLinkTargets()
        session.hasUncommittedInput = { [weak self, weak textView] in
            guard let self, let textView else { return false }
            return self.isComposing(textView)
        }
        guard let body = await library.content(of: session) else { return }
        let contents = await contents(of: body)
        // why: 添付の読み込みの間に読み直しがセッションの版を進めた場合は、その版の本文を表示する
        show(session.shown ?? body, contents, in: textView)
        textView.isEditable = true
        guard body.runs.isEmpty else { return }
        #if os(macOS)
        textView.window?.makeFirstResponder(textView)
        #else
        textView.becomeFirstResponder()
        #endif
    }

    /// generation は Library が読み直しを予約した時点の入力の世代
    func reload(since generation: Int) async {
        guard let note = await library.note(session.note) else { return }
        let contents = await contents(of: note.body)
        // why: 読み直しを決めた後の入力と変換中の文字列を消去しない。読み直さなければ、次の保存が読み込んだ版を比較して複製にする
        guard session.isOpen, session.note == note.id, session.generation == generation else { return }
        if let textView {
            guard !isComposing(textView) else { return }
            show(note.body, contents, in: textView)
        }
        library.didLoad(note, in: session)
    }

    func didEdit(_ textView: PlatformTextView) {
        // 変換中の日本語の文字列は確定していないので、整形も保存もしない。属性の変更は変換を中断させる
        guard !styling else { return }
        if isComposing(textView) {
            quickCommandState = nil
            return
        }
        styling = true
        defer { styling = false }
        let storage = storage(of: textView)
        // why: 取り消しや削除で再び `[別名](URL)` の形になった文字列を、ユーザーの意図に反して変換し直さない
        let undoing = textView.undoManager.map { $0.isUndoing || $0.isRedoing } ?? false
        if storage.length > lastLength, !undoing { convertMarkdownLink(in: storage, textView: textView) }
        // why: 変換で縮んだ後の長さを基準にする。変換前の長さが残ると、続けて貼った短いリンクを増加と見なさない
        lastLength = storage.length
        let selection = selection(in: textView)
        activeLines = BodyText.selectedLines(in: storage.string as NSString, selection: selection)
        BodyText.update(storage) {
            BodyText.normalize($0, selection: selection, startStyle: startStyle, indentSpaces: indentSpaces,
                               lineSpacing: lineSpacing, letterSpacing: letterSpacing)
        }
        updateTypingAttributes(in: textView)
        #if os(macOS)
        textView.needsDisplay = true
        #else
        textView.setNeedsDisplay()
        textView.scrollRangeToVisible(textView.selectedRange)
        #endif
        importPastedImages(in: textView)
        library.edit(BodyText.body(from: storage), in: session)
        updateQuickCommandState(in: textView)
    }

    // why: 名前の付いたリンクの直後に入力した文字が、リンクの一部にならないようにする
    func didChangeSelection(_ textView: PlatformTextView) {
        guard !styling, !isComposing(textView) else { return }
        styling = true
        defer { styling = false }
        let storage = storage(of: textView)
        let selection = selection(in: textView)
        let lines = BodyText.selectedLines(in: storage.string as NSString, selection: selection)
        if lines != activeLines {
            activeLines = lines
            BodyText.update(storage) {
                BodyText.decorate($0, selection: selection, startStyle: startStyle, indentSpaces: indentSpaces,
                                  lineSpacing: lineSpacing, letterSpacing: letterSpacing)
            }
            #if os(macOS)
            textView.needsDisplay = true
            #else
            textView.setNeedsDisplay()
            #endif
        }
        updateTypingAttributes(in: textView)
        updateQuickCommandState(in: textView)
    }

    // MARK: - リスト・引用の編集操作

    func handleReturn(in textView: PlatformTextView) -> Bool {
        guard !isComposing(textView) else { return false }
        if quickCommandState != nil {
            return confirmQuickCommand()
        }
        let storage = storage(of: textView)
        let current = currentSelection(in: textView)
        guard let edit = BodyText.handleReturn(in: storage.string as NSString, selection: current) else { return false }
        applyEdit(edit, to: textView)
        return true
    }

    func handleTab(in textView: PlatformTextView, shift: Bool) -> Bool {
        guard !isComposing(textView) else { return false }
        if quickCommandState != nil {
            return confirmQuickCommand()
        }
        let storage = storage(of: textView)
        let current = currentSelection(in: textView)
        guard let edit = BodyText.handleTab(in: storage.string as NSString, selection: current, shift: shift, indentSpaces: indentSpaces) else { return false }
        applyEdit(edit, to: textView)
        return true
    }

    func handleCheckboxClick(at characterIndex: Int, in textView: PlatformTextView) -> Bool {
        guard !isComposing(textView) else { return false }
        let storage = storage(of: textView)
        guard let edit = BodyText.toggleCheckbox(at: characterIndex, in: storage.string as NSString) else { return false }
        applyEdit(edit, to: textView)
        return true
    }

    func handleImageClick(at characterIndex: Int, in textView: PlatformTextView) -> Bool {
        guard !isComposing(textView) else { return false }
        let storage = storage(of: textView)
        guard characterIndex >= 0, characterIndex < storage.length,
              let attachment = storage.attribute(.attachment, at: characterIndex, effectiveRange: nil) as? ImageAttachment else {
            return false
        }
        let data = attachment.contents ?? library.attachmentFile(attachment.attachmentID).flatMap { try? Data(contentsOf: $0) }
        guard let data, !data.isEmpty else { return false }
        onImageClick?(data)
        return true
    }

    // MARK: - 選択範囲の書式

    /// 本文を編集するショートカットと、選択時のツールバーの操作。編集できないときは false
    @discardableResult
    func perform(_ action: AppShortcutAction) -> Bool {
        guard let textView, textView.isEditable, !isComposing(textView) else { return false }
        let string = storage(of: textView).string as NSString
        let selection = currentSelection(in: textView)
        func inline(_ style: BodyText.InlineStyle) -> BodyText.TextEditResult {
            // リンクの途中に記号を入れると、リンクが 2 つに分かれる
            BodyText.toggleInlineStyle(style, in: string, selection: expandedToLinks(selection, in: textView))
        }
        func line(_ prefix: String, removal: String = "") -> BodyText.TextEditResult {
            BodyText.toggleLinePrefix(prefix, removal: removal, in: string, selection: selection)
        }
        let edit: BodyText.TextEditResult
        switch action {
        case .bold: edit = inline(.bold)
        case .strikethrough: edit = inline(.strikethrough)
        case .inlineCode: edit = inline(.code)
        case .heading1: edit = line("# ")
        case .heading2: edit = line("## ")
        case .heading3: edit = line("### ")
        case .checklist: edit = line("- [ ] ")
        case .toggleDone: edit = line("- [x] ", removal: "- [ ] ")
        case .bulletList: edit = line("- ")
        case .orderedList: edit = line("1. ")
        case .quote: edit = line("> ")
        case .extractSelection:
            guard canExtractSelection(in: textView) else { return false }
            Task { await extractSelection() }
            return true
        case .newNote, .searchNotes, .toggleSidebar, .togglePin, .quickCommand, .backToTodos, .label1, .label2, .label3, .clearLabel:
            return false
        }
        if !edit.patches.isEmpty { applyEdit(edit, to: textView) }
        return true
    }

    // MARK: - リンク

    /// 貼り付けた文字列が X のポスト URL なら、名前付きリンクとして挿入して true を返す。
    /// 続けて oEmbed の取得を始め、取得できたときだけ表示テキストを差し替える
    func pasteLink(_ string: String, in textView: PlatformTextView) -> Bool {
        guard !isComposing(textView) else { return false }
        let trimmed = string.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.contains(where: \.isWhitespace), let url = URL(string: trimmed), let post = XPost(url) else { return false }
        let title = post.defaultTitle
        let linked = BodyText.linkString(text: title, url: url)
        let range = currentSelection(in: textView)
        replace(range, with: linked, selection: NSRange(location: range.location + linked.length, length: 0), in: textView)
        let fetch = linkTitle
        Task { [weak self] in
            guard let fetched = await fetch(post, url) else { return }
            self?.retitleLink(from: title, to: fetched, url: url)
        }
        return true
    }

    /// 取得の間にユーザーが編集・削除したリンクは、元の文字列のままのときだけ差し替える
    private func retitleLink(from old: String, to new: String, url: URL) {
        guard let textView, !isComposing(textView) else { return }
        var found: NSRange?
        let storage = storage(of: textView)
        storage.enumerateAttribute(.link, in: NSRange(location: 0, length: storage.length)) { value, range, stop in
            if found == nil, (value as? URL) == url, (storage.string as NSString).substring(with: range) == old {
                found = range
                stop.pointee = true
            }
        }
        guard let found else { return }
        setLinkTitle(new, at: found, in: textView)
    }

    /// 位置にあるリンクの範囲・表示テキスト・URL
    func linkTarget(at index: Int, in textView: PlatformTextView) -> (range: NSRange, text: String, url: URL)? {
        let storage = storage(of: textView)
        guard index >= 0, index < storage.length else { return nil }
        var range = NSRange(location: 0, length: 0)
        guard let url = storage.attribute(.link, at: index, longestEffectiveRange: &range,
                                          in: NSRange(location: 0, length: storage.length)) as? URL else { return nil }
        return (range, (storage.string as NSString).substring(with: range), url)
    }

    /// リンクの表示テキスト（別名）を変える。空にした場合は URL 文字列になる
    func setLinkTitle(_ title: String, at range: NSRange, in textView: PlatformTextView) {
        guard !isComposing(textView), let target = linkTarget(at: range.location, in: textView), target.range == range else { return }
        let linked = BodyText.linkString(text: title.trimmingCharacters(in: .whitespacesAndNewlines), url: target.url)
        let selection = shifted(currentSelection(in: textView), replacing: range, withLength: linked.length)
        replace(range, with: linked, selection: selection, in: textView)
    }

    /// カーソル直前の `[別名](URL)` を `.link(text:url:)` の表示に置き換える。貼り付けも入力もここを通る
    private func convertMarkdownLink(in storage: NSTextStorage, textView: PlatformTextView) {
        let caret = currentSelection(in: textView)
        let string = storage.string as NSString
        guard caret.length == 0, caret.location > 0, caret.location <= string.length,
              string.character(at: caret.location - 1) == 0x29 else { return } // ")"
        let lineStart = string.lineRange(for: NSRange(location: caret.location - 1, length: 0)).location
        let line = string.substring(with: NSRange(location: lineStart, length: caret.location - lineStart))
        guard let open = line.range(of: "[", options: .backwards),
              let link = LinkText.markdownLink(String(line[open.lowerBound...])) else { return }
        let start = lineStart + (String(line[..<open.lowerBound]) as NSString).length
        let linked = BodyText.linkString(text: link.text, url: link.url)
        #if os(macOS)
        // why: 取り消しの記録を通さずに置換すると、記録の範囲が本文とずれ、取り消しとやり直しが例外で失敗する。
        // 閉じ括弧の打鍵がまとめ中の入力の記録に入る前に変換を記録してもずれるので、入力の記録を確定してから置換する
        textView.breakUndoCoalescing()
        #endif
        replace(NSRange(location: start, length: caret.location - start), with: linked,
                selection: NSRange(location: start + linked.length, length: 0), in: textView)
    }

    private func shifted(_ selection: NSRange, replacing range: NSRange, withLength length: Int) -> NSRange {
        if selection.location >= NSMaxRange(range) {
            return NSRange(location: selection.location + length - range.length, length: selection.length)
        }
        if NSMaxRange(selection) <= range.location { return selection }
        return NSRange(location: range.location + length, length: 0)
    }

    private func replace(_ range: NSRange, with string: NSAttributedString, selection: NSRange, in textView: PlatformTextView) {
        let storage = storage(of: textView)
        guard NSMaxRange(range) <= storage.length else { return }
        #if os(macOS)
        guard textView.shouldChangeText(in: range, replacementString: string.string) else { return }
        storage.replaceCharacters(in: range, with: string)
        textView.setSelectedRange(selection)
        textView.didChangeText()
        #else
        storage.replaceCharacters(in: range, with: string)
        textView.selectedRange = selection
        didEdit(textView)
        #endif
    }

    private func setSelection(_ range: NSRange, in textView: PlatformTextView) {
        #if os(macOS)
        textView.setSelectedRange(range)
        #else
        textView.selectedRange = range
        #endif
    }

    // MARK: - クイックコマンド

    func openQuickCommandPalette() {
        guard let textView, !isComposing(textView) else { return }
        let commands = availableCommands(in: textView, settings?.quickCommands ?? QuickCommand.defaults)
        guard !commands.isEmpty else { return }
        let current = currentSelection(in: textView)
        quickCommandState = QuickCommandMenuState(
            triggerRange: NSRange(location: current.location, length: 0),
            query: "",
            commands: commands,
            selectedIndex: 0
        )
    }

    func moveQuickCommandSelection(delta: Int) -> Bool {
        if let textView, isComposing(textView) { return false }
        guard var state = quickCommandState, !state.commands.isEmpty else { return false }
        let count = state.commands.count
        state.selectedIndex = (state.selectedIndex + delta % count + count) % count
        quickCommandState = state
        return true
    }

    func dismissQuickCommand() -> Bool {
        guard quickCommandState != nil else { return false }
        quickCommandState = nil
        return true
    }

    @discardableResult
    func confirmQuickCommand(at index: Int? = nil) -> Bool {
        guard let textView, !isComposing(textView), let state = quickCommandState else {
            quickCommandState = nil
            return false
        }
        let targetIndex = index ?? state.selectedIndex
        guard state.commands.indices.contains(targetIndex) else {
            quickCommandState = nil
            return false
        }
        let command = state.commands[targetIndex]
        quickCommandState = nil
        if command.action == .extractSelection {
            Task { await extractSelection() }
            return true
        }
        let storage = storage(of: textView)
        guard NSMaxRange(state.triggerRange) <= storage.length else { return false }
        let edit = BodyText.applyQuickCommand(command, in: storage.string as NSString, triggerRange: state.triggerRange)
        if !edit.patches.isEmpty {
            applyEdit(edit, to: textView)
        }
        executeMetadataAction(command.action)
        return true
    }

    private func executeMetadataAction(_ action: QuickCommandAction) {
        let noteID = session.note
        switch action {
        case .setLabel(let slot):
            let labels = settings?.automationLabels ?? AutomationLabel.presets
            guard labels.indices.contains(slot) else { return }
            let targetID = labels[slot].id
            let currentFlag = library.notes.first(where: { $0.id == noteID })?.agentFlag ?? session.agentFlag
            let nextFlag: String? = (currentFlag == targetID) ? nil : targetID
            library.updateMetadata(for: noteID, agentFlag: .some(nextFlag))
        case .clearLabel:
            library.updateMetadata(for: noteID, agentFlag: .some(nil))
        case .togglePin:
            Task {
                if let note = await library.note(noteID) {
                    library.updateMetadata(for: noteID, isPinned: !note.isPinned)
                }
            }
        case .insertText, .linePrefix, .toggleDone, .extractSelection:
            break
        }
    }

    // MARK: - 選択範囲の切り出し

    /// 切り出しは、空白だけでない選択があるときだけ候補に出す
    private func availableCommands(in textView: PlatformTextView, _ commands: [QuickCommand]) -> [QuickCommand] {
        canExtractSelection(in: textView) ? commands : commands.filter { $0.action != .extractSelection }
    }

    func canExtractSelection(in textView: PlatformTextView) -> Bool {
        guard !isComposing(textView) else { return false }
        let range = currentSelection(in: textView)
        guard range.length > 0, NSMaxRange(range) <= storage(of: textView).length else { return false }
        let found = extraction(of: range, in: textView)
        return !found.body.isBlank(range: found.display)
    }

    /// 非空の選択に `;` を打つと選択が置換されるので、置換させずにパレットを開く。選択は保持する。
    /// 切り出せない選択（空白だけ）と通常の `;` は、そのまま入力する
    func interceptsTrigger(replacing range: NSRange, with text: String, in textView: PlatformTextView) -> Bool {
        guard text == (settings?.commandTrigger ?? ";"), range.length > 0,
              range == currentSelection(in: textView), canExtractSelection(in: textView) else { return false }
        openQuickCommandPalette()
        return true
    }

    /// 端がリンクの内側なら、リンク全体まで広げる。リンクは原子的で、`Body.extract` も全体を切り出すので、範囲もそろえる
    private func extraction(of range: NSRange, in textView: PlatformTextView) -> (range: NSRange, body: Body, display: Range<Int>) {
        let storage = storage(of: textView)
        let expanded = expandedToLinks(range, in: textView)
        return (expanded, BodyText.body(from: storage), BodyText.displayRange(of: expanded, in: storage))
    }

    private func expandedToLinks(_ range: NSRange, in textView: PlatformTextView) -> NSRange {
        guard range.length > 0 else { return range }
        let storage = storage(of: textView)
        var expanded = range
        let whole = NSRange(location: 0, length: storage.length)
        for index in [range.location, NSMaxRange(range) - 1] where index >= 0 && index < storage.length {
            var found = NSRange()
            if storage.attribute(.link, at: index, longestEffectiveRange: &found, in: whole) != nil {
                expanded = NSUnionRange(expanded, found)
            }
        }
        return expanded
    }

    /// 選択範囲を新規メモへ移し、元の場所にそのメモへのリンクを残す。
    /// 子メモの保存の完了後に、親の本文を `shouldChangeText` を通す 1 回の編集で置換する。
    /// 保存の間に選択範囲の文字が変わったときは、親を変えない（子メモは残る）
    func extractSelection() async {
        guard let textView, canExtractSelection(in: textView) else { return }
        let storage = storage(of: textView)
        let (range, body, display) = extraction(of: currentSelection(in: textView), in: textView)
        let selected = storage.attributedSubstring(from: range)
        let extracted = body.extract(range: display).extracted
        let title = String(extracted.title.prefix(NoteLink.maxTitleLength))
        let child: NoteID
        do {
            child = try await library.newChildNote(of: session.note, body: extracted)
        } catch {
            library.failure = String(describing: error)
            return
        }
        guard !isComposing(textView), NSMaxRange(range) <= storage.length,
              storage.attributedSubstring(from: range).isEqual(to: selected) else { return }
        let link = BodyText.noteLink(to: child, title: title.isEmpty ? "新規メモ" : title)
        replace(range, with: link, in: textView)
    }

    private func replace(_ range: NSRange, with text: NSAttributedString, in textView: PlatformTextView) {
        let storage = storage(of: textView)
        #if os(macOS)
        guard textView.shouldChangeText(in: range, replacementString: text.string) else { return }
        storage.replaceCharacters(in: range, with: text)
        textView.setSelectedRange(NSRange(location: range.location + text.length, length: 0))
        textView.didChangeText()
        #else
        storage.replaceCharacters(in: range, with: text)
        textView.selectedRange = NSRange(location: range.location + text.length, length: 0)
        didEdit(textView)
        #endif
    }

    private func updateQuickCommandState(in textView: PlatformTextView) {
        guard let selection = selection(in: textView) else {
            quickCommandState = nil
            return
        }
        let trigger = settings?.commandTrigger ?? ";"
        let storage = storage(of: textView)
        guard let detected = BodyText.activeQuickCommandQuery(in: storage.string as NSString, selection: selection, trigger: trigger) else {
            // ショートカット（⌘K 等）で直接開いた場合はカーソル位置が変わらない限り維持する
            if let existing = quickCommandState, existing.triggerRange.length == 0,
               existing.triggerRange.location == selection.location {
                return
            }
            quickCommandState = nil
            return
        }
        let allCommands = availableCommands(in: textView, settings?.quickCommands ?? QuickCommand.defaults)
        let labels = settings?.automationLabels ?? AutomationLabel.presets
        let filtered = allCommands.filter { $0.matches(detected.query, labels: labels) }
        guard !filtered.isEmpty else {
            quickCommandState = nil
            return
        }
        let preservedIndex = min(quickCommandState?.selectedIndex ?? 0, filtered.count - 1)
        quickCommandState = QuickCommandMenuState(
            triggerRange: detected.triggerRange,
            query: detected.query,
            commands: filtered,
            selectedIndex: preservedIndex
        )
    }

    private func applyEdit(_ edit: BodyText.TextEditResult, to textView: PlatformTextView) {
        let ordered = edit.patches.sorted { $0.range.location > $1.range.location }
        #if os(macOS)
        let ranges = ordered.map { NSValue(range: $0.range) }
        let strings = ordered.map(\.text)
        guard textView.shouldChangeText(inRanges: ranges, replacementStrings: strings),
              let storage = textView.textStorage else { return }
        storage.beginEditing()
        for patch in ordered where NSMaxRange(patch.range) <= storage.length {
            // why: 文字列だけで置換すると直前の文字の属性を引き継ぎ、リンクの直後の記号がリンクの一部になる
            storage.replaceCharacters(in: patch.range, with: NSAttributedString(string: patch.text, attributes: BodyText.baseAttributes))
        }
        storage.endEditing()
        let start = min(edit.newSelection.location, storage.length)
        textView.setSelectedRange(NSRange(location: start, length: min(edit.newSelection.length, storage.length - start)))
        textView.didChangeText()
        #else
        for patch in ordered where NSMaxRange(patch.range) <= textView.textStorage.length {
            if let start = textView.position(from: textView.beginningOfDocument, offset: patch.range.location),
               let end = textView.position(from: start, offset: patch.range.length),
               let uiRange = textView.textRange(from: start, to: end) {
                textView.replace(uiRange, withText: patch.text)
            } else {
                textView.textStorage.replaceCharacters(in: patch.range, with: patch.text)
            }
        }
        let start = min(edit.newSelection.location, textView.textStorage.length)
        textView.selectedRange = NSRange(location: start, length: min(edit.newSelection.length, textView.textStorage.length - start))
        didEdit(textView)
        #endif
    }

    private func updateTypingAttributes(in textView: PlatformTextView) {
        let storage = storage(of: textView)
        textView.typingAttributes = BodyText.typingAttributes(
            in: storage.string as NSString,
            selection: currentSelection(in: textView),
            startStyle: startStyle,
            indentSpaces: indentSpaces,
            lineSpacing: lineSpacing,
            letterSpacing: letterSpacing
        )
    }

    private func currentSelection(in textView: PlatformTextView) -> NSRange {
        #if os(macOS)
        textView.selectedRange()
        #else
        textView.selectedRange
        #endif
    }

    private func selection(in textView: PlatformTextView) -> NSRange? {
        #if os(macOS)
        textView.window?.firstResponder === textView ? textView.selectedRange() : nil
        #else
        textView.isFirstResponder ? textView.selectedRange : nil
        #endif
    }

    #if os(iOS)
    func insertPickedImage(_ data: Data, typeIdentifier: String) throws {
        guard let textView, textView.isEditable else { throw CocoaError(.userCancelled) }
        textView.unmarkText()
        library.importAttachment(data, typeIdentifier: typeIdentifier, in: session) { attachment, content in
            let storage = textView.textStorage
            textView.unmarkText()
            // 非同期取り込み中の入力も残す。選択範囲は消さず、現在のカーソル位置に挿入する。
            let position = min(textView.selectedRange.location, storage.length)
            let image = ImageAttachment(id: attachment.id, content: content)
            let inserted = NSMutableAttributedString(attachment: image)
            inserted.append(NSAttributedString(string: "\n", attributes: BodyText.baseAttributes))
            storage.insert(inserted, at: position)
            textView.selectedRange = NSRange(location: position + inserted.length, length: 0)
            self.updateTypingAttributes(in: textView)
            return BodyText.body(from: storage)
        }
    }
    #endif

    private func importPastedImages(in textView: PlatformTextView) {
        let storage = storage(of: textView)
        storage.enumerateAttribute(.attachment, in: NSRange(location: 0, length: storage.length)) { value, _, _ in
            guard let pasted = value as? NSTextAttachment, !(pasted is ImageAttachment),
                  seen.insert(pasted).inserted else { return }
            let interval = Library.signposter.beginInterval("importable")
            let importable = BodyText.importable(pasted)
            Library.signposter.endInterval("importable", interval)
            guard let content = importable else { return }
            // why: 取り込みの完了より先に画面を閉じても、この画面の本文に挿入してセッションの下書きにする。
            // 開き直した画面は、取り込みの完了を待ってから下書きを表示する
            library.importAttachment(content.data, typeIdentifier: content.typeIdentifier, in: session) { [self] attachment, content in
                guard let range = range(of: pasted, in: storage) else { return nil }
                guard !isComposing(textView) else {
                    seen.remove(pasted)
                    return nil
                }
                storage.addAttribute(.attachment, value: ImageAttachment(id: attachment.id, content: content), range: range)
                #if os(macOS)
                textView.layoutManager?.invalidateLayout(forCharacterRange: range, actualCharacterRange: nil)
                textView.needsDisplay = true
                #else
                textView.layoutManager.invalidateLayout(forCharacterRange: range, actualCharacterRange: nil)
                textView.setNeedsDisplay()
                #endif
                return BodyText.body(from: storage)
            }
        }
    }

    private func show(_ body: Body, _ contents: [AttachmentID: (data: Data, typeIdentifier: String)],
                      in textView: PlatformTextView) {
        styling = true
        defer { lastLength = storage(of: textView).length }
        storage(of: textView).setAttributedString(BodyText.attributedString(for: body, startStyle: startStyle, indentSpaces: indentSpaces,
                                                                            lineSpacing: lineSpacing, letterSpacing: letterSpacing,
                                                                            linkTarget: { [library] in library.linkTargets[$0] }) { contents[$0] })
        styling = false
        activeLines = nil
        didChangeSelection(textView)
    }

    private func contents(of body: Body) async -> [AttachmentID: (data: Data, typeIdentifier: String)] {
        var contents: [AttachmentID: (data: Data, typeIdentifier: String)] = [:]
        for attachmentID in body.attachmentIDs {
            guard let attachment = await library.attachment(attachmentID),
                  let file = library.attachmentFile(attachmentID),
                  let data = try? Data(contentsOf: file) else { continue }
            contents[attachmentID] = (data, attachment.typeIdentifier)
        }
        return contents
    }

    private func range(of attachment: NSTextAttachment, in storage: NSTextStorage) -> NSRange? {
        var found: NSRange?
        storage.enumerateAttribute(.attachment, in: NSRange(location: 0, length: storage.length)) { value, range, stop in
            if (value as AnyObject?) === attachment {
                found = range
                stop.pointee = true
            }
        }
        return found
    }

    private func storage(of textView: PlatformTextView) -> NSTextStorage {
        #if os(macOS)
        // why: NSTextView の初期化は常に text storage を作成するので、強制の展開は失敗しない
        textView.textStorage!
        #else
        textView.textStorage
        #endif
    }

    private func isComposing(_ textView: PlatformTextView) -> Bool {
        #if os(macOS)
        textView.hasMarkedText()
        #else
        textView.markedTextRange != nil
        #endif
    }
}
