import Foundation
import NotaModel
#if os(macOS)
import AppKit
typealias PlatformTextView = NSTextView
#else
import UIKit
typealias PlatformTextView = UITextView
#endif

/// 編集画面の text view の delegate。Mac と iPhone で同じ手順で読み込み、整形し、保存する
@MainActor
final class EditorController: NSObject {
    let library: Library
    let session: EditSession
    private weak var textView: PlatformTextView?
    private var seen: Set<NSTextAttachment> = []
    private var activeLines: NSRange?
    private var styling = false

    init(library: Library, session: EditSession) {
        self.library = library
        self.session = session
        super.init()
        // why: 同じメモの画面が 2 つある間は、後に作成した画面が表示を続けるので、その画面が同期の後に読み直す
        session.reload = { [weak self] generation in
            guard let self else { return }
            Task { await self.reload(since: generation) }
        }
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
        guard !styling, !isComposing(textView) else { return }
        styling = true
        defer { styling = false }
        let storage = storage(of: textView)
        let selection = selection(in: textView)
        activeLines = BodyText.selectedLines(in: storage.string as NSString, selection: selection)
        storage.beginEditing()
        BodyText.normalize(storage, selection: selection)
        storage.endEditing()
        importPastedImages(in: textView)
        library.edit(BodyText.body(from: storage), in: session)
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
            BodyText.decorate(storage, selection: selection)
            storage.endEditing()
        }
        textView.typingAttributes = BodyText.baseAttributes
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
        library.importAttachment(data, typeIdentifier: typeIdentifier, in: session) { attachment in
            let storage = textView.textStorage
            textView.unmarkText()
            // 非同期取り込み中の入力も残す。選択範囲は消さず、現在のカーソル位置に挿入する。
            let position = min(textView.selectedRange.location, storage.length)
            let image = ImageAttachment(id: attachment.id, content: (data, typeIdentifier))
            storage.insert(NSAttributedString(attachment: image), at: position)
            textView.selectedRange = NSRange(location: position + 1, length: 0)
            textView.typingAttributes = BodyText.baseAttributes
            return BodyText.body(from: storage)
        }
    }
    #endif

    private func importPastedImages(in textView: PlatformTextView) {
        let storage = storage(of: textView)
        storage.enumerateAttribute(.attachment, in: NSRange(location: 0, length: storage.length)) { value, _, _ in
            guard let pasted = value as? NSTextAttachment, !(pasted is ImageAttachment),
                  seen.insert(pasted).inserted, let content = BodyText.importable(pasted) else { return }
            // why: 取り込みの完了より先に画面を閉じても、この画面の本文に挿入してセッションの下書きにする。
            // 開き直した画面は、取り込みの完了を待ってから下書きを表示する
            library.importAttachment(content.data, typeIdentifier: content.typeIdentifier, in: session) { [self] attachment in
                guard let range = range(of: pasted, in: storage) else { return nil }
                guard !isComposing(textView) else {
                    seen.remove(pasted)
                    return nil
                }
                storage.addAttribute(.attachment, value: ImageAttachment(id: attachment.id, content: content), range: range)
                return BodyText.body(from: storage)
            }
        }
    }

    private func show(_ body: Body, _ contents: [AttachmentID: (data: Data, typeIdentifier: String)],
                      in textView: PlatformTextView) {
        styling = true
        storage(of: textView).setAttributedString(BodyText.attributedString(for: body) { contents[$0] })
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
