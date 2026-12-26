import Foundation
import NotaModel
import Testing

struct ResolveTests {
    let id = NoteID()
    let base = RevisionID()
    let sent = RevisionID()
    let localRevision = RevisionID()

    func note(_ text: String, _ revision: RevisionID, deleted: Bool = false) -> Note {
        let date = Date(timeIntervalSince1970: 1_700_000_000)
        return Note(id: id, body: Body([.text(text)]), revision: revision, createdAt: date,
                    modifiedAt: date, deletedAt: deleted ? date : nil)
    }

    func local(deleted: Bool = false, pending: Bool = true) -> LocalState {
        LocalState(note: note("端末", localRevision, deleted: deleted), hasPendingChange: pending,
                   baseRevision: base, sentRevisions: [sent])
    }

    @Test("T06 resolve が衝突の規則の 9 行を、各行で最初に成立する入力に対して表の結果で返す")
    func rules() {
        // 各入力は、対象の行より後の行の条件も成立し、後の行なら結果が異なるように選んでいる
        #expect(resolve(local: nil, server: note("サーバー", RevisionID())) == .takeServer)
        #expect(resolve(local: local(pending: false), server: note("サーバー", sent)) == .takeServer)
        #expect(resolve(local: local(), server: note("サーバー", localRevision, deleted: true)) == .takeServer)
        #expect(resolve(local: local(deleted: true), server: note("サーバー", sent)) == .keepLocal)
        #expect(resolve(local: local(deleted: true), server: note("サーバー", base)) == .keepLocal)
        #expect(resolve(local: local(), server: note("端末", RevisionID(), deleted: true)) == .keepLocal)
        #expect(resolve(local: local(deleted: true), server: note("サーバー", RevisionID())) == .takeServer)
        #expect(resolve(local: local(deleted: true), server: note("サーバー", RevisionID(), deleted: true)) == .takeServer)
        #expect(resolve(local: local(), server: note("端末", RevisionID())) == .takeServer)
        guard case .keepBoth = resolve(local: local(), server: note("サーバー", RevisionID())) else {
            Issue.record("規則 9 が keepBoth にならない")
            return
        }
    }

    @Test func conflictCopyKeepsLocalLogEvenWhenBodiesMatch() {
        var pending = note("本文", localRevision)
        pending.agentLog = "作業中"
        let state = LocalState(note: pending, hasPendingChange: true, baseRevision: base, sentRevisions: [])
        guard case .keepBoth(let copy) = resolve(local: state, server: note("本文", RevisionID())) else {
            Issue.record("未送信の作業ログが失われる")
            return
        }
        #expect(copy.agentLog == pending.agentLog)
    }

    @Test("T07 keepBoth の複製が端末内の本文と、3 つの版を保持する ConflictOrigin を持つ")
    func copy() throws {
        let local = local()
        let server = note("サーバー", RevisionID())
        guard case .keepBoth(let copy) = resolve(local: local, server: server) else {
            Issue.record("keepBoth にならない")
            return
        }
        #expect(copy.id == conflictCopyID(of: id, localRevision: localRevision))
        #expect(copy.body == local.note.body)
        #expect(copy.revision == localRevision)
        #expect(copy.createdAt == local.note.createdAt)
        #expect(copy.modifiedAt == local.note.modifiedAt)
        #expect(copy.deletedAt == nil)
        #expect(copy.conflict == ConflictOrigin(originalID: id, baseRevision: base,
                                                serverRevision: server.revision, localRevision: localRevision))
    }
}
