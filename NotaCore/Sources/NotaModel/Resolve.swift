public enum Resolution: Equatable, Sendable {
    case takeServer
    case keepLocal
    case keepBoth(copy: Note)
}

/// 時刻は判定に使用しない。端末の時計の誤差で古い版が優先されることを防止するため
public func resolve(local: LocalState?, server: Note) -> Resolution {
    guard let local else { return .takeServer }
    if !local.hasPendingChange || local.hasNothingToLose { return .takeServer }
    if server.revision == local.note.revision { return .takeServer }
    if local.sentRevisions.contains(server.revision) { return .keepLocal }
    if server.revision == local.baseRevision { return .keepLocal }
    if server.deletedAt != nil, local.note.deletedAt == nil { return .keepLocal }
    if local.note.deletedAt != nil { return .takeServer }
    if server.body == local.note.body, server.isPinned == local.note.isPinned,
       server.folder == local.note.folder, server.agentFlag == local.note.agentFlag,
       server.agentStatus == local.note.agentStatus, server.sessionLink == local.note.sessionLink,
       server.agentLog == local.note.agentLog { return .takeServer }
    return .keepBoth(copy: conflictCopy(of: local, server: server))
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
