import AppKit
import SwiftUI

struct NoteText: NSViewRepresentable {
    let library: Library
    let session: EditSession
    let timestamp: String
    let settings: AppSettings
    let quickCommandRequest: Int

    func makeCoordinator() -> EditorController {
        EditorController(library: library, session: session, settings: settings)
    }

    func makeNSView(context: Context) -> NSScrollView {
        let scrollView = BodyTextView.scrollableTextView()
        let textView = scrollView.documentView as! BodyTextView
        // 描画時に layoutManager を使用するため、初期化時に TextKit 1 互換モードへ確定させ、非連続レイアウトでスクロール負荷を抑える
        textView.layoutManager?.allowsNonContiguousLayout = true
        textView.delegate = context.coordinator
        textView.isRichText = true
        // why: 画像の貼り付けとドラッグを OS の text view が添付として受け取り、EditorController が取り込む
        textView.importsGraphics = true
        textView.insertionPointColor = NSColor(.notaAmber)
        textView.linkTextAttributes = [
            .foregroundColor: NSColor(.notaAmber),
            .underlineStyle: NSUnderlineStyle.single.rawValue,
            .cursor: NSCursor.pointingHand,
        ]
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
        textView.textContainerInset = NSSize(width: 16, height: 36 + header.intrinsicContentSize.height)
        textView.lastStartStyle = settings.startStyle
        textView.lastTabIndentSpaces = settings.tabIndentSpaces
        textView.lastLineSpacing = settings.editorLineSpacing
        textView.lastLetterSpacing = settings.editorLetterSpacing
        textView.lastQuickCommandRequest = quickCommandRequest
        let coordinator = context.coordinator
        coordinator.onQuickCommandChange = { [weak textView, weak coordinator] state in
            guard let textView, let coordinator else { return }
            textView.updateQuickCommandPopover(state: state, settings: settings, controller: coordinator)
        }
        coordinator.onImageClick = { [weak textView] data in
            guard let image = NSImage(data: data) else { return }
            ImagePreviewPanel.shared.show(image: image, relativeTo: textView?.window)
        }
        Task { await coordinator.load(into: textView) }
        return scrollView
    }

    func updateNSView(_ scrollView: NSScrollView, context: Context) {
        guard let textView = scrollView.documentView as? BodyTextView else { return }
        textView.dateLabel.stringValue = timestamp
        if textView.lastStartStyle != settings.startStyle
            || textView.lastTabIndentSpaces != settings.tabIndentSpaces
            || textView.lastLineSpacing != settings.editorLineSpacing
            || textView.lastLetterSpacing != settings.editorLetterSpacing {
            textView.lastStartStyle = settings.startStyle
            textView.lastTabIndentSpaces = settings.tabIndentSpaces
            textView.lastLineSpacing = settings.editorLineSpacing
            textView.lastLetterSpacing = settings.editorLetterSpacing
            context.coordinator.refreshDecoration()
        }
        if textView.lastQuickCommandRequest != quickCommandRequest {
            textView.lastQuickCommandRequest = quickCommandRequest
            context.coordinator.openQuickCommandPalette()
        }
    }
}

final class BodyTextView: NSTextView, NSPopoverDelegate {
    let dateLabel = NSTextField(labelWithString: "")
    var lastStartStyle: NoteStartStyle = .title
    var lastTabIndentSpaces = 2
    var lastLineSpacing: EditorLineSpacing = .standard
    var lastLetterSpacing: EditorLetterSpacing = .normal
    var lastQuickCommandRequest = 0
    private var commandPopover: NSPopover?
    private var commandHosting: NSHostingController<QuickCommandPaletteView>?

    override func becomeFirstResponder() -> Bool {
        let accepted = super.becomeFirstResponder()
        if accepted {
            Task { @MainActor in
                let controller = delegate as? EditorController
                controller?.library.isEditorFocused = true
                controller?.didChangeSelection(self)
            }
        }
        return accepted
    }

    override func resignFirstResponder() -> Bool {
        let accepted = super.resignFirstResponder()
        if accepted {
            Task { @MainActor in
                // ポップオーバー表示直後にフォーカスを戻した場合は閉じない
                guard self.window?.firstResponder !== self else { return }
                let controller = delegate as? EditorController
                controller?.library.isEditorFocused = false
                _ = controller?.dismissQuickCommand()
                controller?.didChangeSelection(self)
            }
        }
        return accepted
    }

    func popoverDidClose(_ notification: Notification) {
        _ = (delegate as? EditorController)?.dismissQuickCommand()
    }

    override func doCommand(by selector: Selector) {
        if !hasMarkedText(), let controller = delegate as? EditorController {
            switch selector {
            case #selector(insertNewline(_:)):
                if controller.handleReturn(in: self) { return }
            case #selector(insertTab(_:)):
                if controller.handleTab(in: self, shift: false) { return }
            case #selector(insertBacktab(_:)):
                if controller.handleTab(in: self, shift: true) { return }
            case #selector(moveUp(_:)):
                if controller.moveQuickCommandSelection(delta: -1) { return }
            case #selector(moveDown(_:)):
                if controller.moveQuickCommandSelection(delta: 1) { return }
            case #selector(cancelOperation(_:)):
                if controller.dismissQuickCommand() { return }
            default:
                break
            }
        }
        super.doCommand(by: selector)
    }

    override func mouseDown(with event: NSEvent) {
        let point = convert(event.locationInWindow, from: nil)
        if let storage = textStorage, let layoutManager, let textContainer, storage.length > 0 {
            let containerPoint = NSPoint(x: point.x - textContainerOrigin.x, y: point.y - textContainerOrigin.y)
            var fraction: CGFloat = 0
            let glyphIndex = layoutManager.glyphIndex(for: containerPoint, in: textContainer, fractionOfDistanceThroughGlyph: &fraction)
            let charIndex = layoutManager.characterIndexForGlyph(at: glyphIndex)
            var effectiveRange = NSRange(location: 0, length: 0)
            if charIndex < storage.length,
               storage.attribute(BodyText.checkboxMarker, at: charIndex, effectiveRange: &effectiveRange) != nil {
                let glyphRange = layoutManager.glyphRange(forCharacterRange: effectiveRange, actualCharacterRange: nil)
                var rect = layoutManager.boundingRect(forGlyphRange: glyphRange, in: textContainer)
                rect.origin.x += textContainerOrigin.x
                rect.origin.y += textContainerOrigin.y
                let hitRect = NSRect(x: rect.minX - 4, y: rect.midY - 10, width: 22, height: 20)
                if hitRect.contains(point),
                   let controller = delegate as? EditorController,
                   controller.handleCheckboxClick(at: charIndex, in: self) {
                    return
                }
            }
            if event.clickCount == 1,
               event.modifierFlags.intersection([.control, .command, .shift, .option]).isEmpty,
               let imageIndex = imageCharacterIndex(at: point),
               let controller = delegate as? EditorController,
               controller.handleImageClick(at: imageIndex, in: self) {
                return
            }
        }
        super.mouseDown(with: event)
    }

    func imageCharacterIndex(at point: NSPoint) -> Int? {
        guard let storage = textStorage, let layoutManager, let textContainer, storage.length > 0 else { return nil }
        let containerPoint = NSPoint(x: point.x - textContainerOrigin.x, y: point.y - textContainerOrigin.y)
        var fraction: CGFloat = 0
        let glyphIndex = layoutManager.glyphIndex(for: containerPoint, in: textContainer, fractionOfDistanceThroughGlyph: &fraction)
        guard glyphIndex < layoutManager.numberOfGlyphs else { return nil }
        let charIndex = layoutManager.characterIndexForGlyph(at: glyphIndex)
        guard charIndex < storage.length,
              storage.attribute(.attachment, at: charIndex, effectiveRange: nil) is ImageAttachment else {
            return nil
        }
        var rect = layoutManager.boundingRect(forGlyphRange: NSRange(location: glyphIndex, length: 1), in: textContainer)
        rect.origin.x += textContainerOrigin.x
        rect.origin.y += textContainerOrigin.y
        return rect.contains(point) ? charIndex : nil
    }

    override func drawBackground(in rect: NSRect) {
        super.drawBackground(in: rect)
        guard let storage = textStorage, let layoutManager, let textContainer, storage.length > 0 else { return }
        let origin = textContainerOrigin
        let containerRect = rect.offsetBy(dx: -origin.x, dy: -origin.y)
        let visibleGlyphs = layoutManager.glyphRange(forBoundingRect: containerRect, in: textContainer)
        let visibleRange = layoutManager.characterRange(forGlyphRange: visibleGlyphs, actualGlyphRange: nil)
        guard visibleRange.length > 0 else { return }

        // コードブロック全体の角丸カード背景（フェンス行も含め欠けずに 1 枚の矩形で描画）
        storage.enumerateAttribute(BodyText.codeBlockLine, in: visibleRange) { value, range, _ in
            guard value != nil else { return }
            let glyphRange = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            var blockRect = NSRect.null
            layoutManager.enumerateLineFragments(forGlyphRange: glyphRange) { lineRect, _, _, _, _ in
                blockRect = blockRect.union(lineRect)
            }
            guard !blockRect.isNull else { return }
            let card = NSRect(
                x: origin.x + 2,
                y: origin.y + blockRect.minY - 2,
                width: max(40, textContainer.size.width - 4),
                height: blockRect.height + 4
            )
            guard card.intersects(rect) else { return }
            NSColor.labelColor.withAlphaComponent(0.06).setFill()
            let cardPath = NSBezierPath(roundedRect: card, xRadius: 8, yRadius: 8)
            cardPath.fill()
            NSColor.labelColor.withAlphaComponent(0.08).setStroke()
            cardPath.lineWidth = 0.5
            cardPath.stroke()
        }

        // インラインコードの角丸ピル背景
        storage.enumerateAttribute(BodyText.inlineCodeRange, in: visibleRange) { value, range, _ in
            guard value != nil else { return }
            let glyphRange = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            var pill = layoutManager.boundingRect(forGlyphRange: glyphRange, in: textContainer)
            pill.origin.x += origin.x
            pill.origin.y += origin.y
            let padded = pill.insetBy(dx: -3, dy: 0.5)
            guard padded.intersects(rect) else { return }
            NSColor.labelColor.withAlphaComponent(0.11).setFill()
            NSBezierPath(roundedRect: padded, xRadius: 4, yRadius: 4).fill()
        }
    }

    override func draw(_ dirtyRect: NSRect) {
        super.draw(dirtyRect)
        guard let storage = textStorage, let layoutManager, let textContainer, storage.length > 0 else { return }
        let origin = textContainerOrigin
        // 可視領域（dirtyRect）に交差する文字範囲だけを走査し、スクロール時の O(全文) 描画を避ける
        let containerRect = dirtyRect.offsetBy(dx: -origin.x, dy: -origin.y)
        let visibleGlyphs = layoutManager.glyphRange(forBoundingRect: containerRect, in: textContainer)
        let visibleRange = layoutManager.characterRange(forGlyphRange: visibleGlyphs, actualGlyphRange: nil)
        guard visibleRange.length > 0 else { return }

        // 引用行の左アクセントバー（文字左端のすぐ外側に琥珀色の縦バーを描画）
        storage.enumerateAttribute(BodyText.quoteLine, in: visibleRange) { value, range, _ in
            guard value != nil else { return }
            let glyphRange = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            layoutManager.enumerateLineFragments(forGlyphRange: glyphRange) { lineRect, _, _, _, _ in
                let bar = NSRect(x: origin.x - 2, y: origin.y + lineRect.minY + 1, width: 2.5, height: max(4, lineRect.height - 2))
                guard bar.intersects(dirtyRect) else { return }
                NSColor(.notaAmber).withAlphaComponent(0.75).setFill()
                NSBezierPath(roundedRect: bar, xRadius: 1.25, yRadius: 1.25).fill()
            }
        }

        // Obsidian ライクな黒丸（黒ちょぼ）描画
        storage.enumerateAttribute(BodyText.bulletMarker, in: visibleRange) { value, range, _ in
            guard let depth = value as? Int else { return }
            let glyphRange = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            var rect = layoutManager.boundingRect(forGlyphRange: glyphRange, in: textContainer)
            rect.origin.x += origin.x
            rect.origin.y += origin.y
            guard rect.insetBy(dx: -6, dy: -6).intersects(dirtyRect) else { return }
            let diameter: CGFloat = 5.0
            let dotRect = NSRect(x: rect.midX - diameter / 2, y: rect.midY - diameter / 2, width: diameter, height: diameter)
            NSColor.labelColor.withAlphaComponent(0.85).setFill()
            NSColor.labelColor.withAlphaComponent(0.85).setStroke()
            switch depth % 3 {
            case 0:
                NSBezierPath(ovalIn: dotRect).fill()
            case 1:
                let path = NSBezierPath(ovalIn: dotRect)
                path.lineWidth = 1.2
                path.stroke()
            default:
                NSBezierPath(roundedRect: dotRect, xRadius: 1, yRadius: 1).fill()
            }
        }

        // チェックボックス描画
        storage.enumerateAttribute(BodyText.checkboxMarker, in: visibleRange) { value, range, _ in
            guard let checked = value as? Bool else { return }
            let glyphRange = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
            var rect = layoutManager.boundingRect(forGlyphRange: glyphRange, in: textContainer)
            rect.origin.x += origin.x
            rect.origin.y += origin.y
            guard rect.insetBy(dx: -6, dy: -6).intersects(dirtyRect) else { return }
            let boxSize: CGFloat = 13
            let boxRect = NSRect(x: rect.minX + 1, y: rect.midY - boxSize / 2, width: boxSize, height: boxSize)
            let boxPath = NSBezierPath(roundedRect: boxRect, xRadius: 3, yRadius: 3)
            if checked {
                NSColor(.notaAmber).setFill()
                boxPath.fill()
                let check = NSBezierPath()
                check.move(to: NSPoint(x: boxRect.minX + 3, y: boxRect.midY))
                check.line(to: NSPoint(x: boxRect.minX + 5.5, y: boxRect.midY + 2.8))
                check.line(to: NSPoint(x: boxRect.maxX - 3, y: boxRect.minY + 3.2))
                check.lineWidth = 1.6
                check.lineCapStyle = .round
                check.lineJoinStyle = .round
                NSColor.white.setStroke() // ui-lint-allow:[raw-color] アンバーのチェックボックスに描画するチェック記号の色
                check.stroke()
            } else {
                NSColor.secondaryLabelColor.setStroke()
                boxPath.lineWidth = 1.3
                boxPath.stroke()
            }
        }
    }

    func updateQuickCommandPopover(state: QuickCommandMenuState?, settings: AppSettings, controller: EditorController) {
        guard let state, !state.commands.isEmpty else {
            commandPopover?.close()
            return
        }
        let content = QuickCommandPaletteView(
            state: state,
            trigger: settings.commandTrigger,
            labels: settings.automationLabels,
            onSelect: { [weak controller] index in
                controller?.confirmQuickCommand(at: index)
            }
        )
        if let hosting = commandHosting {
            hosting.rootView = content
        } else {
            commandHosting = NSHostingController(rootView: content)
        }
        let popover = commandPopover ?? {
            let pop = NSPopover()
            pop.behavior = .semitransient
            pop.animates = false
            pop.delegate = self
            commandPopover = pop
            return pop
        }()
        popover.contentViewController = commandHosting

        let anchor = caretRect(for: state.triggerRange)
        if !popover.isShown {
            popover.show(relativeTo: anchor, of: self, preferredEdge: .maxY)
            // ポップオーバー表示後にエディタのフォーカスを維持する
            window?.makeFirstResponder(self)
        }
    }

    private func caretRect(for range: NSRange) -> NSRect {
        let clamped = NSRange(location: min(range.location, (textStorage?.length ?? 0)), length: 0)
        let screenRect = firstRect(forCharacterRange: clamped, actualRange: nil)
        guard let window, screenRect != .zero else {
            return NSRect(x: textContainerOrigin.x, y: textContainerOrigin.y, width: 2, height: 18)
        }
        let windowRect = window.convertFromScreen(screenRect)
        let viewRect = convert(windowRect, from: nil)
        return NSRect(x: viewRect.minX, y: viewRect.minY, width: max(2, viewRect.width), height: max(16, viewRect.height))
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

private struct QuickCommandPaletteView: View {
    let state: QuickCommandMenuState
    let trigger: String
    let labels: [AutomationLabel]
    let onSelect: (Int) -> Void

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 1) {
                    ForEach(Array(state.commands.enumerated()), id: \.element.id) { index, command in
                        let selected = index == state.selectedIndex
                        Button {
                            onSelect(index)
                        } label: {
                            HStack(spacing: 6) {
                                Image(systemName: command.displaySymbol(labels: labels))
                                    .font(.caption)
                                    .frame(width: 15)
                                    .foregroundStyle(selected ? Color.white : Color.notaAmber) // ui-lint-allow:[raw-color] コマンド候補の選択背景に重ねる前景色
                                Text(command.displayTitle(labels: labels))
                                    .font(.callout)
                                    .lineLimit(1)
                                Spacer(minLength: 6)
                                Text("\(trigger)\(command.keyword)")
                                    .font(.caption2.monospaced())
                                    .foregroundStyle(selected ? Color.white.opacity(0.85) : Color.secondary) // ui-lint-allow:[raw-color] コマンド候補の選択背景に重ねる前景色
                            }
                            .padding(.horizontal, 6)
                            .padding(.vertical, 3)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(selected ? Color.notaAmber : Color.clear, in: RoundedRectangle(cornerRadius: 5))
                            .foregroundStyle(selected ? Color.white : Color.primary) // ui-lint-allow:[raw-color] コマンド候補の選択背景に重ねる前景色
                        }
                        .buttonStyle(.plain)
                        .id(index)
                    }
                }
                .padding(4)
            }
            .onChange(of: state.selectedIndex) { _, newValue in
                proxy.scrollTo(newValue, anchor: .center)
            }
        }
        .frame(width: 210)
        .frame(maxHeight: 220)
    }
}

@MainActor
private final class ImagePreviewPanel: NSPanel {
    static let shared = ImagePreviewPanel()

    private let imageView = NSImageView()

    private init() {
        super.init(
            contentRect: NSRect(x: 0, y: 0, width: 640, height: 480),
            styleMask: [.titled, .closable, .resizable],
            backing: .buffered,
            defer: false
        )
        isReleasedWhenClosed = false
        titleVisibility = .hidden
        titlebarAppearsTransparent = true
        backgroundColor = .windowBackgroundColor
        minSize = NSSize(width: 240, height: 180)

        let container = NSView()
        container.translatesAutoresizingMaskIntoConstraints = false
        imageView.imageScaling = .scaleProportionallyUpOrDown
        imageView.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(imageView)
        NSLayoutConstraint.activate([
            imageView.leadingAnchor.constraint(equalTo: container.leadingAnchor, constant: 12),
            imageView.trailingAnchor.constraint(equalTo: container.trailingAnchor, constant: -12),
            imageView.topAnchor.constraint(equalTo: container.topAnchor, constant: 12),
            imageView.bottomAnchor.constraint(equalTo: container.bottomAnchor, constant: -12),
        ])
        contentView = container
    }

    func show(image: NSImage, relativeTo parentWindow: NSWindow?) {
        imageView.image = image
        let visibleFrame = (parentWindow?.screen ?? NSScreen.main)?.visibleFrame
            ?? NSRect(x: 0, y: 0, width: 1280, height: 800)
        let scaleFactor = (parentWindow?.screen ?? NSScreen.main)?.backingScaleFactor ?? 1.0
        let rawSize: NSSize
        if let rep = image.representations.first, rep.pixelsWide > 0, rep.pixelsHigh > 0 {
            rawSize = NSSize(width: CGFloat(rep.pixelsWide) / scaleFactor, height: CGFloat(rep.pixelsHigh) / scaleFactor)
        } else {
            rawSize = image.size
        }
        let maxWidth = max(minSize.width, floor(visibleFrame.width * 0.85))
        let maxHeight = max(minSize.height, floor(visibleFrame.height * 0.85))
        let targetSize: NSSize
        if rawSize.width > 0, rawSize.height > 0 {
            let padding: CGFloat = 24
            let desiredWidth = rawSize.width + padding
            let desiredHeight = rawSize.height + padding
            let fitScale = min(1.0, min(maxWidth / desiredWidth, maxHeight / desiredHeight))
            targetSize = NSSize(
                width: max(minSize.width, floor(desiredWidth * fitScale)),
                height: max(minSize.height, floor(desiredHeight * fitScale))
            )
        } else {
            targetSize = NSSize(width: 640, height: 480)
        }
        let origin = NSPoint(
            x: visibleFrame.midX - targetSize.width / 2,
            y: visibleFrame.midY - targetSize.height / 2
        )
        setFrame(NSRect(origin: origin, size: targetSize), display: true)
        makeKeyAndOrderFront(nil)
    }

    override func cancelOperation(_ sender: Any?) {
        close()
    }

    override func keyDown(with event: NSEvent) {
        if event.charactersIgnoringModifiers == " " {
            close()
            return
        }
        super.keyDown(with: event)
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
