import Foundation
@testable import NotaExport
import NotaFixtures
import NotaModel
import NotaStore
import Testing

struct ExportTests {
    let workspace = Workspace()
    let image = AttachmentID(contentOf: SampleNote.image)

    @Test("E04 書き出しで、実体が未受信の画像は missing-attachment のコメントになり、件数に数えられる")
    func missingAttachmentFile() async throws {
        let store = try workspace.open()
        let id = NoteID()
        _ = try await store.save(SampleNote.body, for: id, basedOn: nil)

        let summary = try await workspace.export(from: store)

        #expect(summary == ExportSummary(notes: 1, written: 1, removed: 0, missingAttachments: 1))
        let document = try workspace.contents(of: "notes/\(id).md")
        #expect(document.contains("<!-- missing-attachment: \(image) -->"))
        #expect(!document.contains("!["))
        #expect(try workspace.names(in: "attachments").isEmpty)
    }

    @Test("E05 書き出しの後に、notes/ のファイルの集合が削除済みでないメモの ID の集合と一致し、画像のファイルが attachments/ に存在して内容が一致する")
    func files() async throws {
        let store = try workspace.open()
        _ = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
        let sample = NoteID(), plain = NoteID(), deleted = NoteID()
        _ = try await store.save(SampleNote.body, for: sample, basedOn: nil)
        _ = try await store.save(text("別のメモ"), for: plain, basedOn: nil)
        _ = try await store.save(text("削除したメモ"), for: deleted, basedOn: nil)
        try await store.delete(deleted)

        let summary = try await workspace.export(from: store)

        #expect(summary == ExportSummary(notes: 2, written: 3, removed: 0, missingAttachments: 0))
        #expect(try workspace.names(in: "notes") == ["\(sample).md", "\(plain).md"])
        #expect(try workspace.names(in: "attachments") == ["\(image).png"])
        #expect(try Data(contentsOf: workspace.file("attachments/\(image).png")) == SampleNote.image)
        #expect(try workspace.contents(of: "notes/\(sample).md").contains("![](../attachments/\(image).png)"))
    }

    @Test("E06 内容が変化していない再実行は written が 0 で、ファイルの更新時刻が変化しない")
    func unchanged() async throws {
        let store = try workspace.open()
        _ = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
        _ = try await store.save(SampleNote.body, for: NoteID(), basedOn: nil)
        _ = try await workspace.export(from: store)
        try workspace.backdate()
        let before = try workspace.modificationDates()

        let summary = try await workspace.export(from: store)

        #expect(summary == ExportSummary(notes: 1, written: 0, removed: 0, missingAttachments: 0))
        #expect(before.count == 2)
        #expect(try workspace.modificationDates() == before)
    }

    @Test("E18 字下げを文字参照にしない旧形式のファイルは、次の書き出しで 1 回だけ書き直され、その次の再実行では written が 0 になる")
    func legacyIndentation() async throws {
        let store = try workspace.open()
        let id = NoteID()
        _ = try await store.save(text("段落\n\n    字下げ\n\tタブ"), for: id, basedOn: nil)
        _ = try await workspace.export(from: store)
        let current = try workspace.contents(of: "notes/\(id).md")
        let legacy = current.replacing("&#32;", with: " ").replacing("&#9;", with: "\t")
        #expect(legacy != current)
        try Data(legacy.utf8).write(to: workspace.file("notes/\(id).md"))
        try workspace.backdate()

        let first = try await workspace.export(from: store)

        #expect(first == ExportSummary(notes: 1, written: 1, removed: 0, missingAttachments: 0))
        #expect(try workspace.contents(of: "notes/\(id).md") == current)
        try workspace.backdate()
        let before = try workspace.modificationDates()

        let second = try await workspace.export(from: store)

        #expect(second == ExportSummary(notes: 1, written: 0, removed: 0, missingAttachments: 0))
        #expect(try workspace.modificationDates() == before)
    }

    @Test("E07 メモの編集の後の再実行で、そのメモのファイルだけが更新され、古い本文が残らない")
    func edited() async throws {
        let store = try workspace.open()
        let edited = NoteID(), other = NoteID()
        _ = try await store.save(text("古い本文"), for: edited, basedOn: nil)
        _ = try await store.save(text("別のメモ"), for: other, basedOn: nil)
        _ = try await workspace.export(from: store)
        try workspace.backdate()

        let old = try #require(try await store.note(edited))
        _ = try await store.save(text("新しい本文"), for: edited, basedOn: old.revision)
        let summary = try await workspace.export(from: store)

        #expect(summary == ExportSummary(notes: 2, written: 1, removed: 0, missingAttachments: 0))
        let dates = try workspace.modificationDates()
        #expect(dates["notes/\(edited).md"] != past)
        #expect(dates["notes/\(other).md"] == past)
        let document = try workspace.contents(of: "notes/\(edited).md")
        #expect(document.contains("新しい本文"))
        #expect(!document.contains("古い本文"))
    }

    @Test("E08 メモの削除の後の再実行で、そのメモのファイルと、参照されなくなった画像のファイルが削除される")
    func deleted() async throws {
        let store = try workspace.open()
        _ = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
        let deleted = NoteID(), kept = NoteID()
        _ = try await store.save(SampleNote.body, for: deleted, basedOn: nil)
        _ = try await store.save(text("残すメモ"), for: kept, basedOn: nil)
        _ = try await workspace.export(from: store)
        #expect(try workspace.names(in: "attachments") == ["\(image).png"])

        try await store.delete(deleted)
        let summary = try await workspace.export(from: store)

        #expect(summary == ExportSummary(notes: 1, written: 0, removed: 2, missingAttachments: 0))
        #expect(try workspace.names(in: "notes") == ["\(kept).md"])
        #expect(try workspace.names(in: "attachments").isEmpty)
    }

    @Test("E12 書き出しの形式と一致しない名前のファイルと、名前が一致するディレクトリは削除されない")
    func foreignItemsSurvive() async throws {
        let store = try workspace.open()
        _ = try await store.save(text("メモ"), for: NoteID(), basedOn: nil)
        _ = try await workspace.export(from: store)
        let directories = ["notes/\(NoteID()).md", "attachments/\(image)", ".index-finances"]
        for path in directories {
            try FileManager.default.createDirectory(at: workspace.file(path), withIntermediateDirectories: true)
            try Data("利用者のファイル".utf8).write(to: workspace.file("\(path)/内容.txt"))
        }
        for path in ["notes/利用者のメモ.md", "attachments/利用者の画像.png"] {
            try Data("利用者のファイル".utf8).write(to: workspace.file(path))
        }

        let summary = try await workspace.export(from: store)

        #expect(summary.removed == 0)
        for path in directories { #expect(try workspace.names(in: path) == ["内容.txt"]) }
        #expect(try workspace.names(in: "notes").contains("利用者のメモ.md"))
        #expect(try workspace.names(in: "attachments").contains("利用者の画像.png"))
    }

    @Test("E13 書き出しの印が無く、既存の項目がある出力先は拒否され、何も変更されない")
    func foreignDirectoryIsRefused() async throws {
        let store = try workspace.open()
        _ = try await store.save(text("メモ"), for: NoteID(), basedOn: nil)
        try FileManager.default.createDirectory(at: workspace.root, withIntermediateDirectories: true)
        try Data("利用者の索引".utf8).write(to: workspace.file("index.sqlite"))

        await #expect(throws: ExportError.foreignDirectory) { try await workspace.export(from: store) }

        #expect(try workspace.names(in: "") == ["index.sqlite"])
        #expect(try Data(contentsOf: workspace.file("index.sqlite")) == Data("利用者の索引".utf8))
    }

    @Test("E09 衝突の複製は独立したファイルになり、front matter の conflict_of と索引の conflict_of が元のメモの ID である")
    func conflictCopy() async throws {
        let store = try workspace.open()
        let original = NoteID()
        _ = try await store.save(text("端末の編集"), for: original, basedOn: nil, at: date)
        let server = Note(id: original, body: text("サーバーの編集"), revision: RevisionID(), createdAt: date,
                          modifiedAt: date.addingTimeInterval(60))
        let applied = try await store.applyServer(server, systemFields: Data("system-fields".utf8))
        guard case .keptBoth(let copy) = applied else {
            Issue.record("複製が作成されない: \(applied)")
            return
        }

        _ = try await workspace.export(from: store)

        #expect(try workspace.names(in: "notes") == ["\(original).md", "\(copy).md"])
        #expect(try workspace.contents(of: "notes/\(copy).md").contains("\nconflict_of: \(original)\n"))
        #expect(try !workspace.contents(of: "notes/\(original).md").contains("conflict_of"))
        let conflictOf = "SELECT conflict_of FROM note WHERE id = ?"
        #expect(try workspace.query(conflictOf, copy.description) == [[original.description]])
        #expect(try workspace.query(conflictOf, original.description) == [[nil]])
    }

    @Test func ownerOnlyPermissions() async throws {
        let store = try workspace.open()
        _ = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
        let id = NoteID()
        _ = try await store.save(SampleNote.body, for: id, basedOn: nil)
        _ = try await workspace.export(from: store)
        // 以前の版が作成した権限も、内容が同じ再実行で所有者専用に直す
        try FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: workspace.file("notes/\(id).md").path)
        _ = try await workspace.export(from: store)

        func permissions(_ path: String) throws -> Int? {
            try FileManager.default.attributesOfItem(atPath: workspace.file(path).path)[.posixPermissions] as? Int
        }
        for directory in ["", "notes", "attachments"] { #expect(try permissions(directory) == 0o700) }
        for file in [".nota-export", "index.sqlite", "notes/\(id).md", "attachments/\(image).png"] {
            #expect(try permissions(file) == 0o600)
        }
    }

    @Test func frontMatterHasParentOnlyForExtractedNotes() async throws {
        let store = try workspace.open()
        let parent = NoteID(), child = NoteID()
        _ = try await store.save(text("親"), for: parent, basedOn: nil)
        _ = try await store.save(text("子"), for: child, basedOn: nil, parentID: parent)
        _ = try await workspace.export(from: store)

        #expect(try workspace.contents(of: "notes/\(child).md").contains("\nparent: nota://notes/\(parent)\n"))
        #expect(try !workspace.contents(of: "notes/\(parent).md").contains("parent:"))
    }
}
