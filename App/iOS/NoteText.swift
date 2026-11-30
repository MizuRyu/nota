import ImageIO
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers
import UIKit

struct NoteText: View {
    let library: Library
    let session: EditSession
    let timestamp: String
    @State private var controller: EditorController?
    @State private var photo: PhotosPickerItem?
    @State private var importingFile = false

    var body: some View {
        Group {
            if let controller { NativeNoteText(controller: controller, timestamp: timestamp) }
            else { Color.clear }
        }
        .onAppear { if controller == nil { controller = EditorController(library: library, session: session) } }
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                PhotosPicker(selection: $photo, matching: .images) {
                    Label("写真を挿入", systemImage: "photo")
                }
                Button("画像ファイルを挿入", systemImage: "doc.badge.plus") { importingFile = true }
            }
        }
        .onChange(of: photo) { _, item in
            guard let item else { return }
            photo = nil
            Task {
                await library.attempt {
                    guard let data = try await item.loadTransferable(type: Data.self) else { throw CocoaError(.fileReadCorruptFile) }
                    try insert(data)
                }
            }
        }
        .fileImporter(isPresented: $importingFile, allowedContentTypes: [.image]) { result in
            Task {
                await library.attempt {
                    let url = try result.get()
                    let data = try await Task.detached {
                        let scoped = url.startAccessingSecurityScopedResource()
                        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                        return try Data(contentsOf: url)
                    }.value
                    try insert(data)
                }
            }
        }
    }

    private func insert(_ data: Data) throws {
        guard session.isOpen else { return }
        // 写真の転送で変換された場合も、元の拡張子ではなく受け取ったデータの型を保存する。
        guard let source = CGImageSourceCreateWithData(data as CFData, nil), let type = CGImageSourceGetType(source),
              UTType(type as String)?.conforms(to: .image) == true else { throw CocoaError(.fileReadCorruptFile) }
        try controller?.insertPickedImage(data, typeIdentifier: type as String)
    }
}

private struct NativeNoteText: UIViewRepresentable {
    let controller: EditorController
    let timestamp: String
    func makeCoordinator() -> EditorController { controller }

    func makeUIView(context: Context) -> UITextView {
        let textView = BodyTextView()
        textView.delegate = context.coordinator
        // why: 画像の貼り付けとドラッグを OS の text view が添付として受け取り、EditorController が取り込む
        textView.allowsEditingTextAttributes = true
        textView.isEditable = false
        textView.tintColor = UIColor(.notaAmber)
        textView.backgroundColor = .clear
        textView.smartDashesType = .no
        textView.smartQuotesType = .no
        textView.alwaysBounceVertical = true
        textView.keyboardDismissMode = .interactive
        let header = textView.dateLabel
        header.text = timestamp
        header.font = .preferredFont(forTextStyle: .caption1)
        header.textColor = .secondaryLabel
        header.translatesAutoresizingMaskIntoConstraints = false
        textView.addSubview(header)
        NSLayoutConstraint.activate([header.topAnchor.constraint(equalTo: textView.contentLayoutGuide.topAnchor, constant: 16),
                                     header.centerXAnchor.constraint(equalTo: textView.frameLayoutGuide.centerXAnchor)])
        textView.textContainerInset = UIEdgeInsets(top: 36 + header.font.lineHeight, left: 12, bottom: 12, right: 12)
        Task { await context.coordinator.load(into: textView) }
        return textView
    }

    func updateUIView(_ textView: UITextView, context: Context) {
        (textView as? BodyTextView)?.dateLabel.text = timestamp
    }
}

private final class BodyTextView: UITextView {
    let dateLabel = UILabel()

    override func paste(_ sender: Any?) {
        let board = UIPasteboard.general
        if board.numberOfItems == 1, board.hasStrings,
           BodyText.prefersPlainPaste(types: board.types,
                                      html: board.data(forPasteboardType: UTType.html.identifier).flatMap { String(decoding: $0, as: UTF8.self) }),
           let plain = board.string {
            insertText(plain)
        } else { super.paste(sender) }
    }

    // why: 本文は太字、斜体、下線を保持しないので、書式の操作をメニューに表示しない
    override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
        let formatting = [#selector(toggleBoldface(_:)), #selector(toggleItalics(_:)), #selector(toggleUnderline(_:))]
        return !formatting.contains(action) && super.canPerformAction(action, withSender: sender)
    }
}

extension EditorController: UITextViewDelegate {
    func textViewDidBeginEditing(_ textView: UITextView) { didChangeSelection(textView) }
    func textViewDidEndEditing(_ textView: UITextView) { didChangeSelection(textView) }

    func textViewDidChange(_ textView: UITextView) {
        didEdit(textView)
    }

    func textViewDidChangeSelection(_ textView: UITextView) {
        didChangeSelection(textView)
    }
}
