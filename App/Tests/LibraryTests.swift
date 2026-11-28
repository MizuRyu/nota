import Foundation
import SchedaModel
import SchedaStore
import Testing

/// 編集画面の読み込み、同期の適用、編集画面の保存の順序。編集画面は Library の note と didLoad で読み込み、edit で入力を渡す
@MainActor
struct LibraryTests {
    let directory = FileManager.default.temporaryDirectory.appending(path: "LibraryTests-\(UUID().uuidString)")

    /// 送信が受理されたメモを選択し、編集画面が読み込んだ状態
    private func loadedNote(reload: @escaping () -> Void = {}) async throws -> (Library, NoteStore, Note) {
        let store = try NoteStore(directory: directory)
        let library = Library(store: store)
        library.newNote()
        await library.written()
        let id = try #require(library.selection)
        guard case .note(let sent, _)? = try await store.beginSend(.note(id)) else {
            Issue.record("新規のメモが送信待ちでない")
            throw CancellationError()
        }
        #expect(try await store.applyServer(sent, systemFields: Data("system-fields-1".utf8)) == .tookServer)
        let loaded = try #require(await library.note(id))
        library.didLoad(loaded, reload: reload)
        return (library, store, loaded)
    }

    /// 他の端末の編集を同期が適用する
    private func applyServerEdit(of note: Note, _ text: String, in store: NoteStore) async throws -> Note {
        let server = Note(id: note.id, body: Body([.text(text)]), revision: RevisionID(), createdAt: note.createdAt,
                          modifiedAt: note.modifiedAt.addingTimeInterval(60))
        #expect(try await store.applyServer(server, systemFields: Data("system-fields-2".utf8)) == .tookServer)
        return server
    }

    @Test func savingAnEditOfAVersionReplacedBySyncKeepsTheServerBodyAndSelectsACopy() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let (library, store, loaded) = try await loadedNote()
        let server = try await applyServerEdit(of: loaded, "他の端末の編集", in: store)

        library.edit(Body([.text("端末の編集")]), of: loaded.id)
        library.flush()
        await library.written()

        #expect(try await store.note(loaded.id) == server)
        let copyID = try #require(library.selection)
        #expect(copyID != loaded.id)
        let copy = try #require(try await store.note(copyID))
        #expect(copy.body == Body([.text("端末の編集")]))
        #expect(copy.conflict?.originalID == loaded.id)

        // 同じ編集画面の続きの入力は、別の複製を作らずに同じ複製に保存する
        library.edit(Body([.text("端末の編集の続き")]), of: loaded.id)
        library.flush()
        await library.written()
        #expect(try await store.note(copyID)?.body == Body([.text("端末の編集の続き")]))
        #expect(try await store.note(loaded.id) == server)
        #expect(library.notes.count == 2)
    }

    @Test func syncThatReplacesTheLoadedVersionReloadsTheEditorOnlyWithoutUnsavedInput() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        var reloads = 0
        let (library, store, loaded) = try await loadedNote { reloads += 1 }

        await library.syncDidApply()
        #expect(reloads == 0)

        let server = try await applyServerEdit(of: loaded, "他の端末の編集", in: store)
        await library.syncDidApply()
        #expect(reloads == 1)

        // 読み直した編集画面に未保存の入力がある間は、読み直さない
        library.didLoad(server) { reloads += 1 }
        _ = try await applyServerEdit(of: server, "他の端末の 2 回目の編集", in: store)
        library.edit(Body([.text("端末の編集")]), of: loaded.id)
        await library.syncDidApply()
        #expect(reloads == 1)
        library.flush()
        await library.written()
    }
}
