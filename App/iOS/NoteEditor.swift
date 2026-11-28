import SchedaModel
import SwiftUI
import UIKit

struct NoteEditor: UIViewRepresentable {
    let library: Library
    let id: NoteID

    func makeCoordinator() -> EditorController {
        EditorController(library: library, id: id)
    }

    func makeUIView(context: Context) -> UITextView {
        let textView = BodyTextView()
        textView.delegate = context.coordinator
        // why: 画像の貼り付けとドラッグを OS の text view が添付として受け取り、EditorController が取り込む
        textView.allowsEditingTextAttributes = true
        textView.isEditable = false
        textView.alwaysBounceVertical = true
        textView.keyboardDismissMode = .interactive
        textView.textContainerInset = UIEdgeInsets(top: 12, left: 12, bottom: 12, right: 12)
        Task { await context.coordinator.load(into: textView) }
        return textView
    }

    func updateUIView(_ textView: UITextView, context: Context) {}

    static func dismantleUIView(_ textView: UITextView, coordinator: EditorController) {
        coordinator.library.flush()
    }
}

private final class BodyTextView: UITextView {
    // why: 本文は太字、斜体、下線を保持しないので、書式の操作をメニューに表示しない
    override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
        let formatting = [#selector(toggleBoldface(_:)), #selector(toggleItalics(_:)), #selector(toggleUnderline(_:))]
        return !formatting.contains(action) && super.canPerformAction(action, withSender: sender)
    }
}

extension EditorController: UITextViewDelegate {
    func textViewDidChange(_ textView: UITextView) {
        didEdit(textView)
    }

    func textViewDidChangeSelection(_ textView: UITextView) {
        didChangeSelection(textView)
    }
}
