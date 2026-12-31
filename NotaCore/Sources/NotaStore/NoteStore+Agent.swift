import CryptoKit
import Foundation
import NotaModel

/// MCP の書き込みツール 1 回分の操作
public enum AgentWrite: Equatable, Sendable {
    case create(text: String, isPinned: Bool, folder: String?, agentFlag: String?)
    case update(id: NoteID, baseRevision: RevisionID, text: String)
    case append(id: NoteID, baseRevision: RevisionID, text: String)
    /// 外側の nil は変更なし、.some(nil) は値を消去する
    case setMetadata(id: NoteID, baseRevision: RevisionID, isPinned: Bool?, folder: String??, agentFlag: String??)
    /// 基準版の省略時は現在の行に適用する。外側の nil は変更なし、.some(nil) は解除
    case setStatus(id: NoteID, baseRevision: RevisionID? = nil, status: AgentStatus?? = nil, link: String?? = nil,
                   log: String?? = nil, appendLog: String?? = nil)
    case completeTodo(id: NoteID)
}

public struct AgentWriteResult: Equatable, Sendable {
    public enum Status: String, Sendable {
        case saved, unchanged, forked, redirected
    }

    public let status: Status
    /// 実際の保存先。forked と redirected では衝突の複製
    public let id: NoteID
    public let revision: RevisionID
    public let conflictOf: NoteID?
}

public enum AgentWriteError: Error, Equatable {
    case invalidArgument(String)
    case notFound
    case revisionConflict
    case requestIDReused
}

extension NoteStore {
    /// 要求 ID の照合、存在確認、版判定、書き込み、結果の記録を 1 つのトランザクションで実行する。
    /// 同じ要求 ID と同じ操作の再送は、後続の編集の有無にかかわらず記録した結果を返す
    public func perform(_ operation: AgentWrite, requestID: UUID, at date: Date = .now) throws -> AgentWriteResult {
        try operation.validate()
        let key = requestID.uuidString.lowercased()
        let digest = operation.digest
        return try database.transaction {
            if let row = try database.rows(
                "SELECT digest, status, note_id, revision, conflict_of FROM agent_request WHERE request_id = ?", [.text(key)]
            ).first {
                guard row[0].blob == digest else { throw AgentWriteError.requestIDReused }
                return AgentWriteResult(status: try required(row[1].text.flatMap(AgentWriteResult.Status.init)),
                                        id: try required(row[2].text.flatMap(NoteID.init)),
                                        revision: try required(row[3].text.flatMap(RevisionID.init)),
                                        conflictOf: row[4].text.flatMap(NoteID.init))
            }
            let result = try apply(operation, at: date)
            try database.run("""
                INSERT INTO agent_request (request_id, digest, status, note_id, revision, conflict_of)
                VALUES (?, ?, ?, ?, ?, ?)
                """, [.text(key), .blob(digest), .text(result.status.rawValue), .text(result.id.description),
                      .text(result.revision.description), .optional(result.conflictOf)])
            return result
        }
    }

    private func apply(_ operation: AgentWrite, at date: Date) throws -> AgentWriteResult {
        switch operation {
        case .create(let text, let isPinned, let folder, let agentFlag):
            // why: validate ではなく要求 ID の照合の後で検査する。この検査より前の版で確定した同じ要求の再送に、記録した結果を返すため
            guard !SecretRedactor.containsPlaceholder(text) else {
                throw AgentWriteError.invalidArgument("新規作成の text に伏せ字 ⟦secret:N⟧ は使えません")
            }
            let note = Note(id: NoteID(), body: try withinLimit(Body([.text(text)])), revision: RevisionID(),
                            createdAt: date, modifiedAt: date, isPinned: isPinned, folder: folder, agentFlag: agentFlag)
            try write(note)
            try markPending(note)
            return try result(.saved, of: note.id)
        case .update(let id, let base, let text):
            let current = try live(id)
            let restored = try restoringSecrets(in: text, of: current, basedOn: base)
            switch try applySave(withinLimit(Body([.text(restored)])), for: id, basedOn: base, at: date) {
            case .saved: return try result(.saved, of: id)
            case .unchanged: return try result(.unchanged, of: id)
            case .forked(let copy): return try result(.forked, of: copy)
            case .redirected(let copy, _): return try result(.redirected, of: copy)
            }
        case .append(let id, let base, let text):
            let note = try live(id, at: base)
            let restored = try restoringSecrets(in: text, of: note, basedOn: base)
            _ = try replace(note, id: id, with: withinLimit(Body(note.body.runs + [.text(restored)])), at: date)
            return try result(.saved, of: id)
        case .setMetadata(let id, let base, let isPinned, let folder, let agentFlag):
            let note = try live(id, at: base)
            let updated = try applyMetadata(to: note, isPinned: isPinned, folder: folder, agentFlag: agentFlag, at: date)
            return try result(updated.revision == note.revision ? .unchanged : .saved, of: id)
        case .completeTodo(let id):
            // 書き出し後に別のフォルダへ移動したメモを更新しないよう、保存と同じトランザクションで判定する
            let note = try live(id)
            guard note.folder == Note.todoFolder else { throw AgentWriteError.notFound }
            let updated = try applyMetadata(to: note, isPinned: nil, folder: nil, agentFlag: nil, agentStatus: .done, at: date)
            return try result(updated.revision == note.revision ? .unchanged : .saved, of: id)
        case .setStatus(let id, let base, let status, let link, let log, let appendLog):
            let note = try live(id, at: base)
            var nextLog = log
            if let appendLog {
                if let line = appendLog, !line.isEmpty, let previous = note.agentLog, !previous.isEmpty {
                    nextLog = .some(previous + (previous.last?.isNewline == true ? "" : "\n") + line)
                } else {
                    nextLog = .some(appendLog)
                }
            }
            let updated = try applyMetadata(to: note, isPinned: nil, folder: nil, agentFlag: nil,
                                            agentStatus: status, sessionLink: link, agentLog: nextLog, at: date)
            return try result(updated.revision == note.revision ? .unchanged : .saved, of: id)
        }
    }

    /// 削除済みを含めて存在しない行を NOT_FOUND にし、暗黙の作成・復活を防止する
    private func live(_ id: NoteID, at base: RevisionID? = nil) throws -> Note {
        guard let note = try note(id), note.deletedAt == nil else { throw AgentWriteError.notFound }
        if let base, note.revision != base { throw AgentWriteError.revisionConflict }
        return note
    }

    /// 伏せ字 `⟦secret:N⟧` を、書き出しと同じ規則で `note` の本文から検出した N 番目の元の値へ戻す。
    /// 伏せ字が無ければ何もしない。N は版が同じ本文でしか一致しないので、`base` が現在の版と違えば特定できず、
    /// 衝突の複製（誤った値を入れうる）を作らず拒否する。伏せ字を消した書き戻しは復元しないので、その値の削除になる
    private func restoringSecrets(in text: String, of note: Note, basedOn base: RevisionID) throws -> String {
        guard SecretRedactor.containsPlaceholder(text) else { return text }
        guard note.revision == base else { throw AgentWriteError.revisionConflict }
        let restored = SecretRedactor.restore(text, secrets: SecretRedactor.redact(note.body).secrets)
        guard restored.missing.isEmpty else {
            throw AgentWriteError.invalidArgument("存在しない伏せ字の番号があります: \(restored.missing.map(String.init).joined(separator: ", "))")
        }
        return restored.text
    }

    private func withinLimit(_ body: Body) throws -> Body {
        guard body.json().count <= Body.maxEncodedBytes else { throw StoreError.bodyTooLarge }
        return body
    }

    private func result(_ status: AgentWriteResult.Status, of id: NoteID) throws -> AgentWriteResult {
        let note = try required(note(id))
        return AgentWriteResult(status: status, id: note.id, revision: note.revision, conflictOf: note.conflict?.originalID)
    }
}

extension AgentWrite {
    func validate() throws(AgentWriteError) {
        switch self {
        case .create(_, _, let folder, let agentFlag):
            try Self.check(folder, "folder")
            try Self.check(agentFlag, "agent_flag")
        case .update, .completeTodo:
            break
        case .append(_, _, let text):
            guard !text.isEmpty else { throw .invalidArgument("text に空でない文字列を指定してください") }
        case .setMetadata(_, _, let isPinned, let folder, let agentFlag):
            guard isPinned != nil || folder != nil || agentFlag != nil else {
                throw .invalidArgument("is_pinned、folder、agent_flag のいずれかを指定してください")
            }
            try Self.check(folder ?? nil, "folder")
            try Self.check(agentFlag ?? nil, "agent_flag")
        case .setStatus(_, _, let status, let link, let log, let appendLog):
            guard status != nil || link != nil || log != nil || appendLog != nil else {
                throw .invalidArgument("status、link、log、append_log のいずれかを指定してください")
            }
            guard log == nil || appendLog == nil else { throw .invalidArgument("log と append_log は同時に指定できません") }
            if let link = link ?? nil, !link.isEmpty { try Self.checkLink(link) }
        }
    }

    private static func checkLink(_ link: String) throws(AgentWriteError) {
        guard !link.unicodeScalars.contains(where: { $0.properties.generalCategory == .control || $0.properties.isWhitespace }),
              link.utf8.count <= 2048, let url = URL(string: link), url.scheme != nil
        else { throw .invalidArgument("link は空白と制御文字を含まない 2048 バイト以内のスキーム付き URL にしてください") }
    }

    private static func check(_ value: String?, _ name: String) throws(AgentWriteError) {
        guard let value else { return }
        guard !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              !value.unicodeScalars.contains(where: { $0.properties.generalCategory == .control }),
              value.utf8.count <= 255
        else { throw .invalidArgument("\(name) は空白だけでも制御文字を含んでもいけない 255 バイト以内の文字列にしてください") }
    }

    /// ツール名と正規化した引数の SHA-256。作成の省略値は既定値と同じ操作として扱う
    var digest: Data {
        var fields: [String: Any]
        switch self {
        case .create(let text, let isPinned, let folder, let agentFlag):
            fields = ["tool": "nota_create_note", "text": text, "is_pinned": isPinned,
                      "folder": folder ?? NSNull(), "agent_flag": agentFlag ?? NSNull()]
        case .update(let id, let base, let text):
            fields = ["tool": "nota_update_note", "id": id.description, "base_revision": base.description, "text": text]
        case .append(let id, let base, let text):
            fields = ["tool": "nota_append_note", "id": id.description, "base_revision": base.description, "text": text]
        case .setMetadata(let id, let base, let isPinned, let folder, let agentFlag):
            fields = ["tool": "nota_set_metadata", "id": id.description, "base_revision": base.description]
            if let isPinned { fields["is_pinned"] = isPinned }
            if let folder { fields["folder"] = folder ?? NSNull() }
            if let agentFlag { fields["agent_flag"] = agentFlag ?? NSNull() }
        case .setStatus(let id, let base, let status, let link, let log, let appendLog):
            fields = ["tool": "nota_set_status", "id": id.description]
            if let base { fields["base_revision"] = base.description }
            if let status { fields["status"] = status?.rawValue ?? NSNull() }
            if let link { fields["link"] = link ?? NSNull() }
            if let log { fields["log"] = log ?? NSNull() }
            if let appendLog { fields["append_log"] = appendLog ?? NSNull() }
        case .completeTodo(let id):
            fields = ["tool": "nota_complete_todo", "id": id.description]
        }
        // 文字列、真偽値、null だけの辞書は、JSON に必ず直列化できる
        let canonical = try! JSONSerialization.data(withJSONObject: fields, options: [.sortedKeys])
        return Data(SHA256.hash(data: canonical))
    }
}
