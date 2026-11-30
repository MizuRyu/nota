import Foundation
import SchedaFixtures
import SchedaModel
import SchedaStore
import Testing

@MainActor
struct AppleNotesImporterTests {
    let directory = FileManager.default.temporaryDirectory.appending(path: "AppleNotesImporterTests-\(UUID().uuidString)")

    @Test func bodyDetectsSchemeURLsIncludingUppercaseStripsReplacementCharAndAppendsImages() {
        let imageID = AttachmentID(contentOf: SampleNote.image)
        let body = AppleNotesImporter.body(
            from: "参考 HTTPS://example.com/a?x=1 と\u{FFFC} example.org を確認",
            imageIDs: [imageID]
        )
        #expect(body.runs == [
            .text("参考 "),
            .link(text: "HTTPS://example.com/a?x=1", url: URL(string: "HTTPS://example.com/a?x=1")!),
            .text(" と example.org を確認\n"),
            .image(imageID),
        ])
    }

    @Test func corruptFileWithImageExtensionIsIgnored() throws {
        #expect(AppleNotesImporter.imageTypeIdentifier(for: Data()) == nil)
        #expect(AppleNotesImporter.imageTypeIdentifier(for: Data("not a png".utf8)) == nil)
        #expect(AppleNotesImporter.imageTypeIdentifier(for: SampleNote.image) != nil)
    }

    @Test func importPreservesTimestampsImportsImagesAndSkipsExistingAndLockedNotes() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let store = try NoteStore(directory: directory.appending(path: "store"))

        let imageFile = directory.appending(path: "1_1")
        try SampleNote.image.write(to: imageFile)
        let textFile = directory.appending(path: "1_2")
        try Data("not an image".utf8).write(to: textFile)

        let created = Date(timeIntervalSince1970: 1_700_000_000)
        let modified = Date(timeIntervalSince1970: 1_700_003_600)

        let rawNotes = [
            AppleNotesImporter.RawNote(
                externalID: "x-coredata://store/ICNote/p1",
                plaintext: "買い物\nhttps://example.com",
                createdAt: created,
                modifiedAt: modified,
                locked: false,
                attachments: [
                    .init(url: imageFile, name: "photo"),
                    .init(url: textFile, name: "memo.txt"),
                ]
            ),
            AppleNotesImporter.RawNote(
                externalID: "x-coredata://store/ICNote/p2",
                plaintext: "秘密",
                createdAt: created,
                modifiedAt: modified,
                locked: true,
                attachments: []
            ),
        ]

        let first = await AppleNotesImporter.importNotes(rawNotes, into: store)
        #expect(first == .init(imported: 1, skippedExisting: 0, skippedLocked: 1, failed: 0, images: 1))

        let id = importedNoteID(source: "apple-notes", externalID: "x-coredata://store/ICNote/p1")
        let note = try #require(try await store.note(id))
        #expect(note.createdAt == created)
        #expect(note.modifiedAt == modified)
        #expect(note.body.attachmentIDs == [AttachmentID(contentOf: SampleNote.image)])
        #expect(try await store.pendingItems().contains(.note(id)))

        // 2 回目の取り込みは既存をスキップし、編集を上書きしない
        _ = try await store.save(Body([.text("編集済み")]), for: id, basedOn: note.revision)
        let second = await AppleNotesImporter.importNotes(rawNotes, into: store)
        #expect(second == .init(imported: 0, skippedExisting: 1, skippedLocked: 1, failed: 0, images: 0))
        #expect(try await store.note(id)?.body == Body([.text("編集済み")]))
    }

    @Test func deletedImportedNoteIsNotResurrectedOnReimport() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory.appending(path: "store"))
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let raw = [
            AppleNotesImporter.RawNote(
                externalID: "x-coredata://store/ICNote/p9",
                plaintext: "削除対象",
                createdAt: now,
                modifiedAt: now,
                locked: false,
                attachments: []
            ),
        ]
        let first = await AppleNotesImporter.importNotes(raw, into: store)
        #expect(first.imported == 1)

        let id = importedNoteID(source: "apple-notes", externalID: "x-coredata://store/ICNote/p9")
        try await store.delete(id)
        let second = await AppleNotesImporter.importNotes(raw, into: store)
        #expect(second.imported == 0)
        #expect(second.skippedExisting == 1)
        #expect(try await store.note(id)?.deletedAt != nil)
    }

    @Test func oversizedNoteCountsAsFailedWithoutStoppingSubsequentNotes() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory.appending(path: "store"))
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let raw = [
            AppleNotesImporter.RawNote(
                externalID: "x-coredata://store/ICNote/p-large",
                plaintext: String(repeating: "a", count: Body.maxEncodedBytes),
                createdAt: now,
                modifiedAt: now,
                locked: false,
                attachments: []
            ),
            AppleNotesImporter.RawNote(
                externalID: "x-coredata://store/ICNote/p-ok",
                plaintext: "正常なメモ",
                createdAt: now,
                modifiedAt: now,
                locked: false,
                attachments: []
            ),
        ]
        let summary = await AppleNotesImporter.importNotes(raw, into: store)
        #expect(summary == .init(imported: 1, skippedExisting: 0, skippedLocked: 0, failed: 1, images: 0))
    }

    @Test func parseScriptOutputDecodesJSONRows() throws {
        let json = """
        {
          "now": 1700000000,
          "notes": [
            ["x-coredata://s/ICNote/p1", -120, -60, "本文", false, [["1_1", "img.png"]]]
          ]
        }
        """
        let tempDir = URL(fileURLWithPath: "/tmp/att")
        let notes = try AppleNotesImporter.parseScriptOutput(Data(json.utf8), attachmentDirectory: tempDir)
        #expect(notes.count == 1)
        #expect(notes[0].externalID == "x-coredata://s/ICNote/p1")
        #expect(notes[0].createdAt == Date(timeIntervalSince1970: 1_699_999_880))
        #expect(notes[0].modifiedAt == Date(timeIntervalSince1970: 1_699_999_940))
        #expect(notes[0].attachments == [.init(url: tempDir.appending(path: "1_1"), name: "img.png")])
    }
}
