import Foundation
import NotaModel
import Testing

struct ExtractTests {
    let url = URL(string: "https://example.com/a")!
    let imageID = AttachmentID(contentOf: Data("image".utf8))

    @Test("テキストだけの本文から範囲を切り出すと、残りと切り出しに分かれ、挿入位置は範囲の始点になる")
    func textOnly() {
        let result = Body([.text("abcdef")]).extract(range: 2..<4)
        #expect(result.rest.runs == [.text("abef")])
        #expect(result.extracted.runs == [.text("cd")])
        #expect(result.insertionOffset == 2)
        #expect(result.rest.inserting(.link(text: "cd", url: url), atOffset: result.insertionOffset).runs
                == [.text("ab"), .link(text: "cd", url: url), .text("ef")])
    }

    @Test("範囲内の画像は切り出し側に移り、範囲の外の画像は残る")
    func images() {
        let other = AttachmentID(contentOf: Data("other".utf8))
        let body = Body([.text("ab"), .image(imageID), .text("cd"), .image(other), .text("ef")])
        let result = body.extract(range: 1..<4)
        #expect(result.extracted.runs == [.text("b"), .image(imageID), .text("cd")])
        #expect(result.rest.runs == [.text("a"), .image(other), .text("ef")] )
        #expect(result.insertionOffset == 1)
    }

    @Test("範囲の始点にある画像は切り出し、終点にある画像は残す")
    func imageAtEdges() {
        let body = Body([.text("ab"), .image(imageID), .text("cd")])
        #expect(body.extract(range: 2..<3).extracted.runs == [.image(imageID), .text("c")])
        #expect(body.extract(range: 0..<2).rest.runs == [.image(imageID), .text("cd")])
    }

    @Test("範囲と重なるリンクは原子的に全体を切り出し、挿入位置はリンクの始点になる")
    func linkIsAtomic() {
        let body = Body([.text("ab"), .link(text: "LINK", url: url), .text("cd")])
        let result = body.extract(range: 4..<7)
        #expect(result.extracted.runs == [.link(text: "LINK", url: url), .text("c")])
        #expect(result.rest.runs == [.text("abd")])
        #expect(result.insertionOffset == 2)
        let touching = body.extract(range: 0..<2)
        #expect(touching.rest.runs == [.link(text: "LINK", url: url), .text("cd")])
    }

    @Test("範囲端: 全体・空の範囲・範囲外は本文の長さに収める")
    func edges() {
        let body = Body([.text("abc")])
        let all = body.extract(range: 0..<3)
        #expect(all.rest == .empty && all.extracted == body && all.insertionOffset == 0)
        let empty = body.extract(range: 1..<1)
        #expect(empty.rest == body && empty.extracted == .empty)
        let beyond = body.extract(range: 2..<100)
        #expect(beyond.rest.runs == [.text("ab")] && beyond.extracted.runs == [.text("c")])
        #expect(body.extract(range: 5..<9).extracted == .empty)
    }

    @Test("範囲は UTF-16 で数え、サロゲートペアの内側の端は手前に丸める")
    func utf16() {
        let body = Body([.text("a😀b")])
        let result = body.extract(range: 1..<3)
        #expect(result.extracted.runs == [.text("😀")] && result.rest.runs == [.text("ab")])
        let inside = body.extract(range: 2..<4)
        #expect(inside.extracted.runs == [.text("😀b")] && inside.rest.runs == [.text("a")])
    }

    @Test("空白だけの選択は blank、画像かリンクを含めば blank ではない")
    func blank() {
        let body = Body([.text("a \n b"), .image(imageID), .link(text: "L", url: url)])
        #expect(body.isBlank(range: 1..<4))
        #expect(body.isBlank(range: 0..<0))
        #expect(!body.isBlank(range: 0..<2))
        #expect(!body.isBlank(range: 4..<5))
        #expect(!body.isBlank(range: 5..<6))
    }

    @Test("Body.init の正規化はリンク run を結合も分割もせずに保持する")
    func linkSurvivesNormalization() {
        let link = Run.link(text: "ab", url: url)
        let body = Body([.text("x"), link, link, .text(""), .text("y"), .text("z")])
        #expect(body.runs == [.text("x"), link, link, .text("yz")])
    }
}
