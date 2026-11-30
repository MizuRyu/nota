import AppKit
import NotaFixtures
import NotaModel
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
        let source = " \r\n題名📝\n# 一\n## 二\n### 三\n本文"
        let body = Body([.text(source)])
        let text = BodyText.attributedString(for: body) { _ in nil }
        for (token, size) in [("題名", 22), ("一", 22), ("二", 20), ("三", 18)] {
            let index = (source as NSString).range(of: token).location
            let font = try #require(text.attribute(.font, at: index, effectiveRange: nil) as? NSFont)
            #expect(font.pointSize == CGFloat(size) && font.fontDescriptor.symbolicTraits.contains(.bold))
        }
        #expect(BodyText.body(from: text) == body)
    }

    @Test func quotedAndListLinesHaveIndentAndRemovingMarkersRestoresNormalText() throws {
        let text = NSMutableAttributedString(string: "題名\n> 引用\n- [x] 完了\n* 項目")
        BodyText.normalize(text)
        for marker in ["> ", "- ", "* "] {
            let index = (text.string as NSString).range(of: marker).location
            let paragraph = try #require(text.attribute(.paragraphStyle, at: index, effectiveRange: nil) as? NSParagraphStyle)
            #expect(paragraph.headIndent > 0)
            if marker == "> " { #expect(text.attribute(.foregroundColor, at: index + 2, effectiveRange: nil) as? NSColor == .secondaryLabelColor) }
        }
        text.deleteCharacters(in: NSRange(location: 3, length: 2))
        BodyText.normalize(text)
        #expect(text.attribute(.paragraphStyle, at: 3, effectiveRange: nil) == nil)
    }

    @Test func fencedAndInlineCodeKeepDelimitersAndStopAtTheirBoundaries() throws {
        let source = "題名\n```swift\n# コード\n```\n本文 `let 📝` 続き"
        let text = NSMutableAttributedString(string: source)
        BodyText.normalize(text, selection: NSRange(location: 0, length: text.length))
        for token in ["```swift", "# コード", "`let 📝`", "続き"] {
            let index = (source as NSString).range(of: token).location
            let font = try #require(text.attribute(.font, at: index, effectiveRange: nil) as? NSFont)
            #expect(font.fontDescriptor.symbolicTraits.contains(.monoSpace) == (token != "続き"))
            #expect((text.attribute(.backgroundColor, at: index, effectiveRange: nil) != nil) == (token != "続き"))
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
}
