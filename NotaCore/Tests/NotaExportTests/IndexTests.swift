import Foundation
import NotaFixtures
import NotaModel
import SQLite3
import Testing

struct IndexTests {
    let workspace = Workspace()

    @Test func metadataInMarkdownAndSearchResults() async throws {
        let store = try workspace.open(), id = NoteID()
        _ = try await store.save(text("検索対象"), for: id, basedOn: nil)
        let folder = "仕事: #1\n別部署"
        try await store.updateMetadata(for: id, isPinned: true, folder: folder, agentFlag: "memo-night")
        let sql = "SELECT is_pinned, folder, agent_flag, revision FROM note JOIN note_fts USING (id) WHERE note_fts MATCH '検索対象'"
        _ = try await workspace.export(from: store)
        let saved = try #require(try await store.note(id))
        #expect(try workspace.query(sql) == [["1", folder, "memo-night", saved.revision.description]])
        #expect(try workspace.query("SELECT value FROM meta WHERE key = 'schema_version'") == [["5"]])
        let path = "notes/\(id).md"
        #expect(try workspace.contents(of: path).contains("revision: \(saved.revision)\n"))
        #expect(try workspace.contents(of: path).contains("pinned: true\nfolder: \"仕事: #1\\n別部署\"\nagent_flag: \"memo-night\"\n"))
        try await store.updateMetadata(for: id, isPinned: false, folder: .some(nil), agentFlag: .some(nil))
        _ = try await workspace.export(from: store)
        let clearedNote = try #require(try await store.note(id))
        #expect(try workspace.query(sql) == [["0", nil, nil, clearedNote.revision.description]])
        let cleared = try workspace.contents(of: path)
        for key in ["pinned:", "folder:", "agent_flag:"] { #expect(!cleared.contains(key)) }
    }

    @Test func statusAndLinkAreExportedIndependentlyOfTheLabel() async throws {
        let store = try workspace.open(), id = NoteID()
        _ = try await store.save(text("検索対象"), for: id, basedOn: nil)
        try await store.updateMetadata(for: id, agentStatus: .some(.needsAnswer), sessionLink: .some("https://example.com/s/1"))
        let sql = "SELECT agent_flag, agent_status, session_link FROM note"
        _ = try await workspace.export(from: store)
        #expect(try workspace.query(sql) == [[nil, "needs_answer", "https://example.com/s/1"]])
        let path = "notes/\(id).md"
        #expect(try workspace.contents(of: path).contains("agent_status: needs_answer\nsession_link: \"https://example.com/s/1\"\n"))
        try await store.updateMetadata(for: id, agentStatus: .some(nil), sessionLink: .some(nil))
        _ = try await workspace.export(from: store)
        #expect(try workspace.query(sql) == [[nil, nil, nil]])
        let cleared = try workspace.contents(of: path)
        for key in ["agent_status:", "session_link:"] { #expect(!cleared.contains(key)) }
    }

    @Test("E10 別の SQLite の接続が index.sqlite を読み取り専用で開き、3 文字以上の日本語の検索語で note_fts から、2 文字の検索語で instr から、メモの ID と Markdown のパスを取得できる。パスのファイルが存在する")
    func search() async throws {
        let store = try workspace.open()
        let sample = NoteID()
        _ = try await store.save(SampleNote.body, for: sample, basedOn: nil)
        _ = try await store.save(text("別のメモ"), for: NoteID(), basedOn: nil)
        _ = try await workspace.export(from: store)

        let fts = "SELECT note.id, note.path FROM note_fts JOIN note ON note.id = note_fts.id WHERE note_fts MATCH ?"
        let byTrigram = try workspace.query(fts, "\"来週の\"")
        let byInstr = try workspace.query("SELECT id, path FROM note WHERE instr(body, ?) > 0", "牛乳")

        let expected: [[String?]] = [[sample.description, "notes/\(sample).md"]]
        #expect(byTrigram == expected)
        #expect(byInstr == expected)
        #expect(try workspace.query(fts, "\"牛乳\"").isEmpty)
        let path = try #require(byInstr.first?[1])
        #expect(FileManager.default.fileExists(atPath: workspace.file(path).path))
        let hint = try workspace.query("SELECT value FROM meta WHERE key = 'search_hint'")
        #expect(hint.first?.first??.contains("instr") == true)
    }

    @Test("E11 再実行の後の index.sqlite に、削除したメモの行が無く、-wal と -shm のファイルが存在しない")
    func rebuilt() async throws {
        let store = try workspace.open()
        let deleted = NoteID(), kept = NoteID()
        _ = try await store.save(text("削除するメモ"), for: deleted, basedOn: nil)
        _ = try await store.save(text("残すメモ"), for: kept, basedOn: nil)
        _ = try await workspace.export(from: store)
        try await store.delete(deleted)

        _ = try await workspace.export(from: store)

        let files: Set = [".nota-export", "attachments", "index.sqlite", "notes"]
        #expect(try workspace.names(in: "") == files)
        #expect(try workspace.query("SELECT id FROM note") == [[kept.description]])
        #expect(try workspace.query("SELECT id FROM note_fts") == [[kept.description]])
        #expect(try workspace.query("PRAGMA journal_mode") == [["delete"]])
        #expect(try workspace.names(in: "") == files)
    }
    @Test("E14 本文の途中に NUL があっても、索引の本文は後続の文字を保持する")
    func embeddedNUL() async throws {
        let store = try workspace.open()
        _ = try await store.save(text("before\u{0}after の文字"), for: NoteID(), basedOn: nil)
        _ = try await workspace.export(from: store)

        #expect(try workspace.query("SELECT count(*) FROM note WHERE instr(body, ?) > 0", "after の") == [["1"]])
        #expect(try workspace.query("SELECT count(*) FROM note_fts WHERE note_fts MATCH ?", "\"after\"") == [["1"]])
    }

    @Test("E16 再実行の前から開いている読み取りの接続が、再実行の後に新しい内容を読める")
    func openReaderSeesNewContent() async throws {
        let store = try workspace.open()
        let id = NoteID()
        _ = try await store.save(text("最初の本文"), for: id, basedOn: nil)
        _ = try await workspace.export(from: store)
        var reader: OpaquePointer?
        defer { sqlite3_close_v2(reader) }
        #expect(sqlite3_open_v2(workspace.file("index.sqlite").path, &reader, SQLITE_OPEN_READONLY, nil) == SQLITE_OK)
        func body() -> String? {
            var statement: OpaquePointer?
            defer { sqlite3_finalize(statement) }
            guard sqlite3_prepare_v2(reader, "SELECT body FROM note", -1, &statement, nil) == SQLITE_OK,
                  sqlite3_step(statement) == SQLITE_ROW else { return nil }
            return sqlite3_column_text(statement, 0).map { String(cString: $0) }
        }
        #expect(body() == "最初の本文")

        let first = try #require(try await store.note(id))
        _ = try await store.save(text("編集の後の本文"), for: id, basedOn: first.revision)
        _ = try await workspace.export(from: store)

        #expect(body() == "編集の後の本文")
    }

    private func link(_ id: NoteID, _ stored: String = "旧") -> Run { .link(text: stored, url: NoteLink.url(for: id)) }

    @Test func edgesForLinksParentsBothAndDeletedNotes() async throws {
        let store = try workspace.open()
        let target = NoteID(), linker = NoteID(), child = NoteID(), both = NoteID(), gone = NoteID()
        _ = try await store.save(text("対象メモ"), for: target, basedOn: nil)
        _ = try await store.save(Body([.text("参照 "), link(target), .text(" と "), link(target)]), for: linker, basedOn: nil)
        _ = try await store.save(text("子"), for: child, basedOn: nil, parentID: target)
        _ = try await store.save(Body([link(target)]), for: both, basedOn: nil, parentID: target)
        _ = try await store.save(Body([link(target)]), for: gone, basedOn: nil, parentID: target)
        try await store.delete(gone)
        _ = try await workspace.export(from: store)

        let rows = try workspace.query("SELECT src_id, kind FROM edge WHERE dst_id = ?", target.description)
        let expected: Set<[String?]> = [[linker.description, "link"], [child.description, "parent"],
                                        [both.description, "link"], [both.description, "parent"]]
        #expect(rows.count == expected.count && Set(rows) == expected)
        #expect(try workspace.query("SELECT parent_id FROM note WHERE id = ?", child.description) == [[target.description]])
        #expect(try workspace.query("SELECT parent_id FROM note WHERE id = ?", target.description) == [[nil]])
    }

    @Test func linkTitlesAreResolvedInMarkdownAndIndex() async throws {
        let store = try workspace.open()
        let target = NoteID(), linker = NoteID()
        _ = try await store.save(text("現在のタイトル\n本文"), for: target, basedOn: nil)
        _ = try await store.save(Body([.text("見出し "), link(target, "古い名前")]), for: linker, basedOn: nil)
        _ = try await workspace.export(from: store)

        #expect(try workspace.contents(of: "notes/\(linker).md").contains("[現在のタイトル](<nota://notes/\(target)>)"))
        #expect(try workspace.query("SELECT title FROM note WHERE id = ?", linker.description) == [["見出し 現在のタイトル"]])
    }
}
