import Darwin
import Foundation
import NotaModel
import NotaStore
import SQLite3
import Testing

/// 書き出した出力先を、nota-mcp のプロセスが読み取る
struct MCPReaderTests {
    let workspace = Workspace()

    /// 要求を 1 行ずつ送り、応答を id の順に返す
    private func exchange(_ requests: [[String: Any]], allowWrite: Bool = false) throws -> [[String: Any]] {
        // swift test は debug の構成でビルドする。Swift Testing はテストの bundle の場所を公開しないので、ソースの場所から求める
        let products = URL(filePath: #filePath).appending(path: "../../../.build/debug").standardizedFileURL
        let process = Process()
        process.executableURL = products.appending(path: "nota-mcp")
        process.arguments = allowWrite ? ["--allow-write"] : []
        process.environment = ["NOTA_EXPORT_DIR": workspace.root.path, "HOME": workspace.directory.path]
        let input = Pipe(), output = Pipe()
        process.standardInput = input
        process.standardOutput = output
        try process.run()
        var lines = Data()
        for request in requests {
            lines.append(try JSONSerialization.data(withJSONObject: request))
            lines.append(0x0A)
        }
        input.fileHandleForWriting.write(lines)
        try input.fileHandleForWriting.close()
        let data = output.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        #expect(process.terminationStatus == 0)
        return try data.split(separator: 0x0A).map { try #require(try JSONSerialization.jsonObject(with: $0) as? [String: Any]) }
    }

    private func call(_ tool: String, _ arguments: [String: Any]) throws -> [String: Any] {
        let response = try #require(try exchange([["jsonrpc": "2.0", "id": 1, "method": "tools/call",
                                                    "params": ["name": tool, "arguments": arguments]]]).first)
        return try #require(response["result"] as? [String: Any])
    }

    private func errorCode(_ result: [String: Any]) throws -> String? {
        guard result["isError"] as? Bool == true else { return nil }
        let text = try #require(((result["content"] as? [[String: Any]])?.first)?["text"] as? String)
        return (try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any])?["code"] as? String
    }

    private func exported(_ body: String = "本文") async throws -> (NoteStore, Note) {
        let store = try workspace.open(), id = NoteID()
        _ = try await store.save(text(body), for: id, basedOn: nil)
        _ = try await workspace.export(from: store)
        return (store, try #require(try await store.note(id)))
    }

    private func execute(_ sql: String) throws {
        var handle: OpaquePointer?
        defer { sqlite3_close_v2(handle) }
        #expect(sqlite3_open_v2(workspace.file("index.sqlite").path, &handle, SQLITE_OPEN_READWRITE, nil) == SQLITE_OK)
        #expect(sqlite3_exec(handle, sql, nil, nil, nil) == SQLITE_OK)
    }

    @Test func readsTheNoteAndDeclaresOutputSchemas() async throws {
        let (_, note) = try await exported()
        let result = try call("nota_read_note", ["id": note.id.description])
        let content = try #require(result["structuredContent"] as? [String: Any])
        #expect((content["note"] as? [String: Any])?["revision"] as? String == note.revision.description)
        #expect((content["note"] as? [String: Any])?["agent_log"] is NSNull)
        #expect((content["markdown"] as? String)?.contains("本文") == true)

        let list = try #require(try exchange([["jsonrpc": "2.0", "id": 1, "method": "tools/list"]]).first)
        let tools = try #require((list["result"] as? [String: Any])?["tools"] as? [[String: Any]])
        #expect(tools.count == 7 && tools.allSatisfy { $0["outputSchema"] is [String: Any] })
        #expect(tools.contains { $0["name"] as? String == "nota_list_todos" })
    }

    @Test func stdioStatusRequiresOnlyIDsAndOneChange() throws {
        let list = try #require(try exchange([["jsonrpc": "2.0", "id": 1, "method": "tools/list"]], allowWrite: true).first)
        let tools = try #require((list["result"] as? [String: Any])?["tools"] as? [[String: Any]])
        let tool = try #require(tools.first { $0["name"] as? String == "nota_set_status" })
        let schema = try #require(tool["inputSchema"] as? [String: Any])
        #expect(schema["required"] as? [String] == ["request_id", "id"])
        let changes = try #require(schema["anyOf"] as? [[String: [String]]])
        #expect(changes.compactMap { $0["required"]?.first } == ["status", "link", "log", "append_log"])
        #expect((schema["not"] as? [String: [String]])?["required"] == ["log", "append_log"])
        let properties = try #require(schema["properties"] as? [String: [String: Any]])
        #expect(properties["base_revision"]?["type"] as? [String] == ["string", "null"])
    }

    private func content(_ result: [String: Any]) throws -> [String: Any] {
        try #require(result["structuredContent"] as? [String: Any])
    }

    @Test func backlinksMergeRelationsPageAndRejectUnknownIDs() async throws {
        let store = try workspace.open()
        let target = NoteID(), linker = NoteID(), child = NoteID(), both = NoteID()
        let url = NoteLink.url(for: target)
        _ = try await store.save(text("対象"), for: target, basedOn: nil)
        _ = try await store.save(Body([.link(text: "x", url: url)]), for: linker, basedOn: nil)
        _ = try await store.save(text("子"), for: child, basedOn: nil, parentID: target)
        _ = try await store.save(Body([.link(text: "x", url: url)]), for: both, basedOn: nil, parentID: target)
        _ = try await workspace.export(from: store)

        let all = try content(call("nota_list_backlinks", ["id": target.description]))
        let items = try #require(all["items"] as? [[String: Any]])
        let relations = Dictionary(uniqueKeysWithValues: items.map { ($0["id"] as! String, $0["relations"] as! [String]) })
        #expect(relations == [linker.description: ["link"], child.description: ["parent"], both.description: ["link", "parent"]])
        #expect(items.first { $0["id"] as? String == child.description }?["parent_id"] as? String == target.description)

        let first = try content(call("nota_list_backlinks", ["id": target.description, "limit": 2]))
        #expect((first["items"] as? [Any])?.count == 2 && first["next_offset"] as? Int == 2)
        let second = try content(call("nota_list_backlinks", ["id": target.description, "limit": 2, "offset": 2]))
        #expect((second["items"] as? [Any])?.count == 1 && second["next_offset"] is NSNull)

        let none = try content(call("nota_list_backlinks", ["id": linker.description]))
        #expect((none["items"] as? [Any])?.isEmpty == true)
        #expect(try errorCode(call("nota_list_backlinks", ["id": NoteID().description])) == "NOT_FOUND")
        #expect(try errorCode(call("nota_list_backlinks", ["id": "x"])) == "INVALID_ARGUMENT")
    }

    @Test func parentIDIsInSummariesAndReadNote() async throws {
        let store = try workspace.open()
        let parent = NoteID(), child = NoteID()
        _ = try await store.save(text("親"), for: parent, basedOn: nil)
        _ = try await store.save(text("子"), for: child, basedOn: nil, parentID: parent)
        _ = try await workspace.export(from: store)

        let read = try content(call("nota_read_note", ["id": child.description]))
        #expect((read["note"] as? [String: Any])?["parent_id"] as? String == parent.description)
        #expect((read["markdown"] as? String)?.contains("parent: nota://notes/\(parent)") == true)
        let root = try content(call("nota_read_note", ["id": parent.description]))
        #expect((root["note"] as? [String: Any])?["parent_id"] is NSNull)
        let list = try content(call("nota_list_notes", [:]))
        #expect((list["items"] as? [[String: Any]])?.allSatisfy { $0["parent_id"] != nil } == true)
    }

    @Test("nota_read_note の Markdown の本文は、字下げの行の先頭の空白が文字参照のままで、索引の本文と一致しない")
    func indentedMarkdownKeepsCharacterReference() async throws {
        let original = "段落\n\n    字下げ"
        let (_, note) = try await exported(original)

        let read = try content(call("nota_read_note", ["id": note.id.description]))
        let markdown = body(of: try #require(read["markdown"] as? String))
        let indexed = try workspace.query("SELECT body FROM note WHERE id = ?", note.id.description).first?.first

        #expect(markdown == "段落\n\n&#32;   字下げ")
        #expect(indexed == original)
        // 読み手が文字参照を復号せずに nota_update_note の text へ渡すと、`&#32;` が文字のまま保存される。復号を誰が担うかは判断待ち
        withKnownIssue("Markdown の文字参照を、MCP の応答と読み手のどちらで復号するかが未決定") {
            #expect(markdown == indexed)
        }
    }

    @Test func readAndListIncludeStatusAndLink() async throws {
        let (store, note) = try await exported()
        try await store.updateMetadata(for: note.id, agentStatus: .some(.needsAnswer), sessionLink: .some("https://example.com/s/1"))
        _ = try await workspace.export(from: store)

        let read = try #require(try call("nota_read_note", ["id": note.id.description])["structuredContent"] as? [String: Any])
        let summary = try #require(read["note"] as? [String: Any])
        #expect(summary["agent_status"] as? String == "needs_answer" && summary["session_link"] as? String == "https://example.com/s/1")
        #expect(summary["agent_flag"] is NSNull)
        #expect((read["markdown"] as? String)?.contains("agent_status: needs_answer\n") == true)

        let list = try #require(try call("nota_list_notes", [:])["structuredContent"] as? [String: Any])
        let items = try #require(list["items"] as? [[String: Any]])
        #expect(items.first?["agent_status"] as? String == "needs_answer")
    }

    @Test func todoDescriptionExcludesURLsAddedForSearch() async throws {
        let store = try workspace.open()
        let body = Body([.link(text: "資料を確認する", url: URL(string: "https://example.com/qz")!)])
        _ = try await store.save(body, for: NoteID(), basedOn: nil, initialFolder: "ToDo")
        _ = try await workspace.export(from: store)
        let page = try content(call("nota_list_todos", [:]))
        let item = try #require((page["items"] as? [[String: Any]])?.first)
        #expect(item["title"] as? String == "資料を確認する")
        #expect(item["description"] as? String == "")
        for term in ["qz", "example"] {
            let results = try content(call("nota_search_notes", ["query": term]))
            #expect((results["items"] as? [[String: Any]])?.count == 1)
        }
    }

    @Test func todoHidesTheTitleOfALinkedNote() async throws {
        let store = try workspace.open()
        let target = NoteID()
        _ = try await store.save(text("別フォルダの題名"), for: target, basedOn: nil)
        let body = Body([.text("資料を読む\n"), .link(text: "保存時の題名", url: NoteLink.url(for: target))])
        _ = try await store.save(body, for: NoteID(), basedOn: nil, initialFolder: "ToDo")
        _ = try await workspace.export(from: store)
        let page = try content(call("nota_list_todos", [:]))
        let item = try #require((page["items"] as? [[String: Any]])?.first)
        #expect(item["title"] as? String == "資料を読む")
        #expect(item["description"] as? String == "メモへのリンク")
    }

    @Test func todosPageOnlyOpenItemsByCreationDate() async throws {
        let store = try workspace.open()
        let first = NoteID(), second = NoteID(), done = NoteID(), other = NoteID()
        let date = Date(timeIntervalSince1970: 0)
        for (i, id) in [second, first, done, other].enumerated() {
            _ = try await store.save(text("買い物"), for: id, basedOn: nil, initialFolder: id == other ? "todo" : "ToDo",
                                     at: date + Double(i))
        }
        let change = try #require(try await store.updateMetadata(for: first, agentStatus: .working))
        _ = try await store.save(text("買い物\r\n牛乳\n\n卵"), for: first, basedOn: change.note.revision, at: date + 4)
        let older = try #require(try await store.note(second))
        _ = try await store.save(text("ゴミ袋を買う"), for: second, basedOn: older.revision, initialFolder: "別", at: date + 5)
        try await store.updateMetadata(for: done, agentStatus: .done)
        _ = try await workspace.export(from: store)

        let page = try content(call("nota_list_todos", ["limit": 1]))
        let items = try #require(page["items"] as? [[String: Any]])
        #expect(items.count == 1)
        let item = try #require(items.first)
        #expect(item["id"] as? String == first.description)
        #expect(item["title"] as? String == "買い物")
        #expect(item["description"] as? String == "牛乳\n\n卵")
        #expect(item["created"] as? String == "1970-01-01T00:00:01.000Z")
        #expect(item["revision"] as? String == (try await store.note(first))?.revision.description)
        #expect(item["agent_status"] as? String == "working")
        let next = try #require(page["next_offset"] as? Int)
        let last = try content(call("nota_list_todos", ["offset": next]))
        #expect(last["exported_at"] as? String == page["exported_at"] as? String)
        #expect(last["next_offset"] is NSNull)
        let rest = try #require(last["items"] as? [[String: Any]])
        #expect(rest.compactMap { $0["id"] as? String } == [second.description])
        #expect(rest.first?["description"] as? String == "" && rest.first?["agent_status"] is NSNull)
    }

    @Test func logIsInDetailsAndDoneIsExcludedFromBothQueues() async throws {
        let (store, note) = try await exported()
        let log = "- 済：調査\nOK\0完了"
        try await store.updateMetadata(for: note.id, agentFlag: "label1", agentStatus: .done, agentLog: log)
        let queued = NoteID()
        _ = try await store.save(text("未処理"), for: queued, basedOn: nil)
        try await store.updateMetadata(for: queued, agentFlag: "label1")
        _ = try await workspace.export(from: store)

        let read = try content(call("nota_read_note", ["id": note.id.description]))
        #expect((read["note"] as? [String: Any])?["agent_log"] as? String == log)
        #expect((read["markdown"] as? String)?.contains("agent_log: \"- 済：調査\\nOK\\u0000完了\"\n") == true)
        for args in [[:], ["agent_flag": "label1"]] {
            let page = try content(call("nota_list_agent_queue", args))
            let items = try #require(page["items"] as? [[String: Any]])
            #expect(items.compactMap { $0["id"] as? String } == [queued.description])
            #expect(items.first?["agent_log"] == nil)
        }
    }

    @Test func conflictCopiesAreExcludedFromAgentQueueAndTodosUntilCleared() async throws {
        let store = try workspace.open()
        let original = NoteID()
        let todoOriginal = NoteID()
        _ = try await store.save(text("元タスク"), for: original, basedOn: nil)
        try await store.updateMetadata(for: original, agentFlag: .some("label1"))
        _ = try await store.save(text("買う物"), for: todoOriginal, basedOn: nil, initialFolder: Note.todoFolder)

        let queueCopyRev = RevisionID()
        let queueCopy = Note(
            id: conflictCopyID(of: original, localRevision: queueCopyRev),
            body: text("衝突側のタスク"), revision: queueCopyRev, createdAt: .now, modifiedAt: .now,
            conflict: ConflictOrigin(originalID: original, baseRevision: nil, serverRevision: RevisionID(), localRevision: queueCopyRev),
            agentFlag: "label1"
        )
        let todoCopyRev = RevisionID()
        let todoCopy = Note(
            id: conflictCopyID(of: todoOriginal, localRevision: todoCopyRev),
            body: text("衝突側の買う物"), revision: todoCopyRev, createdAt: .now, modifiedAt: .now,
            conflict: ConflictOrigin(originalID: todoOriginal, baseRevision: nil, serverRevision: RevisionID(), localRevision: todoCopyRev),
            folder: Note.todoFolder
        )
        _ = try await store.applyServer(queueCopy, systemFields: Data("sf".utf8))
        _ = try await store.applyServer(todoCopy, systemFields: Data("sf".utf8))
        _ = try await workspace.export(from: store)

        let allNotes = try #require(try content(call("nota_list_notes", [:]))["items"] as? [[String: Any]])
        #expect(Set(allNotes.compactMap { $0["id"] as? String }) == [original.description, todoOriginal.description, queueCopy.id.description, todoCopy.id.description])

        // nota_list_agent_queue と nota_list_todos は衝突複製を既定除外する
        for args in [[:], ["agent_flag": "label1"]] {
            let queue = try #require(try content(call("nota_list_agent_queue", args))["items"] as? [[String: Any]])
            #expect(queue.compactMap { $0["id"] as? String } == [original.description])
        }
        let todos = try #require(try content(call("nota_list_todos", [:]))["items"] as? [[String: Any]])
        #expect(todos.compactMap { $0["id"] as? String } == [todoOriginal.description])

        _ = try await store.clearConflict(for: queueCopy.id)
        _ = try await store.clearConflict(for: todoCopy.id)
        _ = try await workspace.export(from: store)
        let queueAfter = try #require(try content(call("nota_list_agent_queue", [:]))["items"] as? [[String: Any]])
        #expect(Set(queueAfter.compactMap { $0["id"] as? String }) == [original.description, queueCopy.id.description])
        let todosAfter = try #require(try content(call("nota_list_todos", [:]))["items"] as? [[String: Any]])
        #expect(Set(todosAfter.compactMap { $0["id"] as? String }) == [todoOriginal.description, todoCopy.id.description])
    }

    /// 1 ページ目と 2 ページ目の間に書き出しを変える操作
    enum ChangeBetweenPages: CaseIterable, Sendable {
        case none, updateUnread, insert, deleteRead, processQueue
    }

    /// offset でたどると、ページの間の書き出しで並びがずれて重複・欠落が起きる。
    /// 設計の契約どおり exported_at が変わるので、利用者は変化を検知して先頭から取り直せば各メモを 1 回ずつ得る
    @Test(arguments: ChangeBetweenPages.allCases)
    func offsetPagesAcrossAnExportShiftButExportedAtChanges(change: ChangeBetweenPages) async throws {
        let store = try workspace.open()
        let base = Date(timeIntervalSince1970: 1_800_000_000)
        var oldestFirst: [NoteID] = []
        for i in 0..<6 {
            let id = NoteID()
            _ = try await store.save(text("合成 \(i)"), for: id, basedOn: nil, at: base + Double(i))
            try await store.updateMetadata(for: id, agentFlag: .some("label1"))
            oldestFirst.append(id)
        }
        _ = try await workspace.export(from: store)
        let newestFirst = Array(oldestFirst.reversed())
        let tool = change == .processQueue ? "nota_list_agent_queue" : "nota_list_notes"

        func walk(afterFirstPage: () async throws -> Void) async throws -> (ids: [String], exportedAt: [String]) {
            var ids: [String] = [], exportedAt: [String] = []
            var offset: Int? = 0
            while let current = offset {
                let page = try content(call(tool, ["limit": 2, "offset": current]))
                ids += try #require(page["items"] as? [[String: Any]]).compactMap { $0["id"] as? String }
                exportedAt.append(try #require(page["exported_at"] as? String))
                offset = page["next_offset"] as? Int
                if exportedAt.count == 1 { try await afterFirstPage() }
            }
            return (ids, exportedAt)
        }

        let start = Set(newestFirst.map(\.description))
        let walked = try await walk {
            switch change {
            case .none: return
            case .updateUnread:
                let oldest = try #require(try await store.note(oldestFirst[0]))
                _ = try await store.save(text("更新"), for: oldest.id, basedOn: oldest.revision, at: base + 100)
            case .insert: _ = try await store.save(text("追加"), for: NoteID(), basedOn: nil, at: base + 100)
            case .deleteRead: try await store.delete(newestFirst[0])
            case .processQueue:
                for id in newestFirst.prefix(2) { try await store.updateMetadata(for: id, agentFlag: .some(nil)) }
            }
            _ = try await workspace.export(from: store)
        }
        let restarted = try await walk {}
        let end = Set(restarted.ids)

        let duplicates = walked.ids.count - Set(walked.ids).count
        let omissions = start.intersection(end).subtracting(walked.ids).count
        let expected: (duplicates: Int, omissions: Int) = switch change {
        case .none: (0, 0)
        case .updateUnread: (1, 1)
        case .insert: (1, 0)
        case .deleteRead: (0, 1)
        case .processQueue: (0, 2)
        }
        #expect(duplicates == expected.duplicates && omissions == expected.omissions)
        #expect(Set(walked.exportedAt).count == (change == .none ? 1 : 2))
        #expect(restarted.ids.count == end.count && Set(restarted.exportedAt).count == 1)
        if change == .none { #expect(walked.ids == newestFirst.map(\.description)) }
    }

    @Test func largeOffsetReturnsAnEmptyPage() async throws {
        _ = try await exported()
        for tool in ["nota_list_notes", "nota_list_folders", "nota_list_agent_queue"] {
            let result = try call(tool, ["offset": Int64.max - 1])
            let content = try #require(result["structuredContent"] as? [String: Any])
            #expect((content["items"] as? [Any])?.isEmpty == true && content["next_offset"] is NSNull)
        }
    }

    @Test func rejectsIndexesOtherThanVersion6() async throws {
        let (_, note) = try await exported()
        try execute("UPDATE meta SET value = '5' WHERE key = 'schema_version'")
        #expect(try errorCode(call("nota_list_notes", [:])) == "UNSUPPORTED_EXPORT")
        try execute("UPDATE meta SET value = '6' WHERE key = 'schema_version'; ALTER TABLE note DROP COLUMN agent_log")
        #expect(try errorCode(call("nota_read_note", ["id": note.id.description])) == "UNSUPPORTED_EXPORT")
    }

    @Test func reportsMarkdownThatDoesNotMatchTheIndex() async throws {
        let (store, note) = try await exported("古い本文")
        // 書き出しが Markdown を更新し、索引の更新の前に止まった状態
        let indexCopy = try Data(contentsOf: workspace.file("index.sqlite"))
        _ = try await store.save(text("新しい本文"), for: note.id, basedOn: note.revision)
        _ = try await workspace.export(from: store)
        try indexCopy.write(to: workspace.file("index.sqlite"))
        #expect(try errorCode(call("nota_read_note", ["id": note.id.description])) == "EXPORT_INCONSISTENT")

        try FileManager.default.removeItem(at: workspace.file("notes/\(note.id).md"))
        #expect(try errorCode(call("nota_read_note", ["id": note.id.description])) == "EXPORT_INCONSISTENT")
        #expect(try errorCode(call("nota_read_note", ["id": NoteID().description])) == "NOT_FOUND")
    }

    @Test func rejectsLinksAndNonRegularFiles() async throws {
        let (_, note) = try await exported()
        let markdown = workspace.file("notes/\(note.id).md")
        let target = workspace.directory.appending(path: "target.md")
        try FileManager.default.moveItem(at: markdown, to: target)

        try FileManager.default.createSymbolicLink(at: markdown, withDestinationURL: target)
        #expect(try errorCode(call("nota_read_note", ["id": note.id.description])) == "PERMISSION_DENIED")
        try FileManager.default.removeItem(at: markdown)

        #expect(mkfifo(markdown.path, 0o600) == 0)
        #expect(try errorCode(call("nota_read_note", ["id": note.id.description])) == "PERMISSION_DENIED")
        try FileManager.default.removeItem(at: markdown)

        let index = workspace.file("index.sqlite")
        try FileManager.default.moveItem(at: index, to: workspace.directory.appending(path: "index.sqlite"))
        try FileManager.default.createSymbolicLink(at: index, withDestinationURL: workspace.directory.appending(path: "index.sqlite"))
        #expect(try errorCode(call("nota_list_notes", [:])) == "PERMISSION_DENIED")
        try FileManager.default.removeItem(at: index)
        try FileManager.default.moveItem(at: workspace.directory.appending(path: "index.sqlite"), to: index)

        let root = workspace.root
        let moved = workspace.directory.appending(path: "real-export")
        try FileManager.default.moveItem(at: root, to: moved)
        try FileManager.default.createSymbolicLink(at: root, withDestinationURL: moved)
        #expect(try errorCode(call("nota_list_notes", [:])) == "PERMISSION_DENIED")
    }

    @Test func rejectsUncommittedHotJournalInsteadOfReturningDirtyRows() async throws {
        let store = try workspace.open()
        let id = NoteID()
        _ = try await store.save(text("確定済み本文"), for: id, basedOn: nil)
        _ = try await workspace.export(from: store)

        let indexURL = workspace.file("index.sqlite")
        let journalURL = workspace.file("index.sqlite-journal")
        var writer: OpaquePointer?
        #expect(sqlite3_open_v2(indexURL.path, &writer, SQLITE_OPEN_READWRITE, nil) == SQLITE_OK)
        #expect(sqlite3_exec(writer, "PRAGMA journal_mode = DELETE; PRAGMA cache_size = 1; PRAGMA cache_spill = 1; BEGIN IMMEDIATE;", nil, nil, nil) == SQLITE_OK)
        let dirty = String(repeating: "a", count: 4000)
        for i in 0..<40 {
            #expect(sqlite3_exec(writer, "INSERT INTO meta (key, value) VALUES ('k\(i)', '\(dirty)');", nil, nil, nil) == SQLITE_OK)
        }
        #expect(sqlite3_exec(writer, "UPDATE note SET title = '未コミット';", nil, nil, nil) == SQLITE_OK)
        let dirtyDB = try Data(contentsOf: indexURL)
        let hotJournal = try Data(contentsOf: journalURL)
        #expect(sqlite3_exec(writer, "ROLLBACK;", nil, nil, nil) == SQLITE_OK)
        sqlite3_close_v2(writer)

        // 異常終了でホットジャーナルが残った状態を復元する
        try dirtyDB.write(to: indexURL)
        try hotJournal.write(to: journalURL)

        let response = try call("nota_list_notes", [:])
        #expect(try errorCode(response) == "EXPORT_INCONSISTENT")
    }
}
