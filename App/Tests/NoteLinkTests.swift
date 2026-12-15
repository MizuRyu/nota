import AppKit
import NotaModel
import Testing

@MainActor
struct NoteLinkTests {
    private let target = NoteID()
    private var url: URL { NoteLink.url(for: target) }

    private func note(_ text: String, id: NoteID = NoteID(), deleted: Bool = false, parent: NoteID? = nil) -> Note {
        Note(id: id, body: Body([.text(text)]), revision: RevisionID(), createdAt: Date(), modifiedAt: Date(),
             deletedAt: deleted ? Date() : nil, parentID: parent)
    }

    @Test func linkIsShownWithTheCurrentTitleAndSavedBackResolved() {
        let body = Body([.text("前 "), .link(text: "古い題", url: url), .text(" 後")])
        let text = BodyText.attributedString(for: body, linkTarget: { _ in Body([.text("新しい題\n本文")]) }) { _ in nil }
        #expect(text.string == "前 新しい題 後")
        #expect(BodyText.body(from: text) == Body([.text("前 "), .link(text: "新しい題", url: url), .text(" 後")]))
    }

    @Test func unresolvedLinkKeepsTheStoredText() {
        let body = Body([.link(text: "保存した題", url: url)])
        let text = BodyText.attributedString(for: body, linkTarget: { _ in nil }) { _ in nil }
        #expect(text.string == "保存した題")
    }

    @Test func longTitleIsCutAtTwentyCharacters() {
        let long = String(repeating: "あ", count: 30)
        let text = BodyText.attributedString(for: Body([.link(text: "x", url: url)]), linkTarget: { _ in Body([.text(long)]) }) { _ in nil }
        #expect(text.string == String(repeating: "あ", count: 20))
    }

    @Test func normalizingKeepsTheNoteLinkAtomic() {
        let text = BodyText.attributedString(for: Body([.text("a "), .link(text: "古い", url: url), .text(" b")]),
                                             linkTarget: { _ in Body([.text("新しい")]) }) { _ in nil }
        BodyText.normalize(text)
        #expect(BodyText.body(from: text) == Body([.text("a "), .link(text: "新しい", url: url), .text(" b")]))
        #expect(text.attribute(.link, at: 2, effectiveRange: nil) as? URL == url)
    }

    @Test func parentButtonStates() {
        let parent = note("親のメモ\n本文")
        #expect(ParentLink.resolve(parent.id, note: parent) == .available(id: parent.id, title: "親のメモ"))
        #expect(ParentLink.resolve(parent.id, note: parent).target == parent.id)
        #expect(ParentLink.resolve(parent.id, note: parent).buttonLabel == "↩ 親: 親のメモ")

        let deleted = note("消した親", deleted: true)
        #expect(ParentLink.resolve(deleted.id, note: deleted) == .deleted)
        #expect(ParentLink.resolve(deleted.id, note: deleted).target == nil)
        #expect(ParentLink.resolve(deleted.id, note: deleted).buttonLabel == "↩ 親: 削除済み")

        #expect(ParentLink.resolve(NoteID(), note: nil) == .missing)
        #expect(ParentLink.resolve(NoteID(), note: nil).buttonLabel == "↩ 親: 見つかりません")
    }

    @Test func listShowsWhereANoteCameFrom() {
        let parent = note("親のメモ")
        let child = note("子", parent: parent.id)
        #expect(ParentLink.originLabel(for: child, targets: [parent.id: parent.body]) == "親のメモから")
        #expect(ParentLink.originLabel(for: child, targets: [:]) == "別のメモから")
        #expect(ParentLink.originLabel(for: parent, targets: [:]) == nil)
    }
}
