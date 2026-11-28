import Foundation
import SchedaModel
import Testing

struct BodyTests {
    let url = URL(string: "https://example.com/a")!
    let imageID = AttachmentID(contentOf: Data("image".utf8))

    @Test("T01 Body.init が隣接するテキストを結合し、空のテキストを除去する")
    func normalization() {
        let body = Body([
            .text("a"), .text(""), .text("b"), .image(imageID), .text(""), .text("c"),
            .link(text: "", url: url),
        ])
        #expect(body.runs == [
            .text("ab"), .image(imageID), .text("c"), .link(text: "https://example.com/a", url: url),
        ])
        #expect(Body([.text(""), .text("")]) == .empty)
    }

    @Test("T03 未知のキーは malformed、新しい版は unsupportedFormat になる")
    func rejection() {
        #expect(throws: BodyError.malformed) {
            try Body(json: Data(#"[{"text":"a","bold":"1"}]"#.utf8), formatVersion: 1)
        }
        #expect(throws: BodyError.malformed) {
            try Body(json: Data(#"[{"video":"a"}]"#.utf8), formatVersion: 1)
        }
        #expect(throws: BodyError.malformed) {
            try Body(json: Data(#"[{"link":"https://example.com/a"}]"#.utf8), formatVersion: 1)
        }
        #expect(throws: BodyError.malformed) {
            try Body(json: Data(#"{"text":"a"}"#.utf8), formatVersion: 1)
        }
        #expect(throws: BodyError.unsupportedFormat(2)) {
            try Body(json: Data("[]".utf8), formatVersion: 2)
        }
    }

    @Test("title は空白でない最初の行、attachmentIDs は出現順で重複が無い")
    func derivedValues() {
        let other = AttachmentID(contentOf: Data("other".utf8))
        let body = Body([
            .text(" \n\n  買う物  \n牛乳"), .image(imageID), .image(other), .image(imageID),
            .link(text: "店", url: url),
        ])
        #expect(body.title == "買う物")
        #expect(body.attachmentIDs == [imageID, other])
        #expect(body.searchText.contains("牛乳店"))
        #expect(body.searchText.contains("https://example.com/a"))
        #expect(Body.empty.title == "")
    }
}
