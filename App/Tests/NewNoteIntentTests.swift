import Foundation
import SchedaStore
import SQLite3
import Testing

// why: テストが NewNoteIntent.library を共有するので、並行に実行しない
@MainActor @Suite(.serialized)
struct NewNoteIntentTests {
    let directory = FileManager.default.temporaryDirectory.appending(path: "NewNoteIntentTests-\(UUID().uuidString)")

    @Test func performReturnsAfterTheNewNoteIsSavedAndSelected() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let library = Library(store: try NoteStore(directory: directory))
        NewNoteIntent.library = library
        defer { NewNoteIntent.library = nil }

        _ = try await NewNoteIntent().perform()

        let id = try #require(library.selection)
        #expect(try await library.store.note(id) != nil)
        await library.written()
        #expect(library.notes.map(\.id) == [id])
    }

    @Test func performThrowsWhenTheNewNoteIsNotSaved() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let library = Library(store: try NoteStore(directory: directory))
        NewNoteIntent.library = library
        defer { NewNoteIntent.library = nil }
        // 別の接続が書き込みのトランザクションを保持する間、保存の層の書き込みは SQLITE_BUSY で失敗する
        var lock: OpaquePointer?
        defer { sqlite3_close_v2(lock) }
        try #require(sqlite3_open(directory.appending(path: "scheda.sqlite").path, &lock) == SQLITE_OK)
        try #require(sqlite3_exec(lock, "BEGIN IMMEDIATE", nil, nil, nil) == SQLITE_OK)

        let error = await #expect(throws: (any Error).self) { try await NewNoteIntent().perform() }

        #expect(error is any CustomLocalizedStringResourceConvertible)
        #expect(library.selection == nil)
    }

    @Test func performWithoutALibraryThrowsInsteadOfTerminating() async {
        let error = await #expect(throws: (any Error).self) { try await NewNoteIntent().perform() }
        #expect(error is any CustomLocalizedStringResourceConvertible)
    }
}
