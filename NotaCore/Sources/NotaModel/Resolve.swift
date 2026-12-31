import Foundation

public enum Resolution: Equatable, Sendable {
    case takeServer
    case keepLocal
    case merge(Note)
    case keepBoth(copy: Note)
}

/// 時刻は判定に使用しない。端末の時計の誤差で古い版が優先されることを防止するため。
/// 本文が一致するとき、またはローカル base を用いて片側だけの本文変更とメタデータ変更の直交性が
/// 確認できるときは、可換かつ決定論的な規則で自動マージして複製を作らない。
public func resolve(local: LocalState?, server: Note, mergedRevision: RevisionID = RevisionID()) -> Resolution {
    guard let local else { return .takeServer }
    if !local.hasPendingChange || local.hasNothingToLose { return .takeServer }
    if server.revision == local.note.revision { return .takeServer }
    if local.sentRevisions.contains(server.revision) { return .keepLocal }
    if server.revision == local.baseRevision { return .keepLocal }
    if server.deletedAt != nil, local.note.deletedAt == nil { return .keepLocal }
    if local.note.deletedAt != nil { return .takeServer }

    let mergedBody: Body
    let mergedModifiedAt: Date
    if local.note.body == server.body {
        mergedBody = server.body
        mergedModifiedAt = max(local.note.modifiedAt, server.modifiedAt)
    } else if let base = local.base, local.note.body == base.body {
        mergedBody = server.body
        mergedModifiedAt = server.modifiedAt
    } else if let base = local.base, server.body == base.body {
        mergedBody = local.note.body
        mergedModifiedAt = local.note.modifiedAt
    } else {
        return .keepBoth(copy: conflictCopy(of: local, server: server))
    }

    let base = local.base
    let isPinned = merge3Way(local.note.isPinned, server.isPinned, base: base?.isPinned) { $0 || $1 }
    let folder = merge3Way(local.note.folder, server.folder, base: base?.folder, tieBreak: mergeOptionalString)
    let agentFlag = merge3Way(local.note.agentFlag, server.agentFlag, base: base?.agentFlag, tieBreak: mergeOptionalString)
    let agentStatus = merge3Way(local.note.agentStatus, server.agentStatus, base: base?.agentStatus, tieBreak: mergeAgentStatus)
    let sessionLink = merge3Way(local.note.sessionLink, server.sessionLink, base: base?.sessionLink, tieBreak: mergeOptionalString)
    let agentLog = merge3Way(local.note.agentLog, server.agentLog, base: base?.agentLog, tieBreak: mergeAgentLog)
    let parentID = merge3Way(local.note.parentID, server.parentID, base: base?.parentID, tieBreak: mergeParentID)
    // conflict の解除（独立化）は一方向操作のため、どちらかが解除していれば nil に収束させる
    let conflict: ConflictOrigin? = (local.note.conflict == nil || server.conflict == nil) ? nil : server.conflict

    let merged = NoteSnapshot(
        body: mergedBody, isPinned: isPinned, folder: folder, agentFlag: agentFlag,
        agentStatus: agentStatus, sessionLink: sessionLink, agentLog: agentLog,
        parentID: parentID, conflict: conflict
    )
    if merged == NoteSnapshot(of: server) { return .takeServer }
    if merged == NoteSnapshot(of: local.note) { return .keepLocal }

    return .merge(Note(
        id: server.id, body: mergedBody, revision: mergedRevision,
        createdAt: min(local.note.createdAt, server.createdAt),
        modifiedAt: mergedModifiedAt, deletedAt: nil, conflict: conflict,
        isPinned: isPinned, folder: folder, agentFlag: agentFlag,
        agentStatus: agentStatus, sessionLink: sessionLink, agentLog: agentLog,
        parentID: parentID
    ))
}

/// 作業ログを行単位で重複除去しつつ可換・決定論的に統合する。
/// 16,384 UTF-8 バイト上限を超える場合は先頭の古い行から落とす
public func mergeAgentLog(_ a: String?, _ b: String?) -> String? {
    let linesA = normalizedLogLines(a)
    let linesB = normalizedLogLines(b)
    if linesA.isEmpty && linesB.isEmpty { return nil }
    if linesA.isEmpty { return cappedLog(linesB) }
    if linesB.isEmpty { return cappedLog(linesA) }
    if linesA == linesB { return cappedLog(linesA) }
    if isSubsequence(linesA, of: linesB) { return cappedLog(linesB) }
    if isSubsequence(linesB, of: linesA) { return cappedLog(linesA) }

    var prefixCount = 0
    while prefixCount < linesA.count, prefixCount < linesB.count, linesA[prefixCount] == linesB[prefixCount] {
        prefixCount += 1
    }
    let prefix = Array(linesA[..<prefixCount])
    let tailA = Array(linesA[prefixCount...])
    let tailB = Array(linesB[prefixCount...])
    let (first, second) = tailA.lexicographicallyPrecedes(tailB) ? (tailA, tailB) : (tailB, tailA)
    return cappedLog(deduplicatedLines(prefix + first + second))
}

private func merge3Way<T: Equatable>(_ local: T, _ server: T, base: T?, tieBreak: (T, T) -> T) -> T {
    if local == server { return local }
    if let base {
        if local == base { return server }
        if server == base { return local }
    }
    return tieBreak(local, server)
}

private func mergeOptionalString(_ a: String?, _ b: String?) -> String? {
    switch (a, b) {
    case (nil, let value), (let value, nil): value
    case (let lhs?, let rhs?): max(lhs, rhs)
    }
}

private func mergeParentID(_ a: NoteID?, _ b: NoteID?) -> NoteID? {
    switch (a, b) {
    case (nil, let value), (let value, nil): value
    case (let lhs?, let rhs?): lhs.description >= rhs.description ? lhs : rhs
    }
}

private func mergeAgentStatus(_ a: AgentStatus?, _ b: AgentStatus?) -> AgentStatus? {
    statusRank(a) >= statusRank(b) ? a : b
}

private func statusRank(_ status: AgentStatus?) -> Int {
    switch status {
    case nil: 0
    case .investigating: 1
    case .working: 2
    case .needsAnswer: 3
    case .done: 4
    }
}

private func normalizedLogLines(_ log: String?) -> [String] {
    guard let log, !log.isEmpty else { return [] }
    let lines = log.split(separator: "\n", omittingEmptySubsequences: true).map { line -> String in
        line.hasSuffix("\r") ? String(line.dropLast()) : String(line)
    }.filter { !$0.isEmpty }
    return deduplicatedLines(lines)
}

private func deduplicatedLines(_ lines: [String]) -> [String] {
    var seen: Set<String> = []
    return lines.filter { seen.insert($0).inserted }
}

private func isSubsequence(_ sub: [String], of full: [String]) -> Bool {
    guard sub.count <= full.count else { return false }
    var index = 0
    for line in full where index < sub.count && line == sub[index] {
        index += 1
    }
    return index == sub.count
}

private func cappedLog(_ lines: [String]) -> String? {
    guard !lines.isEmpty else { return nil }
    var kept = lines
    var joined = kept.joined(separator: "\n")
    while joined.utf8.count > Note.maxAgentLogBytes, kept.count > 1 {
        kept.removeFirst()
        joined = kept.joined(separator: "\n")
    }
    if joined.utf8.count > Note.maxAgentLogBytes {
        var bytes = 0
        var end = joined.startIndex
        for character in joined {
            let count = String(character).utf8.count
            if bytes + count > Note.maxAgentLogBytes { break }
            bytes += count
            end = joined.index(after: end)
        }
        joined = String(joined[..<end])
    }
    return joined.isEmpty ? nil : joined
}

private extension LocalState {
    /// 送信待ちでも、利用者の未送信の編集を含まない状態。バックアップの復元の後に発生する。
    /// 受理済みのままの版は再送信のために送信待ちになり、生成時のままの複製は同じ衝突の再処理で再生成される
    var hasNothingToLose: Bool {
        note.revision == baseRevision || note.revision == note.conflict?.localRevision
    }
}

private func conflictCopy(of local: LocalState, server: Note) -> Note {
    let note = local.note
    return Note(
        id: conflictCopyID(of: note.id, localRevision: note.revision),
        body: note.body,
        revision: note.revision,
        createdAt: note.createdAt,
        modifiedAt: note.modifiedAt,
        deletedAt: note.deletedAt,
        conflict: ConflictOrigin(originalID: note.id, baseRevision: local.baseRevision,
                                 serverRevision: server.revision, localRevision: note.revision),
        isPinned: note.isPinned, folder: note.folder, agentFlag: note.agentFlag,
        agentStatus: note.agentStatus, sessionLink: note.sessionLink, agentLog: note.agentLog,
        parentID: note.parentID
    )
}
