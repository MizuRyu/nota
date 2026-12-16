import ImageIO
import NotaModel
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers
import UIKit

struct NoteText: View {
    let library: Library
    let session: EditSession
    let timestamp: String
    let status: AgentStatus?
    let sessionLink: String?
    let settings: AppSettings
    let quickCommandRequest: Int
    @State private var controller: EditorController?
    @State private var photos: [PhotosPickerItem] = []
    @State private var importingFile = false
    @State private var quickCommandState: QuickCommandMenuState?
    @State private var previewImage: UIImage?

    var body: some View {
        VStack(spacing: 0) {
            if let quickCommandState, !quickCommandState.commands.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(Array(quickCommandState.commands.enumerated()), id: \.element.id) { index, command in
                            Button {
                                controller?.confirmQuickCommand(at: index)
                            } label: {
                                Label(command.displayTitle(labels: settings.automationLabels),
                                      systemImage: command.displaySymbol(labels: settings.automationLabels))
                                    .font(.caption)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 6)
                                    .background(.quaternary, in: Capsule())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                }
                .background(.bar)
            }
            if let controller {
                NativeNoteText(
                    controller: controller,
                    timestamp: timestamp,
                    status: status,
                    sessionLink: sessionLink,
                    startStyle: settings.startStyle,
                    tabIndentSpaces: settings.tabIndentSpaces,
                    lineSpacing: settings.editorLineSpacing,
                    letterSpacing: settings.editorLetterSpacing
                )
            } else {
                Color.clear
            }
        }
        .onAppear {
            if controller == nil {
                let created = EditorController(library: library, session: session, settings: settings)
                created.onQuickCommandChange = { state in
                    quickCommandState = state
                }
                created.onImageClick = { data in
                    previewImage = UIImage(data: data)
                }
                controller = created
            }
        }
        .onChange(of: quickCommandRequest) { _, _ in
            controller?.openQuickCommandPalette()
        }
        .fullScreenCover(isPresented: Binding(
            get: { previewImage != nil },
            set: { if !$0 { previewImage = nil } }
        )) {
            if let previewImage {
                ZStack(alignment: .topTrailing) {
                    Color(.systemBackground).ignoresSafeArea()
                    Image(uiImage: previewImage)
                        .resizable()
                        .scaledToFit()
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .padding()
                    Button {
                        self.previewImage = nil
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.title)
                            .foregroundStyle(.secondary)
                            .padding()
                    }
                    .accessibilityLabel("閉じる")
                }
            }
        }
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                PhotosPicker(selection: $photos, maxSelectionCount: 20, matching: .images) {
                    Label("写真を挿入", systemImage: "photo")
                }
                Button("画像ファイルを挿入", systemImage: "doc.badge.plus") { importingFile = true }
            }
        }
        .onChange(of: photos) { _, items in
            guard !items.isEmpty else { return }
            let selected = items
            photos = []
            Task {
                await library.attempt {
                    for item in selected {
                        guard let data = try await item.loadTransferable(type: Data.self) else {
                            throw CocoaError(.fileReadCorruptFile)
                        }
                        try insert(data)
                    }
                }
            }
        }
        .fileImporter(isPresented: $importingFile, allowedContentTypes: [.image], allowsMultipleSelection: true) { result in
            Task {
                await library.attempt {
                    let urls = try result.get()
                    for url in urls {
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
    let status: AgentStatus?
    let sessionLink: String?
    let startStyle: NoteStartStyle
    let tabIndentSpaces: Int
    let lineSpacing: EditorLineSpacing
    let letterSpacing: EditorLetterSpacing
    func makeCoordinator() -> EditorController { controller }

    func makeUIView(context: Context) -> UITextView {
        let textView = BodyTextView()
        // 描画時に layoutManager を使用するため、初期化時に TextKit 1 互換モードへ確定させ、非連続レイアウトでスクロール負荷を抑える
        textView.layoutManager.allowsNonContiguousLayout = true
        textView.delegate = context.coordinator
        textView.installCheckboxTap()
        // why: 画像の貼り付けとドラッグを OS の text view が添付として受け取り、EditorController が取り込む
        textView.allowsEditingTextAttributes = true
        textView.isEditable = false
        textView.tintColor = UIColor(.notaAmber)
        textView.backgroundColor = .clear
        textView.smartDashesType = .no
        textView.smartQuotesType = .no
        textView.alwaysBounceVertical = true
        textView.keyboardDismissMode = .interactive
        let header = textView.header
        textView.dateLabel.text = timestamp
        textView.dateLabel.font = .preferredFont(forTextStyle: .caption1)
        textView.dateLabel.textColor = .secondaryLabel
        textView.setStatus(status, link: sessionLink)
        header.translatesAutoresizingMaskIntoConstraints = false
        textView.addSubview(header)
        NSLayoutConstraint.activate([header.topAnchor.constraint(equalTo: textView.contentLayoutGuide.topAnchor, constant: 16),
                                     header.centerXAnchor.constraint(equalTo: textView.frameLayoutGuide.centerXAnchor)])
        textView.textContainerInset = UIEdgeInsets(top: 36 + textView.dateLabel.font.lineHeight, left: 16, bottom: 88, right: 16)
        textView.lastStartStyle = startStyle
        textView.lastTabIndentSpaces = tabIndentSpaces
        textView.lastLineSpacing = lineSpacing
        textView.lastLetterSpacing = letterSpacing
        Task { await context.coordinator.load(into: textView) }
        return textView
    }

    func updateUIView(_ textView: UITextView, context: Context) {
        guard let bodyView = textView as? BodyTextView else { return }
        bodyView.dateLabel.text = timestamp
        bodyView.setStatus(status, link: sessionLink)
        if bodyView.lastStartStyle != startStyle
            || bodyView.lastTabIndentSpaces != tabIndentSpaces
            || bodyView.lastLineSpacing != lineSpacing
            || bodyView.lastLetterSpacing != letterSpacing {
            bodyView.lastStartStyle = startStyle
            bodyView.lastTabIndentSpaces = tabIndentSpaces
            bodyView.lastLineSpacing = lineSpacing
            bodyView.lastLetterSpacing = letterSpacing
            context.coordinator.refreshDecoration()
        }
    }
}

private final class BodyTextView: UITextView, UIGestureRecognizerDelegate {
    let dateLabel = UILabel()
    /// 日時の横の対応状況。リンクがあるときだけ押せる
    private lazy var statusButton: UIButton = {
        let button = UIButton(type: .system)
        // 登録は 1 回だけ。setStatus のたびに足すと、再描画の回数ぶんリンクが開く
        button.addAction(UIAction { [weak self] _ in
            if let url = self?.statusURL { UIApplication.shared.open(url) }
        }, for: .touchUpInside)
        return button
    }()
    private(set) lazy var header = UIStackView(arrangedSubviews: [dateLabel, statusButton])
    private var statusURL: URL?
    var lastStartStyle: NoteStartStyle = .title
    var lastTabIndentSpaces = 2
    var lastLineSpacing: EditorLineSpacing = .standard
    var lastLetterSpacing: EditorLetterSpacing = .normal
    private var checkboxTap: UITapGestureRecognizer?

    func setStatus(_ status: AgentStatus?, link: String?) {
        statusURL = sessionURL(link)
        statusButton.isHidden = status == nil
        statusButton.isEnabled = statusURL != nil
        statusButton.titleLabel?.font = .preferredFont(forTextStyle: .caption1)
        statusButton.setTitle(status?.displayText, for: .normal)
        let color = status.map { UIColor($0.color) } ?? .secondaryLabel
        statusButton.setTitleColor(color, for: .normal)
        statusButton.setTitleColor(color, for: .disabled)
        header.spacing = 6
    }

    func installCheckboxTap() {
        let tap = UITapGestureRecognizer(target: self, action: #selector(handleCheckboxTap(_:)))
        tap.cancelsTouchesInView = false
        tap.delegate = self
        addGestureRecognizer(tap)
        checkboxTap = tap
    }

    override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        if gestureRecognizer === checkboxTap {
            let location = gestureRecognizer.location(in: self)
            return checkboxCharacterIndex(at: location) != nil || imageCharacterIndex(at: location) != nil
        }
        return super.gestureRecognizerShouldBegin(gestureRecognizer)
    }

    private func checkboxCharacterIndex(at point: CGPoint) -> Int? {
        guard textStorage.length > 0 else { return nil }
        let containerPoint = CGPoint(x: point.x - textContainerInset.left, y: point.y - textContainerInset.top)
        var fraction: CGFloat = 0
        let glyphIndex = layoutManager.glyphIndex(for: containerPoint, in: textContainer, fractionOfDistanceThroughGlyph: &fraction)
        let charIndex = layoutManager.characterIndexForGlyph(at: glyphIndex)
        var effectiveRange = NSRange(location: 0, length: 0)
        guard charIndex < textStorage.length,
              textStorage.attribute(BodyText.checkboxMarker, at: charIndex, effectiveRange: &effectiveRange) != nil else { return nil }
        let glyphRange = layoutManager.glyphRange(forCharacterRange: effectiveRange, actualCharacterRange: nil)
        var rect = layoutManager.boundingRect(forGlyphRange: glyphRange, in: textContainer)
        rect.origin.x += textContainerInset.left
        rect.origin.y += textContainerInset.top
        let hitRect = CGRect(x: rect.minX - 6, y: rect.midY - 14, width: 28, height: 28)
        return hitRect.contains(point) ? charIndex : nil
    }

    private func imageCharacterIndex(at point: CGPoint) -> Int? {
        guard textStorage.length > 0 else { return nil }
        let containerPoint = CGPoint(x: point.x - textContainerInset.left, y: point.y - textContainerInset.top)
        var fraction: CGFloat = 0
        let glyphIndex = layoutManager.glyphIndex(for: containerPoint, in: textContainer, fractionOfDistanceThroughGlyph: &fraction)
        guard glyphIndex < layoutManager.numberOfGlyphs else { return nil }
        let charIndex = layoutManager.characterIndexForGlyph(at: glyphIndex)
        guard charIndex < textStorage.length,
              textStorage.attribute(.attachment, at: charIndex, effectiveRange: nil) is ImageAttachment else {
            return nil
        }
        var rect = layoutManager.boundingRect(forGlyphRange: NSRange(location: glyphIndex, length: 1), in: textContainer)
        rect.origin.x += textContainerInset.left
        rect.origin.y += textContainerInset.top
        return rect.contains(point) ? charIndex : nil
    }

    @objc private func handleCheckboxTap(_ recognizer: UITapGestureRecognizer) {
        let location = recognizer.location(in: self)
        guard let controller = delegate as? EditorController else { return }
        if let charIndex = checkboxCharacterIndex(at: location) {
            _ = controller.handleCheckboxClick(at: charIndex, in: self)
            return
        }
        if let charIndex = imageCharacterIndex(at: location) {
            _ = controller.handleImageClick(at: charIndex, in: self)
        }
    }

    override func draw(_ rect: CGRect) {
        let storage = textStorage
        let origin = CGPoint(x: textContainerInset.left, y: textContainerInset.top)
        let visibleRange: NSRange
        if storage.length > 0 {
            let containerRect = rect.offsetBy(dx: -origin.x, dy: -origin.y)
            let visibleGlyphs = layoutManager.glyphRange(forBoundingRect: containerRect, in: textContainer)
            visibleRange = layoutManager.characterRange(forGlyphRange: visibleGlyphs, actualGlyphRange: nil)
        } else {
            visibleRange = NSRange(location: 0, length: 0)
        }

        // コードブロックとインラインコードの角丸背景は文字の背面へ描画する
        if visibleRange.length > 0 {
            storage.enumerateAttribute(BodyText.codeBlockLine, in: visibleRange) { value, range, _ in
                guard value != nil else { return }
                let glyphRange = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
                var blockRect = CGRect.null
                layoutManager.enumerateLineFragments(forGlyphRange: glyphRange) { lineRect, _, _, _, _ in
                    blockRect = blockRect.union(lineRect)
                }
                guard !blockRect.isNull else { return }
                let card = CGRect(
                    x: origin.x + 2,
                    y: origin.y + blockRect.minY - 2,
                    width: max(40, textContainer.size.width - 4),
                    height: blockRect.height + 4
                )
                guard card.intersects(rect) else { return }
                UIColor.label.withAlphaComponent(0.06).setFill()
                let cardPath = UIBezierPath(roundedRect: card, cornerRadius: 8)
                cardPath.fill()
                UIColor.label.withAlphaComponent(0.08).setStroke()
                cardPath.lineWidth = 0.5
                cardPath.stroke()
            }

            storage.enumerateAttribute(BodyText.inlineCodeRange, in: visibleRange) { value, range, _ in
                guard value != nil else { return }
                let glyphRange = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
                var pill = layoutManager.boundingRect(forGlyphRange: glyphRange, in: textContainer)
                pill.origin.x += origin.x
                pill.origin.y += origin.y
                let padded = pill.insetBy(dx: -3, dy: 0.5)
                guard padded.intersects(rect) else { return }
                UIColor.label.withAlphaComponent(0.11).setFill()
                UIBezierPath(roundedRect: padded, cornerRadius: 4).fill()
            }
        }

        super.draw(rect)
        guard visibleRange.length > 0 else { return }

        storage.enumerateAttribute(BodyText.quoteLine, in: visibleRange) { value, range, _ in
            guard value != nil else { return }
            let glyphRange = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            layoutManager.enumerateLineFragments(forGlyphRange: glyphRange) { lineRect, _, _, _, _ in
                let bar = CGRect(x: origin.x - 2, y: origin.y + lineRect.minY + 1, width: 2.5, height: max(4, lineRect.height - 2))
                guard bar.intersects(rect) else { return }
                UIColor(.notaAmber).withAlphaComponent(0.75).setFill()
                UIBezierPath(roundedRect: bar, cornerRadius: 1.25).fill()
            }
        }

        storage.enumerateAttribute(BodyText.bulletMarker, in: visibleRange) { value, range, _ in
            guard let depth = value as? Int else { return }
            let glyphRange = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            var box = layoutManager.boundingRect(forGlyphRange: glyphRange, in: textContainer)
            box.origin.x += origin.x
            box.origin.y += origin.y
            guard box.insetBy(dx: -6, dy: -6).intersects(rect) else { return }
            let diameter: CGFloat = 5.0
            let dotRect = CGRect(x: box.midX - diameter / 2, y: box.midY - diameter / 2, width: diameter, height: diameter)
            UIColor.label.withAlphaComponent(0.85).setFill()
            UIColor.label.withAlphaComponent(0.85).setStroke()
            switch depth % 3 {
            case 0:
                UIBezierPath(ovalIn: dotRect).fill()
            case 1:
                let path = UIBezierPath(ovalIn: dotRect)
                path.lineWidth = 1.2
                path.stroke()
            default:
                UIBezierPath(roundedRect: dotRect, cornerRadius: 1).fill()
            }
        }

        storage.enumerateAttribute(BodyText.checkboxMarker, in: visibleRange) { value, range, _ in
            guard let checked = value as? Bool else { return }
            let glyphRange = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            var box = layoutManager.boundingRect(forGlyphRange: glyphRange, in: textContainer)
            box.origin.x += origin.x
            box.origin.y += origin.y
            guard box.insetBy(dx: -6, dy: -6).intersects(rect) else { return }
            let boxSize: CGFloat = 14
            let boxRect = CGRect(x: box.minX + 1, y: box.midY - boxSize / 2, width: boxSize, height: boxSize)
            let boxPath = UIBezierPath(roundedRect: boxRect, cornerRadius: 3)
            if checked {
                UIColor(.notaAmber).setFill()
                boxPath.fill()
                let check = UIBezierPath()
                check.move(to: CGPoint(x: boxRect.minX + 3, y: boxRect.midY))
                check.addLine(to: CGPoint(x: boxRect.minX + 6, y: boxRect.midY + 3))
                check.addLine(to: CGPoint(x: boxRect.maxX - 3, y: boxRect.minY + 3.5))
                check.lineWidth = 1.6
                check.lineCapStyle = .round
                check.lineJoinStyle = .round
                UIColor.white.setStroke() // ui-lint-allow:[raw-color] アンバーのチェックボックスに描画するチェック記号の色
                check.stroke()
            } else {
                UIColor.secondaryLabel.setStroke()
                boxPath.lineWidth = 1.3
                boxPath.stroke()
            }
        }
    }

    override func paste(_ sender: Any?) {
        let board = UIPasteboard.general
        if board.numberOfItems == 1, let string = board.string ?? board.url?.absoluteString,
           let controller = delegate as? EditorController, controller.pasteLink(string, in: self) {
            return
        }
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
    func textViewDidEndEditing(_ textView: UITextView) {
        _ = dismissQuickCommand()
        didChangeSelection(textView)
    }

    func textView(_ textView: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
        if text == "\n", range.length == 0, handleReturn(in: textView) {
            return false
        }
        return !interceptsTrigger(replacing: range, with: text, in: textView)
    }

    func textView(_ textView: UITextView, shouldInteractWith URL: URL, in characterRange: NSRange,
                  interaction: UITextItemInteraction) -> Bool {
        !openLink(URL)
    }

    func textView(_ textView: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]) -> UIMenu? {
        UIMenu(children: extraMenuActions(forTextIn: range, in: textView) + suggestedActions)
    }

    /// 編集メニューの先頭に足す項目。切り出し（切り出せる選択のときだけ）、リンクの表示名の編集の順
    func extraMenuActions(forTextIn range: NSRange, in textView: UITextView) -> [UIAction] {
        var actions: [UIAction] = []
        if canExtractSelection(in: textView) {
            actions.append(UIAction(title: "新規メモへ切り出す", image: UIImage(systemName: "arrow.up.right.square")) { [weak self] _ in
                guard let self else { return }
                Task { await self.extractSelection() }
            })
        }
        let index = range.location
        if let target = linkTarget(at: index, in: textView) ?? (range.length == 0 ? linkTarget(at: index - 1, in: textView) : nil) {
            actions.append(UIAction(title: "リンクの表示名を編集", image: UIImage(systemName: "pencil")) { [weak self, weak textView] _ in
                guard let self, let textView else { return }
                self.promptLinkTitle(for: target, in: textView)
            })
        }
        return actions
    }

    private func promptLinkTitle(for target: (range: NSRange, text: String, url: URL), in textView: UITextView) {
        let alert = UIAlertController(title: "リンクの表示名", message: "\(target.url.absoluteString)\n空にすると URL を表示します。",
                                      preferredStyle: .alert)
        alert.addTextField { $0.text = target.text }
        alert.addAction(UIAlertAction(title: "キャンセル", style: .cancel))
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak self, weak textView] _ in
            guard let self, let textView else { return }
            self.setLinkTitle(alert.textFields?.first?.text ?? "", at: target.range, in: textView)
        })
        var presenter = textView.window?.rootViewController
        while let presented = presenter?.presentedViewController { presenter = presented }
        presenter?.present(alert, animated: true)
    }

    func textViewDidChange(_ textView: UITextView) {
        didEdit(textView)
    }

    func textViewDidChangeSelection(_ textView: UITextView) {
        didChangeSelection(textView)
    }
}
