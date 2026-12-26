import AppKit
import NotaModel
import NotaStore
import Testing

/// 選択範囲の書式（太字・取り消し線・コード・行頭書式）と、その操作を呼ぶショートカットとツールバー
@MainActor
struct SelectionFormatTests {
    private func apply(_ edit: BodyText.TextEditResult, to string: String) -> (text: String, selected: String) {
        let text = NSMutableString(string: string)
        for patch in edit.patches.sorted(by: { $0.range.location > $1.range.location }) {
            text.replaceCharacters(in: patch.range, with: patch.text)
        }
        return (text as String, text.substring(with: edit.newSelection))
    }

    private func toggle(_ style: BodyText.InlineStyle, _ string: String, selecting selected: String) -> (text: String, selected: String) {
        let string = string as NSString
        return apply(BodyText.toggleInlineStyle(style, in: string, selection: string.range(of: selected)), to: string as String)
    }

    @Test(arguments: [
        ("前 選ぶ 後", "選ぶ", "前 ~~選ぶ~~ 後", "選ぶ"),
        ("前 選ぶ 後", " 選ぶ ", "前 ~~選ぶ~~ 後", " ~~選ぶ~~ "),
        ("前 ~~選ぶ~~ 後", "選ぶ", "前 選ぶ 後", "選ぶ"),
        ("前 ~~選ぶ~~ 後", "~~選ぶ~~", "前 選ぶ 後", "選ぶ"),
        ("a ~~b~~ c", "a ~~b~~ c", "~~a b c~~", "a b c"),
        ("~~a~~ b", "~~a~~ b", "~~a b~~", "~~a b"),
        ("- [ ] 買う\n\n- 1 件", "- [ ] 買う\n\n- 1 件", "- [ ] ~~買う~~\n\n- ~~1 件~~", "- [ ] ~~買う~~\n\n- ~~1 件"),
        ("- ~~a~~\n- ~~b~~", "- ~~a~~\n- ~~b~~", "- a\n- b", "- a\n- b"),
    ])
    func strikethroughTogglesPerLine(before: String, selection: String, after: String, selected: String) {
        let result = toggle(.strikethrough, before, selecting: selection)
        #expect(result.text == after)
        #expect(result.selected == selected)
    }

    @Test func inlineStyleWithoutASelectionInsertsAndRemovesAPairOfMarkers() {
        let inserted = BodyText.toggleInlineStyle(.bold, in: "ab", selection: NSRange(location: 1, length: 0))
        #expect(apply(inserted, to: "ab").text == "a****b" && inserted.newSelection == NSRange(location: 3, length: 0))
        let removed = BodyText.toggleInlineStyle(.bold, in: "a****b", selection: inserted.newSelection)
        #expect(apply(removed, to: "a****b").text == "ab" && removed.newSelection == NSRange(location: 1, length: 0))
    }

    @Test(arguments: [
        ("- [ ] ", "", "a\n\n  - b\n- [x] c", "- [ ] a\n\n  - [ ] b\n- [x] c"),
        ("- [ ] ", "", "- [ ] a\n- [x] b", "a\nb"),
        ("- [x] ", "- [ ] ", "- [ ] a\n- [x] b", "- [x] a\n- [x] b"),
        ("- [x] ", "- [ ] ", "- [x] a\n- [x] b", "- [ ] a\n- [ ] b"),
        ("1. ", "", "a\n- b\n5. c", "1. a\n2. b\n3. c"),
        ("## ", "", "# a", "## a"),
        ("## ", "", "## a", "a"),
        ("> ", "", "", "> "),
    ])
    func linePrefixTogglesForEverySelectedLine(prefix: String, removal: String, before: String, after: String) {
        let whole = NSRange(location: 0, length: before.utf16.count)
        #expect(apply(BodyText.toggleLinePrefix(prefix, removal: removal, in: before as NSString, selection: whole), to: before).text == after)
    }

    @Test func boldAndStrikethroughAreDrawnAndMarkersInsideCodeAreNot() {
        let string = "題\n**太** ~~消~~ `~~字~~`" as NSString
        let text = NSMutableAttributedString(string: string as String)
        BodyText.normalize(text)
        func attributes(_ character: String) -> [NSAttributedString.Key: Any] {
            text.attributes(at: string.range(of: character).location, effectiveRange: nil)
        }
        #expect((attributes("太")[.font] as? NSFont)?.fontDescriptor.symbolicTraits.contains(.bold) == true)
        #expect(attributes("消")[.strikethroughStyle] as? Int == NSUnderlineStyle.single.rawValue)
        #expect(attributes("字")[.strikethroughStyle] == nil)
        #expect((attributes("**")[.font] as? NSFont)?.pointSize == 0.1)
        #expect(BodyText.body(from: text) == Body([.text(string as String)]))
    }

    @Test(arguments: ["~~", "**"])
    func markersAroundAURLAreNotPartOfTheURL(marker: String) throws {
        let text = NSMutableAttributedString(string: "題\n\(marker)https://example.com/a\(marker)")
        BodyText.normalize(text)
        let url = try #require(URL(string: "https://example.com/a"))
        #expect(BodyText.body(from: text) == Body([.text("題\n\(marker)"), .link(text: url.absoluteString, url: url), .text(marker)]))
    }

    /// 画面に表示した編集画面
    private func withEditor(showing body: Body, verify: (EditorController, BodyTextView, NSWindow) async throws -> Void) async throws {
        let name = "SelectionFormatTests-\(UUID().uuidString)"
        let directory = FileManager.default.temporaryDirectory.appending(path: name)
        let defaults = try #require(UserDefaults(suiteName: name))
        defer {
            defaults.removePersistentDomain(forName: name)
            try? FileManager.default.removeItem(at: directory)
        }
        let store = try NoteStore(directory: directory)
        let library = Library(store: store)
        let id = NoteID()
        _ = try await store.save(body, for: id, basedOn: nil)
        let controller = EditorController(library: library, session: library.openSession(for: id), settings: AppSettings(defaults: defaults))
        let scrollView = BodyTextView.scrollableTextView()
        let textView = try #require(scrollView.documentView as? BodyTextView)
        textView.allowsUndo = true
        textView.delegate = controller
        let window = NSWindow(contentRect: NSRect(x: -10000, y: -10000, width: 500, height: 300),
                              styleMask: [.borderless], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = scrollView
        defer { window.contentView = nil }
        await controller.load(into: textView)
        window.makeFirstResponder(textView)
        window.contentView?.layoutSubtreeIfNeeded()
        try await verify(controller, textView, window)
    }

    private func press(_ key: String, _ modifiers: NSEvent.ModifierFlags, in window: NSWindow) -> Bool {
        window.performKeyEquivalent(with: NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: modifiers, timestamp: 0, windowNumber: window.windowNumber, context: nil,
            characters: key, charactersIgnoringModifiers: key, isARepeat: false, keyCode: 7)!)
    }

    @Test func shortcutStrikesTheSelectionAndUndoRestoresIt() async throws {
        let url = try #require(URL(string: "https://example.com"))
        let body = Body([.text("題\n- 前 "), .link(text: "リンク", url: url), .text("\n- 後")])
        try await withEditor(showing: body) { _, textView, window in
            let storage = try #require(textView.textStorage)
            textView.setSelectedRange(NSRange(location: 2, length: storage.length - 2))
            #expect(press("x", [.command, .shift], in: window))
            #expect(BodyText.body(from: storage) == Body([.text("題\n- ~~前 "), .link(text: "リンク", url: url), .text("~~\n- ~~後~~")]))
            textView.undoManager?.undo()
            #expect(BodyText.body(from: storage) == body)
        }
    }

    @Test func aStandardKeyRegisteredForAFormatWinsInTheEditor() async throws {
        try await withEditor(showing: Body([.text("題\n消す")])) { controller, textView, window in
            textView.setSelectedRange(NSRange(location: 2, length: 2))
            #expect(!press("x", .command, in: window), "登録していないキーは、メニューの「カット」に渡す")
            controller.settings?.setShortcut(ShortcutBinding(key: "x", command: true), for: .strikethrough)
            #expect(press("x", .command, in: window))
            #expect(textView.string == "題\n~~消す~~")
            window.makeFirstResponder(nil)
            #expect(!press("x", .command, in: window), "本文にフォーカスが無いときは働かない")
        }
    }

    @Test func toolbarStaysInTheVisibleAreaAndKeepsTheSelectionAfterFormatting() async throws {
        let text = "題\n" + (0..<60).map { "行 \($0)" }.joined(separator: "\n")
        try await withEditor(showing: Body([.text(text)])) { _, textView, _ in
            for (selected, isBelow) in [("行 1\n行 2\n", true), ("行 59", false)] {
                let range = (textView.string as NSString).range(of: selected)
                textView.setSelectedRange(range)
                textView.scrollRangeToVisible(range)
                textView.showSelectionToolbar()
                let toolbar = try #require(textView.selectionToolbar)
                let layoutManager = try #require(textView.layoutManager)
                let text = layoutManager.boundingRect(
                    forGlyphRange: layoutManager.glyphRange(forCharacterRange: NSRange(location: range.location, length: min(range.length, 6)), actualCharacterRange: nil),
                    in: try #require(textView.textContainer)).offsetBy(dx: textView.textContainerOrigin.x, dy: textView.textContainerOrigin.y)
                #expect(isBelow ? toolbar.frame.minY >= text.maxY : toolbar.frame.maxY <= text.minY, "\(selected): \(toolbar.frame) \(text)")
                #expect(textView.visibleRect.contains(toolbar.frame), "\(selected): \(toolbar.frame) \(textView.visibleRect)")
            }
            textView.setSelectedRange((textView.string as NSString).range(of: "行 59"))
            textView.showSelectionToolbar()
            let shown = try #require(textView.selectionToolbar)
            let button = try #require(Self.buttons(in: shown).first { $0.identifier?.rawValue == "strikethrough" })
            button.performClick(nil)
            #expect(textView.string.hasSuffix("~~行 59~~"))
            #expect((textView.string as NSString).substring(with: textView.selectedRange()) == "行 59")
            #expect(textView.selectionToolbar != nil)
        }
    }

    private static func buttons(in view: NSView) -> [NSButton] {
        view.subviews.flatMap { [$0 as? NSButton].compactMap { $0 } + buttons(in: $0) }
    }

    @Test func savedShortcutsKeepTheirKeysAndGainTheFormatDefaults() throws {
        let name = "SelectionFormatTests-\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: name))
        defer { defaults.removePersistentDomain(forName: name) }
        // 書式の操作が無い版が保存した設定。検索を、取り消し線の初期設定と同じキーに変えている
        let strike = ShortcutBinding(key: "x", command: true, shift: true)
        defaults.set(try JSONEncoder().encode([AppShortcutAction.searchNotes: strike]), forKey: AppSettings.shortcutsKey)

        let settings = AppSettings(defaults: defaults)
        #expect(settings.binding(for: .searchNotes) == strike && settings.binding(for: .newNote) == nil)
        #expect(settings.binding(for: .strikethrough) == nil)
        #expect(settings.binding(for: .bold) == AppShortcutAction.bold.defaultBinding)

        settings.setShortcut(nil, for: .bold)
        #expect(AppSettings(defaults: defaults).binding(for: .bold) == nil)
        let data = try #require(defaults.data(forKey: AppSettings.shortcutsKey))
        let saved = try JSONDecoder().decode([AppShortcutAction: ShortcutBinding].self, from: data)
        #expect(saved == [.searchNotes: strike])
    }

    @Test func defaultShortcutsDoNotOverlap() {
        let keys = AppSettings.defaultShortcuts.values
        #expect(Set(keys).count == keys.count)
    }
}
