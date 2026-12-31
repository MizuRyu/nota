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

    @Test func metadataOnlyLogChangeMergesWithoutConflictCopy() {
        var pending = note("本文", localRevision)
        pending.agentLog = "作業中"
        let state = LocalState(note: pending, hasPendingChange: true, baseRevision: base, sentRevisions: [])
        #expect(resolve(local: state, server: note("本文", RevisionID())) == .keepLocal)

        var server = note("本文", RevisionID())
        server.agentStatus = .working
        let mergedRev = RevisionID()
        guard case .merge(let merged) = resolve(local: state, server: server, mergedRevision: mergedRev) else {
            Issue.record("直交するメタデータ変更が自動マージされない")
            return
        }
        #expect(merged.revision == mergedRev)
        #expect(merged.agentLog == "作業中")
        #expect(merged.agentStatus == .working)
    }

    @Test func metadataMergeIsCommutativeAndConvergesToTakeServerWithoutPingPong() {
        let baseNote = Note(
            id: id, body: Body([.text("共通本文")]), revision: base,
            createdAt: Date(timeIntervalSince1970: 1_700_000_000),
            modifiedAt: Date(timeIntervalSince1970: 1_700_000_000),
            isPinned: false, folder: "旧", agentFlag: "label1",
            agentStatus: .investigating, sessionLink: "https://example.com/0",
            agentLog: "共通ログ"
        )
        let snapshot = NoteSnapshot(of: baseNote)

        // 端末 A と端末 B が同時刻・逆順の時計で別々のメタデータと同一項目の競合変更を行う
        let deviceA = Note(
            id: id, body: baseNote.body, revision: RevisionID(),
            createdAt: baseNote.createdAt, modifiedAt: Date(timeIntervalSince1970: 1_700_000_999),
            isPinned: true, folder: "仕事", agentFlag: "label1",
            agentStatus: .done, sessionLink: "https://example.com/a",
            agentLog: "共通ログ\nAの作業"
        )
        let deviceB = Note(
            id: id, body: baseNote.body, revision: RevisionID(),
            createdAt: baseNote.createdAt, modifiedAt: Date(timeIntervalSince1970: 1_700_000_001),
            isPinned: false, folder: "個人", agentFlag: "label2",
            agentStatus: .working, sessionLink: "https://example.com/b",
            agentLog: "共通ログ\nBの作業"
        )

        let stateA = LocalState(note: deviceA, hasPendingChange: true, baseRevision: base, base: snapshot, sentRevisions: [])
        let stateB = LocalState(note: deviceB, hasPendingChange: true, baseRevision: base, base: snapshot, sentRevisions: [])

        let fixedRev = RevisionID()
        guard case .merge(let mergedAB) = resolve(local: stateA, server: deviceB, mergedRevision: fixedRev),
              case .merge(let mergedBA) = resolve(local: stateB, server: deviceA, mergedRevision: fixedRev) else {
            Issue.record("両端末が merge にならない")
            return
        }
        #expect(NoteSnapshot(of: mergedAB) == NoteSnapshot(of: mergedBA))
        #expect(mergedAB.isPinned == true)
        #expect(mergedAB.agentFlag == "label2")
        #expect(mergedAB.agentStatus == .done)
        #expect(mergedAB.folder == max("仕事", "個人"))
        #expect(mergedAB.sessionLink == "https://example.com/b")
        #expect(mergedAB.agentLog == "共通ログ\nAの作業\nBの作業")

        // 相手端末が先にマージ結果をアップロードし、自端末がそれを受信すると takeServer に収束しピンポンしない
        let postMergeA = LocalState(note: mergedAB, hasPendingChange: true, baseRevision: deviceB.revision,
                                    base: NoteSnapshot(of: deviceB), sentRevisions: [])
        let serverFromB = Note(
            id: id, body: mergedBA.body, revision: RevisionID(),
            createdAt: mergedBA.createdAt, modifiedAt: mergedBA.modifiedAt,
            isPinned: mergedBA.isPinned, folder: mergedBA.folder, agentFlag: mergedBA.agentFlag,
            agentStatus: mergedBA.agentStatus, sessionLink: mergedBA.sessionLink, agentLog: mergedBA.agentLog
        )
        #expect(resolve(local: postMergeA, server: serverFromB) == .takeServer)

        // base 不明でも同じ内容が可換に収束する
        let noBaseA = LocalState(note: deviceA, hasPendingChange: true, baseRevision: base, base: nil, sentRevisions: [])
        let noBaseB = LocalState(note: deviceB, hasPendingChange: true, baseRevision: base, base: nil, sentRevisions: [])
        guard case .merge(let mergedNoBaseAB) = resolve(local: noBaseA, server: deviceB, mergedRevision: fixedRev),
              case .merge(let mergedNoBaseBA) = resolve(local: noBaseB, server: deviceA, mergedRevision: fixedRev) else {
            Issue.record("base 不明時に merge にならない")
            return
        }
        #expect(NoteSnapshot(of: mergedNoBaseAB) == NoteSnapshot(of: mergedNoBaseBA))
    }

    @Test func threeWayAllowsMetadataClearingAndOrthogonalBodyMerge() {
        let baseNote = Note(
            id: id, body: Body([.text("元本文")]), revision: base,
            createdAt: Date(timeIntervalSince1970: 1_700_000_000),
            modifiedAt: Date(timeIntervalSince1970: 1_700_000_000),
            isPinned: true, folder: "仕事", agentFlag: "label1",
            agentStatus: .done, sessionLink: "https://example.com/1",
            agentLog: "初期ログ"
        )
        let snapshot = NoteSnapshot(of: baseNote)

        // 片側が本文のみ変更、もう片側がメタデータ解除（isPinned=false, folder=nil, agentStatus=nil）
        var localBodyEdit = baseNote
        localBodyEdit.body = Body([.text("編集後の本文")])
        localBodyEdit.revision = RevisionID()
        localBodyEdit.modifiedAt = Date(timeIntervalSince1970: 1_700_000_100)

        var serverMetaClear = baseNote
        serverMetaClear.revision = RevisionID()
        serverMetaClear.isPinned = false
        serverMetaClear.folder = nil
        serverMetaClear.agentStatus = nil
        serverMetaClear.agentLog = nil

        let localState = LocalState(note: localBodyEdit, hasPendingChange: true, baseRevision: base, base: snapshot, sentRevisions: [])
        guard case .merge(let merged) = resolve(local: localState, server: serverMetaClear) else {
            Issue.record("直交する本文変更＋メタデータ解除が自動マージされない")
            return
        }
        #expect(merged.body == Body([.text("編集後の本文")]))
        #expect(merged.modifiedAt == localBodyEdit.modifiedAt)
        #expect(merged.isPinned == false && merged.folder == nil && merged.agentStatus == nil && merged.agentLog == nil)

        // 逆方向：ローカルがメタデータのみ、サーバーが本文のみ
        let reverseState = LocalState(note: serverMetaClear, hasPendingChange: true, baseRevision: base, base: snapshot, sentRevisions: [])
        guard case .merge(let reverseMerged) = resolve(local: reverseState, server: localBodyEdit) else {
            Issue.record("逆方向の直交マージが成立しない")
            return
        }
        #expect(NoteSnapshot(of: reverseMerged) == NoteSnapshot(of: merged))
        #expect(reverseMerged.modifiedAt == localBodyEdit.modifiedAt)

        // 両側が本文を変更した場合は安全に keepBoth
        var serverBodyEdit = baseNote
        serverBodyEdit.body = Body([.text("サーバー側の本文")])
        serverBodyEdit.revision = RevisionID()
        guard case .keepBoth(let copy) = resolve(local: localState, server: serverBodyEdit) else {
            Issue.record("両側本文変更が keepBoth にならない")
            return
        }
        #expect(copy.body == Body([.text("編集後の本文")]))
    }

    @Test func clearConflictWinsCommutativelyOverConcurrentMetadataUpdate() {
        let origin = ConflictOrigin(originalID: NoteID(), baseRevision: base, serverRevision: RevisionID(), localRevision: RevisionID())
        let baseCopy = Note(
            id: id, body: Body([.text("複製本文")]), revision: base,
            createdAt: Date(timeIntervalSince1970: 1_700_000_000),
            modifiedAt: Date(timeIntervalSince1970: 1_700_000_000),
            conflict: origin, isPinned: false
        )
        let cleared = Note(
            id: id, body: baseCopy.body, revision: RevisionID(),
            createdAt: baseCopy.createdAt, modifiedAt: baseCopy.modifiedAt,
            conflict: nil, isPinned: false
        )
        var pinned = baseCopy
        pinned.revision = RevisionID()
        pinned.isPinned = true

        let stateCleared = LocalState(note: cleared, hasPendingChange: true, baseRevision: base,
                                      base: NoteSnapshot(of: baseCopy), sentRevisions: [])
        let statePinned = LocalState(note: pinned, hasPendingChange: true, baseRevision: base,
                                     base: NoteSnapshot(of: baseCopy), sentRevisions: [])

        guard case .merge(let ab) = resolve(local: stateCleared, server: pinned),
              case .merge(let ba) = resolve(local: statePinned, server: cleared) else {
            Issue.record("独立化とメタデータ変更のマージが成立しない")
            return
        }
        #expect(ab.conflict == nil && ab.isPinned == true)
        #expect(NoteSnapshot(of: ab) == NoteSnapshot(of: ba))
    }

    @Test func mergeAgentLogDeduplicatesCommutativelyAndEnforcesByteLimit() {
        #expect(mergeAgentLog("A\nB", "A\nC") == "A\nB\nC")
        #expect(mergeAgentLog("A\nC", "A\nB") == "A\nB\nC")
        #expect(mergeAgentLog("A\nB", "A\nB\nC") == "A\nB\nC")
        #expect(mergeAgentLog(nil, "単独") == "単独")
        #expect(mergeAgentLog("単独", nil) == "単独")

        let chunk = String(repeating: "あ", count: 3000) // 9000 bytes
        let merged = mergeAgentLog("L1:\(chunk)", "L2:\(chunk)")
        #expect(merged != nil)
        #expect((merged?.utf8.count ?? 0) <= Note.maxAgentLogBytes)
        #expect(merged == mergeAgentLog("L2:\(chunk)", "L1:\(chunk)"))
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
