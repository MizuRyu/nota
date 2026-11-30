import AppKit
import SwiftUI

struct NoteText: NSViewRepresentable {
    let library: Library
    let session: EditSession
    let timestamp: String

    func makeCoordinator() -> EditorController {
        EditorController(library: library, session: session)
    }

    func makeNSView(context: Context) -> NSScrollView {
        let scrollView = BodyTextView.scrollableTextView()
        let textView = scrollView.documentView as! BodyTextView
        textView.delegate = context.coordinator
        textView.isRichText = true
        // why: 画像の貼り付けとドラッグを OS の text view が添付として受け取り、EditorController が取り込む
        textView.importsGraphics = true
        textView.insertionPointColor = NSColor(.notaAmber)
        scrollView.borderType = .noBorder
        scrollView.drawsBackground = false
        textView.drawsBackground = false
        textView.focusRingType = .none
        textView.isAutomaticTextReplacementEnabled = false
        textView.isAutomaticQuoteSubstitutionEnabled = false
        textView.isAutomaticDashSubstitutionEnabled = false
        textView.allowsUndo = true
        textView.isEditable = false
        // why: リンクの検出は Mac と iPhone で同じ規則にするため、BodyText.normalize が行う
        textView.isAutomaticLinkDetectionEnabled = false
        let header = textView.dateLabel
        header.stringValue = timestamp
        header.font = .preferredFont(forTextStyle: .caption1)
        header.textColor = .secondaryLabelColor
        header.translatesAutoresizingMaskIntoConstraints = false
        textView.addSubview(header)
        NSLayoutConstraint.activate([header.topAnchor.constraint(equalTo: textView.topAnchor, constant: 16),
                                     header.centerXAnchor.constraint(equalTo: textView.centerXAnchor)])
        textView.textContainerInset = NSSize(width: 12, height: 36 + header.intrinsicContentSize.height)
        Task { await context.coordinator.load(into: textView) }
        return scrollView
    }

    func updateNSView(_ scrollView: NSScrollView, context: Context) {
        (scrollView.documentView as? BodyTextView)?.dateLabel.stringValue = timestamp
    }
}

private final class BodyTextView: NSTextView {
    let dateLabel = NSTextField(labelWithString: "")

    override func becomeFirstResponder() -> Bool {
        let accepted = super.becomeFirstResponder()
        if accepted { Task { @MainActor in (delegate as? EditorController)?.didChangeSelection(self) } }
        return accepted
    }

    override func resignFirstResponder() -> Bool {
        let accepted = super.resignFirstResponder()
        if accepted { Task { @MainActor in (delegate as? EditorController)?.didChangeSelection(self) } }
        return accepted
    }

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
