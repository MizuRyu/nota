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

    @Test("R04 text の秘密は本文の全体で通し番号になり、link の表示名の秘密は番号の無い伏せ字になる")
    func numbering() {
        let body = SecretRedactor.redact(Body([.text(github), .link(text: aws, url: URL(string: "https://example.com")!), .text(" " + github)]))
        #expect(body.body.plainText == "⟦secret:1⟧⟦secret⟧ ⟦secret:2⟧")
        #expect(body.secrets == [github, github])
    }

    @Test("R05 リンクを挟む本文を書き出しから読み、同じ版で全文を書き戻すと、伏せ字が元の値に戻る")
    func multiRunWriteBack() async throws {
        let store = try workspace.open()
        let id = NoteID()
        let body = Body([.text(github), .link(text: aws, url: URL(string: "https://example.com")!), .text(" " + github)])
        _ = try await store.save(body, for: id, basedOn: nil)
        _ = try await workspace.export(from: store)
        let exported = try #require(try workspace.contents(of: "notes/\(id).md").components(separatedBy: "---\n").last)
        #expect(exported.hasPrefix("⟦secret:1⟧[⟦secret⟧]") && exported.hasSuffix(" ⟦secret:2⟧"))

        let revision = try #require(try await store.note(id)).revision
        let result = try await store.perform(.update(id: id, baseRevision: revision, text: exported + "確認済み"), requestID: UUID())

        #expect(result.status == .saved)
        let restored = try #require(try await store.note(id)).body.plainText
        #expect(restored.hasPrefix(github + "[⟦secret⟧]") && restored.hasSuffix(" \(github)確認済み"))
    }

    @Test("R06 リンクの表示名に入るリンク先の題名は、切り詰める前に伏せる")
    func linkTitleIsMaskedBeforeTruncation() async throws {
        let store = try workspace.open()
        let target = NoteID(), source = NoteID()
        _ = try await store.save(text(github + " の件"), for: target, basedOn: nil)
        _ = try await store.save(Body([.link(text: "件", url: NoteLink.url(for: target))]), for: source, basedOn: nil)

        _ = try await workspace.export(from: store)

        #expect(try workspace.contents(of: "notes/\(source).md").contains("[⟦secret⟧ の件]"))
        #expect(!(try allExportedText()).contains(String(github.prefix(12))))
    }

    @Test("R07 以前の版が平文の行を書いた索引も、次の書き出しの後はファイルのどこにも元の値が残らない")
    func rewritesPlainIndex() async throws {
        let store = try workspace.open()
        let id = NoteID()
        _ = try await store.save(text("メモ"), for: id, basedOn: nil)
        _ = try await workspace.export(from: store)
        try workspace.write(index: "UPDATE note SET title = ?1, body = ?1", github)
        // why: 新しい索引で上書きされない量の空きページを作る。少量だと書き直しで同じページが再利用され、残存を検出できない
        try workspace.write(index: "INSERT INTO note_fts (id, title, body) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 300) SELECT i, ?1, ?1 FROM n", github)
        #expect((try allExportedText()).contains(github))

        _ = try await workspace.export(from: store)

        #expect(!(try allExportedText()).contains(github))
    }
}
