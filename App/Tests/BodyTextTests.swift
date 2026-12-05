import AppKit
import NotaFixtures
import NotaModel
import NotaStore
import Testing

@MainActor
struct BodyTextTests {
    private let sample = BodyText.attributedString(for: SampleNote.body) { _ in
        (SampleNote.image, SampleNote.imageTypeIdentifier)
    }

    @Test func sampleNoteRoundTrips() {
        #expect(BodyText.body(from: sample) == SampleNote.body)
    }

    @Test func normalizingTheSampleNoteKeepsItsBody() {
        BodyText.normalize(sample)
        #expect(BodyText.body(from: sample) == SampleNote.body)
    }

    @Test func typedURLBecomesALinkAndEditingItFollowsTheText() throws {
        let text = NSMutableAttributedString(string: "見る https://example.com/a と書く")
        BodyText.normalize(text)
        #expect(BodyText.body(from: text) == Body([
            .text("見る "), .link(text: "https://example.com/a", url: try #require(URL(string: "https://example.com/a"))),
            .text(" と書く"),
        ]))

        let end = (text.string as NSString).range(of: " と書く").location
        text.replaceCharacters(in: NSRange(location: end, length: 0), with: "b")
        BodyText.normalize(text)
        #expect(BodyText.body(from: text).runs[1]
            == .link(text: "https://example.com/ab", url: try #require(URL(string: "https://example.com/ab"))))
    }

    @Test func textWithoutSchemeAndRichAttributesStayPlainText() {
        let text = NSMutableAttributedString(string: "example.com を見る", attributes: [.underlineStyle: 1])
        BodyText.normalize(text)
        #expect(BodyText.body(from: text) == Body([.text("example.com を見る")]))
        #expect(text.attribute(.underlineStyle, at: 0, effectiveRange: nil) == nil)
    }

    @Test func titleAndHeadingFontsDoNotChangeTheStoredMarkdown() throws {
        // 1 行目が空行なら 2 行目は暗黙タイトルにならず通常本文のまま
        let leadingBlank = " \r\n普通行📝\n# 一\n## 二\n### 三\n本文"
        let blankBody = Body([.text(leadingBlank)])
        let blankText = BodyText.attributedString(for: blankBody) { _ in nil }
        let normalIndex = (leadingBlank as NSString).range(of: "普通行").location
        let normalFont = try #require(blankText.attribute(.font, at: normalIndex, effectiveRange: nil) as? NSFont)
        #expect(!normalFont.fontDescriptor.symbolicTraits.contains(.bold))
        for (token, size) in [("一", 22), ("二", 20), ("三", 18)] {
            let index = (leadingBlank as NSString).range(of: token).location
            let font = try #require(blankText.attribute(.font, at: index, effectiveRange: nil) as? NSFont)
            #expect(font.pointSize == CGFloat(size) && font.fontDescriptor.symbolicTraits.contains(.bold))
        }
        #expect(BodyText.body(from: blankText) == blankBody)

        // 1 行目から書けば .title でタイトル、.body では通常本文
        let direct = Body([.text("題名📝\n本文")])
        let asTitle = BodyText.attributedString(for: direct, startStyle: .title) { _ in nil }
        let titleFont = try #require(asTitle.attribute(.font, at: 0, effectiveRange: nil) as? NSFont)
        #expect(titleFont.pointSize == 22 && titleFont.fontDescriptor.symbolicTraits.contains(.bold))

        let asBody = BodyText.attributedString(for: direct, startStyle: .body) { _ in nil }
        let bodyFont = try #require(asBody.attribute(.font, at: 0, effectiveRange: nil) as? NSFont)
        #expect(!bodyFont.fontDescriptor.symbolicTraits.contains(.bold))
    }

    @Test func quotedLineDoesNotIndentAndListLinesUseBulletAndCheckboxMarkers() throws {
        let text = NSMutableAttributedString(string: "題名\n> 引用\n- [x] 完了\n* 項目")
        BodyText.normalize(text)

        let quoteIndex = (text.string as NSString).range(of: "> ").location
        let quoteParagraph = try #require(text.attribute(.paragraphStyle, at: quoteIndex, effectiveRange: nil) as? NSParagraphStyle)
        #expect(quoteParagraph.firstLineHeadIndent == 0 && quoteParagraph.headIndent == 0)
        #expect(text.attribute(BodyText.quoteLine, at: quoteIndex, effectiveRange: nil) as? Bool == true)
        #expect(text.attribute(.foregroundColor, at: quoteIndex + 2, effectiveRange: nil) as? NSColor == .secondaryLabelColor)

        let checkIndex = (text.string as NSString).range(of: "- [x]").location
        #expect(text.attribute(BodyText.checkboxMarker, at: checkIndex, effectiveRange: nil) as? Bool == true)
        let doneTextIndex = (text.string as NSString).range(of: "完了").location
        #expect(text.attribute(.strikethroughStyle, at: doneTextIndex, effectiveRange: nil) as? Int == NSUnderlineStyle.single.rawValue)

        let bulletIndex = (text.string as NSString).range(of: "* ").location
        let bulletParagraph = try #require(text.attribute(.paragraphStyle, at: bulletIndex, effectiveRange: nil) as? NSParagraphStyle)
        #expect(bulletParagraph.headIndent > 0)
        #expect(text.attribute(BodyText.bulletMarker, at: bulletIndex, effectiveRange: nil) as? Int == 0)

        text.deleteCharacters(in: NSRange(location: 3, length: 2))
        BodyText.normalize(text)
        #expect(text.attribute(BodyText.quoteLine, at: 3, effectiveRange: nil) == nil)
    }

    @Test func listEditingContinuesExitsIndentsAndTogglesCheckboxes() throws {
        // 箇条書き継続
        let bullet = "- 項目" as NSString
        let cont = try #require(BodyText.handleReturn(in: bullet, selection: NSRange(location: bullet.length, length: 0)))
        #expect(cont.replacementText == "\n- ")

        // 空の箇条書きで Enter すると解除
        let emptyBullet = "  - " as NSString
        let exit = try #require(BodyText.handleReturn(in: emptyBullet, selection: NSRange(location: emptyBullet.length, length: 0)))
        #expect(exit.replacementRange == NSRange(location: 0, length: emptyBullet.length))
        #expect(exit.replacementText == "")

        // 番号付きリストの自動インクリメントと Int.max オーバーフロー防止
        let ordered = "1. 一つ目" as NSString
        let nextNum = try #require(BodyText.handleReturn(in: ordered, selection: NSRange(location: ordered.length, length: 0)))
        #expect(nextNum.replacementText == "\n2. ")
        let huge = "9223372036854775807. 巨大番号" as NSString
        #expect(BodyText.handleReturn(in: huge, selection: NSRange(location: huge.length, length: 0)) == nil)

        // チェックリスト継続
        let checked = "- [x] 完了済み" as NSString
        let nextTodo = try #require(BodyText.handleReturn(in: checked, selection: NSRange(location: checked.length, length: 0)))
        #expect(nextTodo.replacementText == "\n- [ ] ")

        // Tab / Shift+Tab でインデント増減（2 スペースと 4 スペース）
        let indented = try #require(BodyText.handleTab(in: bullet, selection: NSRange(location: bullet.length, length: 0), shift: false))
        #expect(indented.replacementText == "  " && indented.newSelection.location == bullet.length + 2)
        let indented4 = try #require(BodyText.handleTab(in: bullet, selection: NSRange(location: bullet.length, length: 0), shift: false, indentSpaces: 4))
        #expect(indented4.replacementText == "    " && indented4.newSelection.location == bullet.length + 4)
        let nested = "  - 項目" as NSString
        let outdented = try #require(BodyText.handleTab(in: nested, selection: NSRange(location: nested.length, length: 0), shift: true))
        #expect(outdented.replacementRange == NSRange(location: 0, length: 2) && outdented.replacementText == "")
        let nested4 = "    - 項目" as NSString
        let outdented4 = try #require(BodyText.handleTab(in: nested4, selection: NSRange(location: nested4.length, length: 0), shift: true, indentSpaces: 4))
        #expect(outdented4.replacementRange == NSRange(location: 0, length: 4) && outdented4.replacementText == "")

        // チェックボックストグル
        let toggled = try #require(BodyText.toggleCheckbox(at: 0, in: "- [ ] 未完了" as NSString))
        #expect(toggled.replacementRange == NSRange(location: 3, length: 1) && toggled.replacementText == "x")
    }

    @Test func quickCommandDetectsTriggerAndAppliesEdits() throws {
        let valid = "本文 ;h2" as NSString
        let detected = try #require(BodyText.activeQuickCommandQuery(in: valid, selection: NSRange(location: valid.length, length: 0), trigger: ";"))
        #expect(detected.query == "h2")
        #expect(valid.substring(with: detected.triggerRange) == ";h2")

        // 単語途中のセミコロンには反応しない
        let midWord = "foo;bar" as NSString
        #expect(BodyText.activeQuickCommandQuery(in: midWord, selection: NSRange(location: midWord.length, length: 0), trigger: ";") == nil)

        // 見出しコマンド適用（行内リンク・添付を壊さない最小パッチ）
        let h2 = QuickCommand(keyword: "h2", title: "見出し 2", symbol: "textformat.size", action: .linePrefix("## "))
        let applied = BodyText.applyQuickCommand(h2, in: valid, triggerRange: detected.triggerRange)
        let mutableH2 = NSMutableString(string: valid)
        for patch in applied.patches.sorted(by: { $0.range.location > $1.range.location }) {
            mutableH2.replaceCharacters(in: patch.range, with: patch.text)
        }
        #expect((mutableH2 as String) == "## 本文 ")

        // 完了タスク切替（行の途中を置換せずチェック記号だけ書き換える）
        let todoLine = "- [ ] やること;done" as NSString
        let doneRange = NSRange(location: todoLine.length - 5, length: 5)
        let doneCmd = QuickCommand(keyword: "done", title: "完了", symbol: "checkmark.circle", action: .toggleDone)
        let toggled = BodyText.applyQuickCommand(doneCmd, in: todoLine, triggerRange: doneRange)
        let mutableTodo = NSMutableString(string: todoLine)
        for patch in toggled.patches.sorted(by: { $0.range.location > $1.range.location }) {
            mutableTodo.replaceCharacters(in: patch.range, with: patch.text)
        }
        #expect((mutableTodo as String) == "- [x] やること")
        // ファンクションキーはショートカットとして拒否される
        #expect(!ShortcutBinding(key: "\u{F700}", command: true).isValid)
        #expect(!ShortcutBinding(key: "\r", command: true).isValid)
    }

    @Test func fencedAndInlineCodeKeepDelimitersAndStopAtTheirBoundaries() throws {
        let source = "題名\n```swift\n# コード\n```\n本文 `let 📝` 続き"
        let text = NSMutableAttributedString(string: source)
        BodyText.normalize(text, selection: NSRange(location: 0, length: text.length))
        for token in ["```swift", "# コード", "`let 📝`", "続き"] {
            let index = (source as NSString).range(of: token).location
            let font = try #require(text.attribute(.font, at: index, effectiveRange: nil) as? NSFont)
            #expect(font.fontDescriptor.symbolicTraits.contains(.monoSpace) == (token != "続き"))
            let hasCodeAttr = (text.attribute(BodyText.codeBlockLine, at: index, effectiveRange: nil) != nil)
                || (text.attribute(BodyText.inlineCodeRange, at: index, effectiveRange: nil) != nil)
            #expect(hasCodeAttr == (token != "続き"))
        }
        #expect(BodyText.body(from: text) == Body([.text(source)]))
    }

    @Test func syntaxVisibilityFollowsSelectedLinesWithoutEditingSource() throws {
        let source = "📝\r\n# 一\n## 二\n### 三\n> 引用 `code`\n本文"
        let ns = source as NSString
        let body = Body([.text(source)])
        let text = BodyText.attributedString(for: body) { _ in nil }
        let tokens = ["# 一", "## 二", "### 三", "> 引用", "`code", "`\n"]
        for selection in [ns.range(of: "三\n> 引用"), NSRange(location: ns.range(of: "一").location, length: 0)] {
            BodyText.decorate(text, selection: selection)
            for (i, token) in tokens.enumerated() {
                let at = ns.range(of: token).location
                let visible = selection.length == 0 ? i == 0 : i >= 2
                let color = text.attribute(.foregroundColor, at: at, effectiveRange: nil) as? NSColor
                let font = try #require(text.attribute(.font, at: at, effectiveRange: nil) as? NSFont)
                #expect(color == (visible ? .secondaryLabelColor : .clear))
                #expect((font.pointSize > 1) == visible)
            }
            #expect(BodyText.body(from: text) == body)
        }
    }

    @Test func fencesFollowBlockSelectionIncludingUnclosedBlockAtEnd() {
        let source = "```swift\nlet a\n```\n本文\n```\n未完\n"
        let ns = source as NSString
        let text = NSMutableAttributedString(string: source)
        for (selection, expected) in [(ns.range(of: "let"), [true, true, false]),
                                      (ns.range(of: "本文"), [false, false, false]),
                                      (NSRange(location: ns.length, length: 0), [false, false, true])] {
            BodyText.normalize(text, selection: selection)
            for (i, token) in ["swift", "```\n本文", "```\n未完"].enumerated() {
                let color = text.attribute(.foregroundColor, at: ns.range(of: token).location, effectiveRange: nil) as? NSColor
                #expect(color == (expected[i] ? .secondaryLabelColor : .clear))
            }
            #expect(text.string == source)
        }
    }

    @Test func pastePrefersMarkdownSourceUnlessRichContentCarriesAnImage() {
        #expect(BodyText.prefersPlainPaste(types: ["public.html", "public.utf8-plain-text"], html: "<h1>題名</h1>"))
        #expect(!BodyText.prefersPlainPaste(types: ["public.png"], html: nil))
        #expect(!BodyText.prefersPlainPaste(types: ["public.html"], html: "<IMG src='image.png'>"))
    }

    @Test func pastedImageIsLeftOutUntilImportedAndCopiesCarryTheSameContent() throws {
        let pasted = NSTextAttachment(data: SampleNote.image, ofType: SampleNote.imageTypeIdentifier)
        let text = NSMutableAttributedString(string: "前")
        text.append(NSAttributedString(attachment: pasted))
        #expect(BodyText.body(from: text) == Body([.text("前")]))
        #expect(BodyText.importable(pasted)?.data == SampleNote.image)

        let copied = try NSKeyedUnarchiver.unarchivedObject(
            ofClass: NSAttributedString.self,
            from: NSKeyedArchiver.archivedData(withRootObject: sample, requiringSecureCoding: true))
        let imageLocation = (sample.string as NSString).range(of: "\u{FFFC}").location
        let attachment = try #require(
            copied?.attribute(.attachment, at: imageLocation, effectiveRange: nil) as? NSTextAttachment)
        #expect(!(attachment is ImageAttachment))
        let content = try #require(BodyText.importable(attachment))
        #expect(AttachmentID(contentOf: content.data) == AttachmentID(contentOf: SampleNote.image))
    }

    @Test func imageAttachmentFitsWithinLineAndHeightLimitInTextKit1() {
        let attachment = ImageAttachment(id: AttachmentID(contentOf: SampleNote.image),
                                         content: (SampleNote.image, SampleNote.imageTypeIdentifier))
        let container = NSTextContainer(size: NSSize(width: 300, height: 1000))
        let bounds = attachment.attachmentBounds(for: container,
                                                 proposedLineFragment: CGRect(x: 0, y: 0, width: 300, height: 20),
                                                 glyphPosition: .zero,
                                                 characterIndex: 0)
        #expect(bounds.width > 0 && bounds.width <= 300)
        #expect(bounds.height > 0 && bounds.height <= 360)
    }

    @Test func typingAttributesMatchLineStyleAndKeepMarkedTextBoldOnTitle() throws {
        // 空のメモの 1 行目は .title なら 22pt 太字、.body なら通常本文
        let emptyTitle = BodyText.typingAttributes(in: "" as NSString, selection: NSRange(location: 0, length: 0), startStyle: .title)
        let emptyTitleFont = try #require(emptyTitle[.font] as? NSFont)
        #expect(emptyTitleFont.pointSize == 22 && emptyTitleFont.fontDescriptor.symbolicTraits.contains(.bold))
        let emptyBody = BodyText.typingAttributes(in: "" as NSString, selection: NSRange(location: 0, length: 0), startStyle: .body)
        let emptyBodyFont = try #require(emptyBody[.font] as? NSFont)
        #expect(!emptyBodyFont.fontDescriptor.symbolicTraits.contains(.bold))

        // タイトル行の末尾は太字、改行後の 2 行目は通常本文
        let twoLines = "題名\n本文" as NSString
        let onTitle = BodyText.typingAttributes(in: twoLines, selection: NSRange(location: 2, length: 0), startStyle: .title)
        let onTitleFont = try #require(onTitle[.font] as? NSFont)
        #expect(onTitleFont.pointSize == 22 && onTitleFont.fontDescriptor.symbolicTraits.contains(.bold))
        #expect(onTitle[.link] == nil && onTitle[BodyText.detectedLink] == nil)

        let onBody = BodyText.typingAttributes(in: twoLines, selection: NSRange(location: 3, length: 0), startStyle: .title)
        let onBodyFont = try #require(onBody[.font] as? NSFont)
        #expect(!onBodyFont.fontDescriptor.symbolicTraits.contains(.bold))

        let trailingNewline = "題名\n" as NSString
        let afterNewline = BodyText.typingAttributes(in: trailingNewline, selection: NSRange(location: 3, length: 0), startStyle: .title)
        let afterNewlineFont = try #require(afterNewline[.font] as? NSFont)
        #expect(!afterNewlineFont.fontDescriptor.symbolicTraits.contains(.bold))

        // 明示的見出し・引用・リスト・閉じていないコードブロック
        let headings = "# 一\n## 二\n### 三\n> 引用\n- 項目\n```swift\n" as NSString
        for (token, expectedSize) in [("# 一", 22), ("## 二", 20), ("### 三", 18)] {
            let loc = headings.range(of: token).location + (token as NSString).length
            let attrs = BodyText.typingAttributes(in: headings, selection: NSRange(location: loc, length: 0), startStyle: .body)
            let font = try #require(attrs[.font] as? NSFont)
            #expect(font.pointSize == CGFloat(expectedSize) && font.fontDescriptor.symbolicTraits.contains(.bold))
        }
        let quoteLoc = headings.range(of: "> 引用").location + 2
        let quoteAttrs = BodyText.typingAttributes(in: headings, selection: NSRange(location: quoteLoc, length: 0), startStyle: .title)
        #expect(quoteAttrs[.foregroundColor] as? NSColor == .secondaryLabelColor)

        let codeAttrs = BodyText.typingAttributes(in: headings, selection: NSRange(location: headings.length, length: 0), startStyle: .title)
        let codeFont = try #require(codeAttrs[.font] as? NSFont)
        #expect(codeFont.fontDescriptor.symbolicTraits.contains(.monoSpace))

        // 1 行目がリストまたは引用なら暗黙タイトルにならない
        let listFirst = BodyText.typingAttributes(in: "- 項目" as NSString, selection: NSRange(location: 4, length: 0), startStyle: .title)
        let listFirstFont = try #require(listFirst[.font] as? NSFont)
        #expect(!listFirstFont.fontDescriptor.symbolicTraits.contains(.bold))

        // 見出し内のインラインコードとチェック済み項目の本文は周囲の装飾と一致する
        let inlineInHeading = "# 見出し `code` 続き" as NSString
        let insideCode = inlineInHeading.range(of: "code").location + 2
        let inlineAttrs = BodyText.typingAttributes(in: inlineInHeading, selection: NSRange(location: insideCode, length: 0), startStyle: .title)
        let inlineFont = try #require(inlineAttrs[.font] as? NSFont)
        #expect(inlineFont.fontDescriptor.symbolicTraits.contains(.monoSpace))
        #expect(!inlineFont.fontDescriptor.symbolicTraits.contains(.bold))

        let checkedLine = "題名\n- [x] 完了" as NSString
        let checkedBody = checkedLine.range(of: "完了").location + 1
        let checkedAttrs = BodyText.typingAttributes(in: checkedLine, selection: NSRange(location: checkedBody, length: 0), startStyle: .title)
        #expect(checkedAttrs[.foregroundColor] as? NSColor == .secondaryLabelColor)
        #expect(checkedAttrs[.strikethroughStyle] as? Int == NSUnderlineStyle.single.rawValue)
    }

    @Test func editorControllerKeepsMarkedTextBoldOnTitleAndPlainOnBody() async throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "BodyTextTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory)
        let library = Library(store: store)
        try await library.newNote()
        let id = try #require(library.selection)
        let session = library.openSession(for: id)
        let controller = EditorController(library: library, session: session)
        let textView = NSTextView(frame: NSRect(x: 0, y: 0, width: 320, height: 200))
        textView.isRichText = true
        textView.delegate = controller
        await controller.load(into: textView)
        let storage = try #require(textView.textStorage)

        // 1. 新規メモ（空）の 1 行目で IME 変換前文字列を入れると 22pt 太字になる
        textView.setMarkedText("ああ", selectedRange: NSRange(location: 2, length: 0), replacementRange: NSRange(location: NSNotFound, length: 0))
        #expect(textView.hasMarkedText())
        let emptyMarkedFont = try #require(storage.attribute(.font, at: textView.markedRange().location, effectiveRange: nil) as? NSFont)
        #expect(emptyMarkedFont.pointSize == 22 && emptyMarkedFont.fontDescriptor.symbolicTraits.contains(.bold))

        // 2. タイトルと本文を確定したあと、2 行目末尾で IME 入力すると通常本文になる
        textView.insertText("題名\n本文", replacementRange: NSRange(location: NSNotFound, length: 0))
        textView.setMarkedText("いい", selectedRange: NSRange(location: 2, length: 0), replacementRange: NSRange(location: NSNotFound, length: 0))
        #expect(textView.hasMarkedText())
        let bodyMarkedFont = try #require(storage.attribute(.font, at: textView.markedRange().location, effectiveRange: nil) as? NSFont)
        #expect(!bodyMarkedFont.fontDescriptor.symbolicTraits.contains(.bold))

        // 3. 確定後に 1 行目のタイトル末尾へカーソルを戻して IME 入力すると 22pt 太字になる
        textView.insertText("いい", replacementRange: NSRange(location: NSNotFound, length: 0))
        textView.setSelectedRange(NSRange(location: 2, length: 0))
        textView.setMarkedText("うう", selectedRange: NSRange(location: 2, length: 0), replacementRange: NSRange(location: NSNotFound, length: 0))
        #expect(textView.hasMarkedText())
        let titleMarkedFont = try #require(storage.attribute(.font, at: textView.markedRange().location, effectiveRange: nil) as? NSFont)
        #expect(titleMarkedFont.pointSize == 22 && titleMarkedFont.fontDescriptor.symbolicTraits.contains(.bold))
    }
}
