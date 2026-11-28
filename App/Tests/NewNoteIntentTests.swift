import Foundation
import SchedaStore
import Testing

// why: 2 つのテストが NewNoteIntent.library を共有するので、並行に実行しない
@MainActor @Suite(.serialized)
struct NewNoteIntentTests {
    @Test func performCreatesOneNoteAndSelectsIt() async throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let library = Library(store: try NoteStore(directory: directory))
        NewNoteIntent.library = library
        defer { NewNoteIntent.library = nil }

        _ = try await NewNoteIntent().perform()
        await library.written()

        #expect(library.notes.count == 1)
        #expect(library.selection != nil)
        #expect(library.selection == library.notes.first?.id)
    }

    @Test func performWithoutALibraryThrowsInsteadOfTerminating() async {
        let error = await #expect(throws: (any Error).self) { try await NewNoteIntent().perform() }
        #expect(error is any CustomLocalizedStringResourceConvertible)
    }
}
