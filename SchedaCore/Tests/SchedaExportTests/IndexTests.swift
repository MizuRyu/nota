import Foundation
import SchedaFixtures
import SchedaModel
import Testing

struct IndexTests {
    let workspace = Workspace()

    @Test("E10 別の SQLite の接続が index.sqlite を読み取り専用で開き、3 文字以上の日本語の検索語で note_fts から、2 文字の検索語で instr から、メモの ID と Markdown のパスを取得できる。パスのファイルが存在する")
    func search() async throws {
        let store = try workspace.open()
        let sample = NoteID()
        try await store.save(SampleNote.body, for: sample)
        try await store.save(text("別のメモ"), for: NoteID())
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
        try await store.save(text("削除するメモ"), for: deleted)
        try await store.save(text("残すメモ"), for: kept)
        _ = try await workspace.export(from: store)
        try await store.delete(deleted)

        _ = try await workspace.export(from: store)

        let files: Set = ["attachments", "index.sqlite", "notes"]
        #expect(try workspace.names(in: "") == files)
        #expect(try workspace.query("SELECT id FROM note") == [[kept.description]])
        #expect(try workspace.query("SELECT id FROM note_fts") == [[kept.description]])
        #expect(try workspace.query("PRAGMA journal_mode") == [["delete"]])
        #expect(try workspace.names(in: "") == files)
    }
}
