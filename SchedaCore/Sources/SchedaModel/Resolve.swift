public enum Resolution: Equatable, Sendable {
    case takeServer
    case keepLocal
    case keepBoth(copy: Note)
}

/// 時刻は判定に使用しない。端末の時計の誤差で古い版が優先されることを防止するため
public func resolve(local: LocalState?, server: Note) -> Resolution {
    guard let local else { return .takeServer }
    if !local.hasPendingChange || local.note.conflict?.localRevision == local.note.revision { return .takeServer }
    if server.revision == local.note.revision { return .takeServer }
    if local.sentRevisions.contains(server.revision) { return .keepLocal }
    if server.revision == local.baseRevision { return .keepLocal }
    if server.deletedAt != nil, local.note.deletedAt == nil { return .keepLocal }
    if local.note.deletedAt != nil { return .takeServer }
    if server.body == local.note.body { return .takeServer }
    return .keepBoth(copy: conflictCopy(of: local, server: server))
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
                                 serverRevision: server.revision, localRevision: note.revision)
    )
}
