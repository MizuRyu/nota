import Foundation
import NotaModel
import Testing

struct NoteLinkTests {
    let id = NoteID()

    @Test("nota://notes/<id> の URL と NoteID が往復し、別の形の URL は nil になる")
    func url() {
        let url = NoteLink.url(for: id)
        #expect(url.absoluteString == "nota://notes/\(id.description)")
        #expect(NoteLink.noteID(from: url) == id)
        #expect(NoteLink.noteID(from: URL(string: "https://example.com/notes/\(id.description)")!) == nil)
        #expect(NoteLink.noteID(from: URL(string: "nota://notes/not-an-id")!) == nil)
        #expect(NoteLink.noteID(from: URL(string: "nota://other/\(id.description)")!) == nil)
    }

    @Test("表示名は現在のタイトルで、20 文字を超える分は切り詰める")
    func title() {
        let url = NoteLink.url(for: id)
        #expect(NoteLink.displayTitle(of: url, storedText: "古い名前") { _ in Body([.text("\n 買い物\n牛乳")]) } == "買い物")
        let long = String(repeating: "あ", count: 30)
        #expect(NoteLink.displayTitle(of: url, storedText: "x") { _ in Body([.text(long)]) }
                == String(repeating: "あ", count: 20))
    }

    @Test("メモが解決できない、またはタイトルが空の時は、保存済みの表示名を使う")
    func fallback() {
        let url = NoteLink.url(for: id)
        #expect(NoteLink.displayTitle(of: url, storedText: "保存名") { _ in nil } == "保存名")
        #expect(NoteLink.displayTitle(of: url, storedText: "保存名") { _ in .empty } == "保存名")
        #expect(NoteLink.displayTitle(of: URL(string: "https://example.com")!, storedText: "保存名") { _ in text() } == "保存名")
    }

    func text() -> Body { Body([.text("本文")]) }
}
