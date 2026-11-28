import Foundation
import SchedaFixtures
import SchedaModel
import Testing

struct SampleNoteTests {
    @Test("T02 見本のメモの JSON の往復で、テキスト、画像、リンクの順序と値が一致する")
    func jsonRoundTrip() throws {
        let body = SampleNote.body
        let decoded = try Body(json: body.json(), formatVersion: Body.formatVersion)

        #expect(decoded == body)
        #expect(decoded.runs.map(kind) == ["text", "image", "text", "link", "text"])
        #expect(decoded.attachmentIDs == [AttachmentID(contentOf: SampleNote.image)])
    }

    private func kind(_ run: Run) -> String {
        switch run {
        case .text: "text"
        case .image: "image"
        case .link: "link"
        }
    }
}
