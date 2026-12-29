import Foundation

/// エージェントがメモに書き戻す対応状況。ラベル（agentFlag）とは独立に保持する
public enum AgentStatus: String, CaseIterable, Sendable {
    case investigating
    case working
    case needsAnswer = "needs_answer"
    case done
}

public struct ConflictOrigin: Equatable, Sendable {
    public let originalID: NoteID
    public let baseRevision: RevisionID?
    public let serverRevision: RevisionID
    public let localRevision: RevisionID

    public init(originalID: NoteID, baseRevision: RevisionID?, serverRevision: RevisionID, localRevision: RevisionID) {
        self.originalID = originalID
        self.baseRevision = baseRevision
        self.serverRevision = serverRevision
        self.localRevision = localRevision
    }
}

public struct Note: Equatable, Sendable, Identifiable {
    public static let todoFolder = "ToDo"

    /// 通常のメモと違い、先頭が空行でも説明を題名に繰り上げない。
    public static func todoFields(in text: String) -> (title: Substring, description: Substring) {
        let lines = text.split(maxSplits: 1, omittingEmptySubsequences: false, whereSeparator: \.isNewline)
        return (lines[0], lines.count > 1 ? lines[1] : "")
    }

    public let id: NoteID
    public var body: Body
    public var revision: RevisionID
    // SQLite と CloudKit はミリ秒までしか保持しないので、往復で値が変化しないように切り捨てる
    public var createdAt: Date { didSet { createdAt = truncatedToMilliseconds(createdAt) } }
    public var modifiedAt: Date { didSet { modifiedAt = truncatedToMilliseconds(modifiedAt) } }
    public var deletedAt: Date? { didSet { deletedAt = deletedAt.map(truncatedToMilliseconds) } }
    public let conflict: ConflictOrigin?
    public var isPinned: Bool
    public var folder: String?
    public var agentFlag: String?
    public var agentStatus: AgentStatus?
    /// 対応したエージェントのセッションを指す URL 文字列
    public var sessionLink: String?
    public var agentLog: String?
    /// 切り出し元のメモ。切り出して作成する時に一度だけ設定し、以後は変更しない
    public let parentID: NoteID?

    public init(id: NoteID, body: Body, revision: RevisionID, createdAt: Date, modifiedAt: Date,
                deletedAt: Date? = nil, conflict: ConflictOrigin? = nil,
                isPinned: Bool = false, folder: String? = nil, agentFlag: String? = nil,
                agentStatus: AgentStatus? = nil, sessionLink: String? = nil, agentLog: String? = nil,
                parentID: NoteID? = nil) {
        self.id = id
        self.body = body
        self.revision = revision
        self.createdAt = truncatedToMilliseconds(createdAt)
        self.modifiedAt = truncatedToMilliseconds(modifiedAt)
        self.deletedAt = deletedAt.map(truncatedToMilliseconds)
        self.conflict = conflict
        self.isPinned = isPinned
        self.folder = folder
        self.agentFlag = agentFlag
        self.agentStatus = agentStatus
        self.sessionLink = sessionLink
        self.agentLog = agentLog
        self.parentID = parentID
    }
}

public struct Attachment: Equatable, Sendable, Identifiable {
    public let id: AttachmentID
    public let typeIdentifier: String

    public init(id: AttachmentID, typeIdentifier: String) {
        self.id = id
        self.typeIdentifier = typeIdentifier
    }
}

public enum SyncItem: Hashable, Sendable {
    case note(NoteID)
    case attachment(AttachmentID)
}

public struct LocalState: Sendable {
    public let note: Note
    public let hasPendingChange: Bool
    public let baseRevision: RevisionID?
    public let sentRevisions: Set<RevisionID>

    public init(note: Note, hasPendingChange: Bool, baseRevision: RevisionID?, sentRevisions: Set<RevisionID>) {
        self.note = note
        self.hasPendingChange = hasPendingChange
        self.baseRevision = baseRevision
        self.sentRevisions = sentRevisions
    }
}

private func truncatedToMilliseconds(_ date: Date) -> Date {
    let milliseconds = date.timeIntervalSince1970 * 1000
    // 切り捨て済みの値を再度 1000 倍すると、浮動小数点の誤差で 1 ミリ秒小さく切り捨てる場合がある
    if Date(timeIntervalSince1970: milliseconds.rounded() / 1000) == date { return date }
    return Date(timeIntervalSince1970: milliseconds.rounded(.down) / 1000)
}
