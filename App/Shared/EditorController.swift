import Foundation
import NotaModel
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
        storage.beginEditing()
        BodyText.decorate(storage, selection: selection, startStyle: startStyle, indentSpaces: indentSpaces,
                          lineSpacing: lineSpacing, letterSpacing: letterSpacing)
        storage.endEditing()
        updateTypingAttributes(in: textView)
        #if os(macOS)
        textView.needsDisplay = true
        #else
        textView.setNeedsDisplay()
        textView.scrollRangeToVisible(textView.selectedRange)
        #endif
    }

    /// 最初の表示で呼ぶ。セッションの下書きか本文を表示する
    func load(into textView: PlatformTextView) async {
        self.textView = textView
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
        let grew = storage.length > lastLength
        lastLength = storage.length
        if grew { convertMarkdownLink(in: storage, textView: textView) }
        let selection = selection(in: textView)
        activeLines = BodyText.selectedLines(in: storage.string as NSString, selection: selection)
        storage.beginEditing()
        BodyText.normalize(storage, selection: selection, startStyle: startStyle, indentSpaces: indentSpaces,
                           lineSpacing: lineSpacing, letterSpacing: letterSpacing)
        storage.endEditing()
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
            storage.beginEditing()
            BodyText.decorate(storage, selection: selection, startStyle: startStyle, indentSpaces: indentSpaces,
                              lineSpacing: lineSpacing, letterSpacing: letterSpacing)
            storage.endEditing()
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
        storage.replaceCharacters(in: NSRange(location: start, length: caret.location - start), with: linked)
        setSelection(NSRange(location: start + linked.length, length: 0), in: textView)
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
        let commands = settings?.quickCommands ?? QuickCommand.defaults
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
        case .insertText, .linePrefix, .toggleDone:
            break
        }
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
        let allCommands = settings?.quickCommands ?? QuickCommand.defaults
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
            storage.replaceCharacters(in: patch.range, with: patch.text)
        }
        storage.endEditing()
        let clampedLoc = min(edit.newSelection.location, storage.length)
        textView.setSelectedRange(NSRange(location: clampedLoc, length: 0))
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
        let clampedLoc = min(edit.newSelection.location, textView.textStorage.length)
        textView.selectedRange = NSRange(location: clampedLoc, length: 0)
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
                                                                            lineSpacing: lineSpacing, letterSpacing: letterSpacing) { contents[$0] })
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
