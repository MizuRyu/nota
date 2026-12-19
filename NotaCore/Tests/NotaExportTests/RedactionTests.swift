import Foundation
@testable import NotaExport
import NotaModel
import NotaStore
import Testing

struct RedactionTests {
    let workspace = Workspace()
    // 検出器の試験と同じく、完成形をソースに書かず実行時に連結する（secret scanning に掛からないようにする）
    let github = "gh" + "p_" + String(repeating: "aB3dE6", count: 6)
    let aws = "AK" + "IA" + "ABCDEFGH12345678"
    let commit = "0123456789abcdef0123456789abcdef01234567"

    private func allExportedText() throws -> String {
        var text = ""
        for name in try workspace.names(in: "notes") { text += try workspace.contents(of: "notes/\(name)") }
        text += String(decoding: try Data(contentsOf: workspace.file("index.sqlite")), as: UTF8.self)
        return text
    }

    @Test("R01 書き出した Markdown と索引に秘密の元の値が残らず、伏せ字が入る。UUID・リンク・commit ID・URL は伏せない")
    func redactsExport() async throws {
        let store = try workspace.open()
        let target = NoteID(), source = NoteID()
        _ = try await store.save(text("リンク先"), for: target, basedOn: nil)
        let body = Body([
            .text("\(github) の件\n鍵 \(aws) と \(commit) と https://example.com/a/b と id \(UUID().uuidString)\n"),
            .link(text: "リンク先", url: NoteLink.url(for: target)),
        ])
        _ = try await store.save(body, for: source, basedOn: nil)

        _ = try await workspace.export(from: store)

        let everything = try allExportedText()
        #expect(!everything.contains(github))
        #expect(!everything.contains(aws))
        let document = try workspace.contents(of: "notes/\(source).md")
        #expect(document.contains("⟦secret:1⟧") && document.contains("⟦secret:2⟧"))
        #expect(document.contains(commit) && document.contains("https://example.com/a/b"))
        #expect(document.contains("nota://notes/\(target)"))
        #expect(try workspace.query("SELECT title FROM note WHERE id = ?", source.description) == [["⟦secret:1⟧ の件"]])
        #expect(try workspace.query("SELECT instr(body, '⟦secret:2⟧') > 0 FROM note WHERE id = ?", source.description) == [["1"]])
        #expect(try workspace.query("SELECT id FROM note_fts WHERE note_fts MATCH '\"secret:1\"'") == [[source.description]])
        #expect(try workspace.query("SELECT src_id, dst_id, kind FROM edge") == [[source.description, target.description, "link"]])
    }

    @Test("R02 NoteStore から読む本文は平文のままである")
    func storeKeepsPlainText() async throws {
        let store = try workspace.open()
        let id = NoteID()
        _ = try await store.save(text(github), for: id, basedOn: nil)

        _ = try await workspace.export(from: store)

        let stored = try await store.notes().first { $0.id == id }
        #expect(stored?.body.plainText == github)
    }

    @Test("R03 伏せ字化前の書き出しがあっても、次の書き出しで Markdown と索引が書き直される")
    func rewritesPlainExport() async throws {
        let store = try workspace.open()
        let id = NoteID()
        _ = try await store.save(text(github), for: id, basedOn: nil)
        _ = try await workspace.export(from: store)
        // 旧版の書き出しを再現する: 元の値を含む Markdown
        try Data("---\nid: \(id)\n---\n\(github)".utf8).write(to: workspace.file("notes/\(id).md"))

        let summary = try await workspace.export(from: store)

        #expect(summary.written == 1)
        #expect(try workspace.contents(of: "notes/\(id).md").contains("⟦secret:1⟧"))
        #expect(!(try allExportedText()).contains(github))
    }

    @Test("R04 複数の run にまたがる秘密の番号は本文の全体で通し番号になる")
    func numbering() {
        let body = redacted(Body([.text(github), .link(text: aws, url: URL(string: "https://example.com")!), .text(" " + github)]))
        #expect(body.plainText == "⟦secret:1⟧⟦secret:2⟧ ⟦secret:3⟧")
    }
}
