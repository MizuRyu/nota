import Foundation
import SchedaModel
import Testing

struct IdentifierTests {
    @Test("T04 NoteID と RevisionID は小文字の文字列と往復して大文字を拒否し、AttachmentID は既知の SHA-256 と一致する")
    func stringForms() {
        let note = NoteID()
        #expect(NoteID(note.description) == note)
        #expect(note.description.count == 36)
        #expect(note.description == note.description.lowercased())
        #expect(NoteID("0f8fad5b-d9cb-469f-a165-70867728950e") != nil)
        #expect(NoteID("0F8FAD5B-D9CB-469F-A165-70867728950E") == nil)

        let revision = RevisionID()
        #expect(RevisionID(revision.description) == revision)
        #expect(revision.description == revision.description.lowercased())
        #expect(RevisionID("0F8FAD5B-D9CB-469F-A165-70867728950E") == nil)

        let hex = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
        let attachment = AttachmentID(contentOf: Data("test".utf8))
        #expect(attachment.description == hex)
        #expect(AttachmentID(hex) == attachment)
        #expect(AttachmentID(hex.uppercased()) == nil)
        #expect(AttachmentID(String(hex.dropLast())) == nil)
    }

    @Test("T05 conflictCopyID は同じ入力で同じ ID、異なる版で異なる ID を返し、UUID の版が 8 である")
    func conflictCopy() throws {
        let original = try #require(NoteID("00000000-0000-4000-8000-000000000001"))
        let revision = try #require(RevisionID("00000000-0000-4000-8000-000000000002"))
        let copy = conflictCopyID(of: original, localRevision: revision)

        #expect(copy.description == "67410604-b299-84ec-a00c-e230198f0c73")
        #expect(copy == conflictCopyID(of: original, localRevision: revision))
        #expect(copy != conflictCopyID(of: original, localRevision: RevisionID()))

        let random = Array(conflictCopyID(of: NoteID(), localRevision: RevisionID()).description)
        #expect(random[14] == "8")
        #expect("89ab".contains(random[19]))
    }
}
