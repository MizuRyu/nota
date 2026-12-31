import AppKit
import NotaModel
import SwiftUI

/// 本文エディタ。画像クリックでウィンドウ内にプレビューを重ねて表示する
struct NoteText: View {
    let library: Library
    let session: EditSession
    let timestamp: String
    let status: AgentStatus?
    let sessionLink: String?
    let settings: AppSettings
    let quickCommandRequest: Int
    @State private var previewImage: NSImage?

    var body: some View {
        NativeNoteText(library: library, session: session, timestamp: timestamp, status: status,
                       sessionLink: sessionLink, settings: settings,
                       quickCommandRequest: quickCommandRequest, previewImage: $previewImage)
            .overlay {
                if let previewImage {
                    ImagePreviewOverlay(image: previewImage) { self.previewImage = nil }
                }
            }
            .onChange(of: previewImage != nil) { _, shown in
                library.isPreviewingImage = shown
            }
            .onDisappear {
                library.isPreviewingImage = false
            }
    }
}

private struct ImagePreviewOverlay: View {
    let image: NSImage
    let dismiss: () -> Void
    @FocusState private var focused: Bool

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color(nsColor: .windowBackgroundColor)
                .contentShape(Rectangle())
                .onTapGesture(perform: dismiss)
            Image(nsImage: image)
                .resizable()
                .scaledToFit()
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .padding(24)
                .allowsHitTesting(false)
            Button(action: dismiss) {
                Image(systemName: "xmark.circle.fill")
                    .font(.title)
                    .foregroundStyle(.secondary)
                    .padding()
            }
            .buttonStyle(.plain)
            .accessibilityLabel("閉じる")
        }
        .focusable()
        .focusEffectDisabled()
        .focused($focused)
        .onAppear { focused = true }
        .onExitCommand(perform: dismiss)
        .onKeyPress(.space) {
            dismiss()
            return .handled
        }
    }
}

private struct NativeNoteText: NSViewRepresentable {
    let library: Library
    let session: EditSession
    let timestamp: String
    let status: AgentStatus?
    let sessionLink: String?
    let settings: AppSettings
    let quickCommandRequest: Int
    @Binding var previewImage: NSImage?

    func makeCoordinator() -> EditorController {
        EditorController(library: library, session: session, settings: settings)
    }

    func makeNSView(context: Context) -> NSScrollView {
        let scrollView = BodyTextView.scrollableTextView()
        let textView = scrollView.documentView as! BodyTextView
        // 描画時に layoutManager を使用するため、初期化時に TextKit 1 互換モードへ確定させる。
        // why: 非連続レイアウトでは画面外の行の高さが推定値になり、離れた位置へ移動した直後の上下キーが別の行へ飛ぶ
        textView.layoutManager?.allowsNonContiguousLayout = false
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
        let header = textView.header
        textView.dateLabel.stringValue = timestamp
        textView.dateLabel.font = .preferredFont(forTextStyle: .caption1)
        textView.dateLabel.textColor = .secondaryLabelColor
        textView.setStatus(status, link: sessionLink)
        header.translatesAutoresizingMaskIntoConstraints = false
        textView.addSubview(header)
        NSLayoutConstraint.activate([header.topAnchor.constraint(equalTo: textView.topAnchor, constant: 16),
                                     header.centerXAnchor.constraint(equalTo: textView.centerXAnchor)])
        textView.textContainerInset = NSSize(width: 16, height: 36 + header.fittingSize.height)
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
        let preview = $previewImage
        coordinator.onImageClick = { data in
            preview.wrappedValue = NSImage(data: data)
        }
        Task { await coordinator.load(into: textView) }
        return scrollView
    }

    func updateNSView(_ scrollView: NSScrollView, context: Context) {
        guard let textView = scrollView.documentView as? BodyTextView else { return }
        textView.dateLabel.stringValue = timestamp
        textView.setStatus(status, link: sessionLink)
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
    /// 日時の横の対応状況。リンクがあるときだけクリックできる
    private let statusButton = NSButton(title: "", target: nil, action: nil)
    private(set) lazy var header = NSStackView(views: [dateLabel, statusButton])
    private var statusURL: URL?
    var lastStartStyle: NoteStartStyle = .title
    var lastTabIndentSpaces = 2
    var lastLineSpacing: EditorLineSpacing = .standard
    var lastLetterSpacing: EditorLetterSpacing = .normal
    var lastQuickCommandRequest = 0
    private var commandPopover: NSPopover?
    private var commandHosting: NSHostingController<QuickCommandPaletteView>?

    func setStatus(_ status: AgentStatus?, link: String?) {
        statusURL = sessionURL(link)
        statusButton.isHidden = status == nil
        statusButton.isBordered = false
        statusButton.target = self
        statusButton.action = #selector(openSession)
        statusButton.isEnabled = statusURL != nil
        statusButton.attributedTitle = NSAttributedString(
            string: status?.displayText ?? "",
            attributes: [.font: NSFont.preferredFont(forTextStyle: .caption1),
                         .foregroundColor: status.map { NSColor($0.color) } ?? NSColor.secondaryLabelColor])
        header.spacing = 6
    }

    /// 本文の列の最大幅。これより広い画面では、列を中央に置く
    static let maxTextWidth: CGFloat = 660

    override func setFrameSize(_ newSize: NSSize) {
        let margin = max(16, ((newSize.width - Self.maxTextWidth) / 2).rounded(.down))
        if textContainerInset.width != margin { textContainerInset.width = margin }
        super.setFrameSize(newSize)
    }

    @objc private func openSession() {
        if let statusURL { NSWorkspace.shared.open(statusURL) }
    }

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
            hideSelectionToolbar()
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

    // why: 右クリックの項目は、切り出せる選択やリンクの上で開いたときだけ表示する
    override func menu(for event: NSEvent) -> NSMenu? {
        let menu = super.menu(for: event)
        guard let menu, let controller = delegate as? EditorController else { return menu }
        var items: [NSMenuItem] = []
        if controller.canExtractSelection(in: self) {
            let item = NSMenuItem(title: "新規メモへ切り出す", action: #selector(extractSelectionToNewNote(_:)), keyEquivalent: "")
            item.target = self
            items.append(item)
        }
        let index = characterIndexForInsertion(at: convert(event.locationInWindow, from: nil))
        if let target = controller.linkTarget(at: index, in: self) {
            let item = NSMenuItem(title: "リンクの表示名を編集…", action: #selector(editLinkTitle(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = NSValue(range: target.range)
            items.append(item)
        }
        guard !items.isEmpty else { return menu }
        menu.insertItem(.separator(), at: 0)
        for item in items.reversed() { menu.insertItem(item, at: 0) }
        return menu
    }

    @objc private func extractSelectionToNewNote(_ sender: Any?) {
        guard let controller = delegate as? EditorController else { return }
        Task { await controller.extractSelection() }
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
                if hideSelectionToolbar() { return }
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
        hideSelectionToolbar()
        // why: super.mouseDown はマウスを離すまで戻らない。選択が確定してから出す（キーボード選択では mouseDown を通らないので出ない）
        super.mouseDown(with: event)
        if event.modifierFlags.intersection(.control).isEmpty { showSelectionToolbar() }
    }

    // MARK: - 選択直後のツールバー

    /// 選択範囲の右下に出すツールバー。選択を変える操作・スクロール・Esc・フォーカス喪失で消える
    private(set) var selectionToolbar: SelectionToolbar?

    func showSelectionToolbar() {
        hideSelectionToolbar()
        guard let controller = delegate as? EditorController, controller.canExtractSelection(in: self),
              let layoutManager, let textContainer else { return }
        let range = selectedRange()
        let string = string as NSString
        // 行末の改行は幅が本文の右端まであるので、その手前の文字に合わせる
        var last = NSMaxRange(range) - 1
        while last > range.location, Unicode.Scalar(string.character(at: last)).map(CharacterSet.newlines.contains) == true { last -= 1 }
        func rects(at index: Int) -> (line: NSRect, character: NSRect) {
            let glyphs = layoutManager.glyphRange(forCharacterRange: NSRange(location: index, length: 1), actualCharacterRange: nil)
            let origin = textContainerOrigin
            return (layoutManager.lineFragmentRect(forGlyphAt: glyphs.location, effectiveRange: nil).offsetBy(dx: origin.x, dy: origin.y),
                    layoutManager.boundingRect(forGlyphRange: glyphs, in: textContainer).offsetBy(dx: origin.x, dy: origin.y))
        }
        let toolbar = SelectionToolbar(settings: controller.settings) { [weak self] action in
            guard let self else { return }
            hideSelectionToolbar()
            (delegate as? EditorController)?.perform(action)
            if action != .extractSelection { showSelectionToolbar() }
        }
        toolbar.setFrameSize(toolbar.fittingSize)
        let size = toolbar.frame.size, visible = visibleRect
        let end = rects(at: last)
        let x = max(visible.minX + 8, min(end.character.maxX, visible.maxX - size.width - 8))
        var y = end.line.maxY + 6
        // 下に入らないときは、選択範囲の上に出す。上にも入らないときは、画面の下端に合わせる
        if y + size.height > visible.maxY {
            let above = rects(at: range.location).line.minY - size.height - 6
            y = above >= visible.minY ? above : max(visible.minY, visible.maxY - size.height - 8)
        }
        toolbar.setFrameOrigin(NSPoint(x: x, y: y))
        addSubview(toolbar)
        selectionToolbar = toolbar
    }

    @discardableResult
    func hideSelectionToolbar() -> Bool {
        guard let toolbar = selectionToolbar else { return false }
        toolbar.removeFromSuperview()
        selectionToolbar = nil
        return true
    }

    // why: NSTextView は子の view の上でも文字用のカーソルにする
    override func mouseMoved(with event: NSEvent) {
        if isOverToolbar(event) { NSCursor.arrow.set() } else { super.mouseMoved(with: event) }
    }

    override func cursorUpdate(with event: NSEvent) {
        if isOverToolbar(event) { NSCursor.arrow.set() } else { super.cursorUpdate(with: event) }
    }

    private func isOverToolbar(_ event: NSEvent) -> Bool {
        selectionToolbar?.frame.contains(convert(event.locationInWindow, from: nil)) == true
    }

    // MARK: - 書式のショートカット

    // why: メニューより先に呼ばれるので、「カット」などの標準のキーに登録した操作も本文では優先できる
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        performEditingShortcut(event) || super.performKeyEquivalent(with: event)
    }

    // why: ⌥ だけを付けたキーは performKeyEquivalent に届かない
    override func keyDown(with event: NSEvent) {
        if !performEditingShortcut(event) { super.keyDown(with: event) }
    }

    private func performEditingShortcut(_ event: NSEvent) -> Bool {
        guard event.type == .keyDown, window?.firstResponder === self, let controller = delegate as? EditorController,
              let action = AppShortcutAction.editing.first(where: { controller.settings?.binding(for: $0)?.matches(event) == true })
        else { return false }
        return controller.perform(action)
    }

    // why: 文字入力・選択解除・キーボードでの選択変更は、どれも選択範囲の更新を通る
    override func setSelectedRanges(_ ranges: [NSValue], affinity: NSSelectionAffinity, stillSelecting: Bool) {
        hideSelectionToolbar()
        super.setSelectedRanges(ranges, affinity: affinity, stillSelecting: stillSelecting)
    }

    override func viewDidMoveToSuperview() {
        super.viewDidMoveToSuperview()
        guard let clip = superview as? NSClipView else { return }
        clip.postsBoundsChangedNotifications = true
        NotificationCenter.default.addObserver(self, selector: #selector(scrolled(_:)),
                                               name: NSView.boundsDidChangeNotification, object: clip)
    }

    @objc private func scrolled(_ notification: Notification) {
        hideSelectionToolbar()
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

    override func paste(_ sender: Any?) {
        if let items = NSPasteboard.general.pasteboardItems, items.count == 1,
           let string = items[0].string(forType: .string),
           let controller = delegate as? EditorController, controller.pasteLink(string, in: self) {
            return
        }
        super.paste(sender)
    }

    @objc private func editLinkTitle(_ sender: NSMenuItem) {
        guard let range = (sender.representedObject as? NSValue)?.rangeValue,
              let controller = delegate as? EditorController,
              let target = controller.linkTarget(at: range.location, in: self), let window else { return }
        let alert = NSAlert()
        alert.messageText = "リンクの表示名"
        alert.informativeText = "\(target.url.absoluteString)\n空にすると URL を表示します。"
        let field = NSTextField(string: target.text)
        field.frame = NSRect(x: 0, y: 0, width: 300, height: 24)
        alert.accessoryView = field
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "キャンセル")
        alert.beginSheetModal(for: window) { [weak self] response in
            guard response == .alertFirstButtonReturn else { return }
            Task { @MainActor in
                guard let self else { return }
                controller.setLinkTitle(field.stringValue, at: range, in: self)
            }
        }
        alert.window.initialFirstResponder = field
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

/// 選択範囲の書式と切り出しのツールバー
final class SelectionToolbar: NSView {
    private let perform: (AppShortcutAction) -> Void

    init(settings: AppSettings?, perform: @escaping (AppShortcutAction) -> Void) {
        self.perform = perform
        super.init(frame: .zero)
        func button(_ action: AppShortcutAction, symbol: String, title: String? = nil) -> NSButton {
            let button = SelectionToolbarButton(title: title ?? "", target: self, action: #selector(press(_:)))
            button.image = NSImage(systemSymbolName: symbol, accessibilityDescription: action.title)?
                .withSymbolConfiguration(.init(pointSize: 14, weight: .medium))
            button.imagePosition = title == nil ? .imageOnly : .imageLeading
            button.imageHugsTitle = true
            button.font = .systemFont(ofSize: 13)
            button.isBordered = false
            button.contentTintColor = .labelColor
            // why: フォーカスが移ると本文の選択が終わり、ツールバーも消える
            button.refusesFirstResponder = true
            button.toolTip = [action.title, settings?.binding(for: action)?.displayString].compactMap { $0 }.joined(separator: "  ")
            button.identifier = NSUserInterfaceItemIdentifier(action.rawValue)
            button.setAccessibilityIdentifier("selection-\(action.rawValue)")
            button.setAccessibilityLabel(action.title)
            button.heightAnchor.constraint(equalToConstant: 28).isActive = true
            button.widthAnchor.constraint(equalToConstant: title == nil ? 32 : button.intrinsicContentSize.width + 16).isActive = true
            return button
        }
        let formats = NSStackView(views: [
            button(.bold, symbol: "bold"),
            button(.strikethrough, symbol: "strikethrough"),
            button(.inlineCode, symbol: "chevron.left.forwardslash.chevron.right"),
            button(.checklist, symbol: "checklist"),
            button(.bulletList, symbol: "list.bullet"),
            button(.quote, symbol: "text.quote"),
        ])
        formats.spacing = 2
        let separator = NSBox()
        separator.boxType = .separator
        let stack = NSStackView(views: [formats, separator, button(.extractSelection, symbol: "arrow.up.right.square", title: "新規メモへ切り出す")])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 4
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: topAnchor, constant: 6), stack.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -6),
            stack.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 6), stack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -6),
        ])
        let shadow = NSShadow()
        shadow.shadowBlurRadius = 10
        shadow.shadowOffset = NSSize(width: 0, height: -3)
        shadow.shadowColor = .shadowColor.withAlphaComponent(0.3)
        wantsLayer = true
        self.shadow = shadow
    }

    required init?(coder: NSCoder) { nil }

    @objc private func press(_ sender: NSButton) {
        guard let action = sender.identifier.flatMap({ AppShortcutAction(rawValue: $0.rawValue) }) else { return }
        perform(action)
    }

    // why: 後ろの本文が透けると読めないので、不透明に塗る
    override func draw(_ dirtyRect: NSRect) {
        let card = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), xRadius: 10, yRadius: 10)
        NSColor.windowBackgroundColor.setFill()
        card.fill()
        NSColor.labelColor.withAlphaComponent(0.06).setFill()
        card.fill()
        NSColor.separatorColor.setStroke()
        card.stroke()
    }

    // why: ボタンの隙間のクリックが本文に届くと、選択が消える
    override func mouseDown(with event: NSEvent) {}
}

/// ホバー中に背景を付けるボタン。why: 枠をホバー時だけ出す標準の様式は、文字とアイコンを薄い色で描く
private final class SelectionToolbarButton: NSButton {
    private var isHovered = false { didSet { needsDisplay = true } }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.filter { $0.owner === self }.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect], owner: self))
    }

    override func mouseEntered(with event: NSEvent) { isHovered = true }
    override func mouseExited(with event: NSEvent) { isHovered = false }

    override func draw(_ dirtyRect: NSRect) {
        if isHovered {
            NSColor.labelColor.withAlphaComponent(0.12).setFill()
            NSBezierPath(roundedRect: bounds, xRadius: 6, yRadius: 6).fill()
        }
        super.draw(dirtyRect)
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

extension EditorController: NSTextViewDelegate {
    func undoManager(for view: NSTextView) -> UndoManager? { textUndoManager }

    func textView(_ textView: NSTextView, clickedOnLink link: Any, at charIndex: Int) -> Bool {
        guard let url = link as? URL ?? (link as? String).flatMap(URL.init(string:)) else { return false }
        return openLink(url)
    }

    func textDidChange(_ notification: Notification) {
        guard let textView = notification.object as? NSTextView else { return }
        didEdit(textView)
    }

    func textViewDidChangeSelection(_ notification: Notification) {
        guard let textView = notification.object as? NSTextView else { return }
        didChangeSelection(textView)
    }

    func textView(_ textView: NSTextView, shouldChangeTextIn range: NSRange, replacementString: String?) -> Bool {
        guard let replacementString else { return true }
        return !interceptsTrigger(replacing: range, with: replacementString, in: textView)
    }
}
