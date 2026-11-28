import Foundation
import SchedaStore
import Testing

@MainActor
struct NewNoteIntentTests {
    @Test func performCreatesOneNoteAndSelectsIt() async throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let library = Library(store: try NoteStore(directory: directory))
        // 実行の経路の外では、AppIntents は登録済みの依存を解決しないので、直接設定する
        let intent = NewNoteIntent()
        intent.library = library

        _ = try await intent.perform()
        await library.written()

        #expect(library.notes.count == 1)
        #expect(library.selection != nil)
        #expect(library.selection == library.notes.first?.id)
    }
}
