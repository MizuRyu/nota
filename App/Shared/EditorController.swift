import Foundation
import SchedaModel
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
    private var seen: Set<NSTextAttachment> = []

    init(library: Library, session: EditSession) {
        self.library = library
        self.session = session
    }

    /// 最初の表示で呼ぶ
    func load(into textView: PlatformTextView) async {
        await load(into: textView, since: session.generation)
    }

    /// generation は読み込みを決めた時点の入力の世代。同期の後の読み直しには、Library が予約した時点の世代を渡す
    func load(into textView: PlatformTextView, since generation: Int) async {
        let storage = storage(of: textView)
        guard let note = await library.note(session.note) else { return }
        // 閉じた画面が保存できなかった下書きを引き継いだセッションは、下書きを表示する
        let body = session.draft ?? note.body
        var contents: [AttachmentID: (data: Data, typeIdentifier: String)] = [:]
        for attachmentID in body.attachmentIDs {
            guard let attachment = await library.attachment(attachmentID),
                  let file = library.attachmentFile(attachmentID),
                  let data = try? Data(contentsOf: file) else { continue }
            contents[attachmentID] = (data, attachment.typeIdentifier)
        }
        // why: 閉じた画面の読み込みの結果は捨てる。読み込みを決めた後の入力と変換中の文字列を消去しない。
        // 読み直さなければ、次の保存が読み込んだ版を比較して複製にする
        guard session.isOpen, session.generation == generation, !isComposing(textView) else { return }
        storage.setAttributedString(BodyText.attributedString(for: body) { contents[$0] })
        textView.typingAttributes = BodyText.baseAttributes
        textView.isEditable = true
        library.didLoad(note, in: session) { [weak self, weak textView] generation in
            guard let self, let textView else { return }
            Task { await self.load(into: textView, since: generation) }
        }
        guard body.runs.isEmpty else { return }
        #if os(macOS)
        textView.window?.makeFirstResponder(textView)
        #else
        textView.becomeFirstResponder()
        #endif
    }

    func didEdit(_ textView: PlatformTextView) {
        // 変換中の日本語の文字列は確定していないので、整形も保存もしない。属性の変更は変換を中断させる
        guard !isComposing(textView) else { return }
        let storage = storage(of: textView)
        storage.beginEditing()
        BodyText.normalize(storage)
        storage.endEditing()
        importPastedImages(in: textView)
        library.edit(BodyText.body(from: storage), in: session)
    }

    // why: 名前の付いたリンクの直後に入力した文字が、リンクの一部にならないようにする
    func didChangeSelection(_ textView: PlatformTextView) {
        guard !isComposing(textView) else { return }
        textView.typingAttributes = BodyText.baseAttributes
    }

    private func importPastedImages(in textView: PlatformTextView) {
        let storage = storage(of: textView)
        storage.enumerateAttribute(.attachment, in: NSRange(location: 0, length: storage.length)) { value, _, _ in
            guard let pasted = value as? NSTextAttachment, !(pasted is ImageAttachment),
                  seen.insert(pasted).inserted, let content = BodyText.importable(pasted) else { return }
            Task {
                guard let attachment = await library.importAttachment(content.data,
                                                                      typeIdentifier: content.typeIdentifier),
                      let range = range(of: pasted, in: storage) else { return }
                guard !isComposing(textView) else {
                    seen.remove(pasted)
                    return
                }
                storage.addAttribute(.attachment, value: ImageAttachment(id: attachment.id, content: content), range: range)
                library.edit(BodyText.body(from: storage), in: session)
            }
        }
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
