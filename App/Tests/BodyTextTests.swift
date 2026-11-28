import AppKit
import SchedaFixtures
import SchedaModel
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
