import Foundation
import SchedaModel
import SchedaStore
import Testing

/// テストごとの一時ディレクトリ。ディレクトリは NoteStore が作成し、インスタンスの破棄で消去する
final class Workspace: Sendable {
    let directory = FileManager.default.temporaryDirectory
        .appending(path: "SchedaStoreTests-\(UUID().uuidString)", directoryHint: .isDirectory)

    deinit { try? FileManager.default.removeItem(at: directory) }

    func open() throws -> NoteStore { try NoteStore(directory: directory) }

    var database: URL { directory.appending(path: "scheda.sqlite") }

    func contents(of subdirectory: String) throws -> [String] {
        try FileManager.default.contentsOfDirectory(atPath: directory.appending(path: subdirectory).path).sorted()
    }
}

let systemFields = Data("system-fields-1".utf8)
let date = Date(timeIntervalSince1970: 1_764_000_000.123_456)

func text(_ string: String) -> Body { Body([.text(string)]) }

/// 他の端末がサーバーに保存した版
func serverEdit(of note: Note, _ string: String, deleted: Bool = false) -> Note {
    Note(id: note.id, body: text(string), revision: RevisionID(), createdAt: note.createdAt,
         modifiedAt: note.modifiedAt.addingTimeInterval(60), deletedAt: deleted ? date : nil)
}

/// 送信を開始し、サーバーがその版を受理した結果を適用する
@discardableResult
func acceptSend(of id: NoteID, in store: NoteStore, systemFields: Data = systemFields) async throws -> Note {
    guard case .note(let sent, _)? = try await store.beginSend(.note(id)) else {
        Issue.record("送信待ちでない")
        throw CancellationError()
    }
    #expect(try await store.applyServer(sent, systemFields: systemFields) == .tookServer)
    return sent
}

func savedNote(_ id: NoteID, in store: NoteStore) async throws -> Note {
    try #require(try await store.note(id))
}
