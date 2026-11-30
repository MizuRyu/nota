import AppKit
import SwiftUI

struct NoteText: NSViewRepresentable {
    let library: Library
    let session: EditSession

    func makeCoordinator() -> EditorController {
        EditorController(library: library, session: session)
    }

    func makeNSView(context: Context) -> NSScrollView {
        let scrollView = BodyTextView.scrollableTextView()
        let textView = scrollView.documentView as! NSTextView
        textView.delegate = context.coordinator
        textView.isRichText = true
        // why: 画像の貼り付けとドラッグを OS の text view が添付として受け取り、EditorController が取り込む
        textView.importsGraphics = true
        textView.insertionPointColor = NSColor(.notaAmber)
        textView.backgroundColor = .textBackgroundColor
        textView.isAutomaticTextReplacementEnabled = false
        textView.isAutomaticQuoteSubstitutionEnabled = false
        textView.isAutomaticDashSubstitutionEnabled = false
        textView.allowsUndo = true
        textView.isEditable = false
        // why: リンクの検出は Mac と iPhone で同じ規則にするため、BodyText.normalize が行う
        textView.isAutomaticLinkDetectionEnabled = false
        textView.textContainerInset = NSSize(width: 12, height: 12)
        Task { await context.coordinator.load(into: textView) }
        return scrollView
    }

    func updateNSView(_ scrollView: NSScrollView, context: Context) {}
}

private final class BodyTextView: NSTextView {
    override func readSelection(from board: NSPasteboard, type: NSPasteboard.PasteboardType) -> Bool {
        // リッチ版が見出し記号を除去していても、同じ項目のプレーン版には原文が残る。
        if let items = board.pasteboardItems, items.count == 1, let item = items.first,
           BodyText.prefersPlainPaste(types: item.types.map(\.rawValue), html: item.string(forType: .html)),
           item.string(forType: .string) != nil {
            return super.readSelection(from: board, type: .string)
        }
        return super.readSelection(from: board, type: type)
    }
}

extension EditorController: NSTextViewDelegate {
    func textDidChange(_ notification: Notification) {
        guard let textView = notification.object as? NSTextView else { return }
        didEdit(textView)
    }

    func textViewDidChangeSelection(_ notification: Notification) {
        guard let textView = notification.object as? NSTextView else { return }
        didChangeSelection(textView)
    }
}
