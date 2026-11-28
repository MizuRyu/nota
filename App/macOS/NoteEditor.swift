import AppKit
import SchedaModel
import SwiftUI

struct NoteEditor: NSViewRepresentable {
    let library: Library
    let id: NoteID

    func makeCoordinator() -> EditorController {
        EditorController(library: library, id: id)
    }

    func makeNSView(context: Context) -> NSScrollView {
        let scrollView = NSTextView.scrollableTextView()
        let textView = scrollView.documentView as! NSTextView
        textView.delegate = context.coordinator
        textView.isRichText = true
        // why: 画像の貼り付けとドラッグを OS の text view が添付として受け取り、EditorController が取り込む
        textView.importsGraphics = true
        textView.allowsUndo = true
        textView.isEditable = false
        // why: リンクの検出は Mac と iPhone で同じ規則にするため、BodyText.normalize が行う
        textView.isAutomaticLinkDetectionEnabled = false
        textView.textContainerInset = NSSize(width: 12, height: 12)
        Task { await context.coordinator.load(into: textView) }
        return scrollView
    }

    func updateNSView(_ scrollView: NSScrollView, context: Context) {}

    static func dismantleNSView(_ scrollView: NSScrollView, coordinator: EditorController) {
        coordinator.library.flush()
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
