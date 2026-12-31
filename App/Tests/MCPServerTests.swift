import Darwin
import Foundation
import NotaModel
import NotaStore
import Testing

/// アプリのソケットに、nota-mcp と同じ枠で要求を送る
@MainActor
struct MCPServerTests {
    let directory = URL(fileURLWithPath: "/tmp/nota-\(UUID().uuidString.prefix(8))", isDirectory: true)
    var socket: URL { directory.appending(path: "run/mcp.sock") }

    private func start(_ library: Library, permitted: @escaping @MainActor () -> Bool = { true }) throws -> MCPServer {
        try MCPServer(path: socket) { request in
            await MCPRequest.respond(to: request, library: library, permitted: permitted)
        }
    }

    private func call(_ tool: String, _ arguments: [String: Any]) async throws -> [String: Any] {
        let request = try JSONSerialization.data(withJSONObject: ["version": 1, "tool": tool, "arguments": arguments])
        return try await send(request)
    }

    private func send(_ payload: Data, declaredLength: Int? = nil) async throws -> [String: Any] {
        let path = socket.path
        let response = try #require(await Task.detached { exchange(path: path, payload: payload, declaredLength: declaredLength) }.value)
        return try #require(try JSONSerialization.jsonObject(with: response) as? [String: Any])
    }

    private func code(_ response: [String: Any]) -> String? {
        (response["error"] as? [String: Any])?["code"] as? String
    }

    @Test func createsANoteOverTheOwnerOnlySocket() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory.appending(path: "store"))
        let library = Library(store: store)
        var writes = 0
        library.didWrite = { writes += 1 }
        let server = try start(library)
        defer { server.stop() }
        #expect(try permissions(of: socket.deletingLastPathComponent()) == 0o700)
        #expect(try permissions(of: socket) == 0o600)

        let requestID = UUID().uuidString.lowercased()
        let arguments: [String: Any] = ["request_id": requestID, "text": "IPC", "is_pinned": true, "agent_flag": "label1"]
        let response = try await call("nota_create_note", arguments)
        let result = try #require(response["result"] as? [String: Any])
        let id = try #require((result["id"] as? String).flatMap(NoteID.init))
        #expect(result["request_id"] as? String == requestID && result["status"] as? String == "saved")
        #expect(result["conflict_of"] is NSNull)
        let note = try #require(try await store.note(id))
        #expect(note.body == Body([.text("IPC")]) && note.isPinned && note.agentFlag == "label1")
        #expect(result["revision"] as? String == note.revision.description)
        #expect(library.notes.map(\.id) == [id] && writes > 0)
        #expect(try await store.pendingItems() == [.note(id)])

        // 応答を失ったクライアントの再送は、同じ結果を返してメモを増やさない
        let resent = try await call("nota_create_note", arguments)
        #expect(resent["result"] as? NSDictionary == result as NSDictionary)
        #expect(try await store.notes().count == 1)
    }

    @Test func revokedPermissionRejectsBeforeWriting() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory.appending(path: "store"))
        let server = try start(Library(store: store)) { false }
        defer { server.stop() }
        let response = try await call("nota_create_note", ["request_id": UUID().uuidString.lowercased(), "text": "拒否"])
        #expect(code(response) == "PERMISSION_DENIED")
        #expect((response["error"] as? [String: Any])?["retryable"] as? Bool == false)
        #expect(try await store.notes().isEmpty)
        #expect(code(try await call("nota_complete_todo", ["request_id": UUID().uuidString.lowercased(),
                                                           "id": NoteID().description])) == "PERMISSION_DENIED")
    }

    @Test func completesOnlyCurrentTodosAndPreservesLogAndLink() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory.appending(path: "store"))
        let server = try start(Library(store: store))
        defer { server.stop() }
        let id = NoteID()
        _ = try await store.save(Body([.text("確認")]), for: id, basedOn: nil, initialFolder: Note.todoFolder)
        func complete(_ id: NoteID) async throws -> [String: Any] {
            try await call("nota_complete_todo", ["request_id": UUID().uuidString.lowercased(), "id": id.description])
        }
        try await store.updateMetadata(for: id, folder: "todo", agentStatus: .working,
                                       sessionLink: "example://session/1", agentLog: "記録")
        let moved = try #require(try await store.note(id))
        #expect(code(try await complete(id)) == "NOT_FOUND")
        #expect(try await store.note(id) == moved)
        #expect(code(try await complete(NoteID())) == "NOT_FOUND")
        try await store.updateMetadata(for: id, folder: Note.todoFolder)
        let response = try await complete(id)
        #expect((response["result"] as? [String: Any])?["id"] as? String == id.description)
        let saved = try #require(try await store.note(id))
        #expect(saved.agentStatus == .done && saved.agentLog == moved.agentLog && saved.sessionLink == moved.sessionLink)
        let repeated = try await complete(id)
        #expect((repeated["result"] as? [String: Any])?["status"] as? String == "unchanged")
    }

    @Test func rejectsMalformedAndOversizedRequests() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory.appending(path: "store"))
        let server = try start(Library(store: store))
        defer { server.stop() }
        let requestID = UUID().uuidString.lowercased()
        let invalid: [(String, [String: Any])] = [
            ("nota_complete_todo", ["request_id": requestID, "id": NoteID().description, "log": "上書き"]),
            ("nota_create_note", ["request_id": requestID, "text": "x", "extra": 1]),
            ("nota_create_note", ["request_id": requestID.uppercased(), "text": "x"]),
            ("nota_create_note", ["request_id": requestID, "text": "x", "is_pinned": 1]),
            ("nota_create_note", ["request_id": requestID, "text": "x", "folder": " "]),
            ("nota_set_metadata", ["request_id": requestID, "id": NoteID().description, "base_revision": RevisionID().description]),
            ("nota_set_status", ["request_id": requestID, "id": NoteID().description, "base_revision": RevisionID().description,
                                 "status": "finished"]),
            ("nota_set_status", ["request_id": requestID, "id": NoteID().description, "base_revision": RevisionID().description,
                                 "status": 1]),
            ("nota_set_status", ["request_id": requestID, "id": NoteID().description, "base_revision": RevisionID().description,
                                 "status": "done", "link": "not a url"]),
        ]
        for (tool, arguments) in invalid {
            #expect(code(try await call(tool, arguments)) == "INVALID_ARGUMENT")
        }
        #expect(code(try await call("nota_read_note", ["id": NoteID().description])) == "PERMISSION_DENIED")
        let missing = ["request_id": requestID, "id": NoteID().description, "base_revision": RevisionID().description, "text": "x"]
        #expect(code(try await call("nota_append_note", missing)) == "NOT_FOUND")
        let oversized = try await send(Data(), declaredLength: MCPServer.maxFrameBytes + 1)
        #expect(code(oversized) == "INVALID_ARGUMENT")
        #expect(try await store.notes().isEmpty)
    }

    @Test func statusWithoutBasePreservesDraftAndUpdatesOnlySpecifiedFields() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory.appending(path: "store"))
        let library = Library(store: store)
        try await library.newNote()
        let id = try #require(library.selection)
        let session = library.openSession(for: id)
        _ = await library.content(of: session)
        let loaded = try #require(session.revision)
        let draft = Body([.text("編集中")])
        library.edit(draft, in: session)
        let server = try start(library)
        defer { server.stop() }

        func update(_ fields: [String: Any]) async throws -> [String: Any] {
            var args = fields
            args["request_id"] = UUID().uuidString.lowercased()
            args["id"] = id.description
            return try await call("nota_set_status", args)
        }

        let first = try await update(["status": "working", "link": "orca://session/1", "log": "調査"])
        #expect((first["result"] as? [String: Any])?["status"] as? String == "saved")
        #expect(session.draft == draft && session.revision != loaded)
        let append = try await update(["base_revision": NSNull(), "append_log": "OK"])
        #expect((append["result"] as? [String: Any])?["revision"] as? String == session.revision?.description)
        library.close(session)
        await library.written()
        let notes = try await store.notes()
        let saved = try #require(notes.first)
        #expect(notes.count == 1 && saved.body == draft && saved.agentLog == "調査\nOK")
        #expect(saved.agentStatus == .working && saved.sessionLink == "orca://session/1")
        #expect(code(try await update(["base_revision": loaded.description, "status": "done"])) == "REVISION_CONFLICT")
        #expect(code(try await update(["log": NSNull(), "append_log": "追記"])) == "INVALID_ARGUMENT")
        #expect(code(try await update([:])) == "INVALID_ARGUMENT")
        #expect(code(try await update(["base_revision": "", "link": ""])) == "INVALID_ARGUMENT")
        #expect(code(try await update(["status": NSNull(), "link": "", "log": NSNull()])) == nil)
        let cleared = try #require(try await store.note(id))
        #expect(cleared.agentStatus == nil && cleared.sessionLink == nil && cleared.agentLog == nil)
    }

    @Test func agentUpdateKeepsTheUnsavedDraft() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory.appending(path: "store"))
        let library = Library(store: store)
        try await library.newNote()
        let id = try #require(library.selection)
        let session = library.openSession(for: id)
        _ = await library.content(of: session)
        let loaded = try #require(try await store.note(id))
        library.edit(Body([.text("画面の入力")]), in: session)
        let server = try start(library)
        defer { server.stop() }

        let response = try await call("nota_update_note", ["request_id": UUID().uuidString.lowercased(), "id": id.description,
                                                           "base_revision": loaded.revision.description, "text": "エージェント"])
        #expect((response["result"] as? [String: Any])?["status"] as? String == "saved")
        #expect(session.draft == Body([.text("画面の入力")]))
        library.close(session)
        await library.written()
        let bodies = try await store.notes().map(\.body)
        #expect(bodies.count == 2 && bodies.contains(Body([.text("エージェント")])) && bodies.contains(Body([.text("画面の入力")])))
    }

    @Test func resentMetadataKeepsTheDraftBasedOnTheLoadedRevision() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try NoteStore(directory: directory.appending(path: "store"))
        let library = Library(store: store)
        try await library.newNote()
        let id = try #require(library.selection)
        let session = library.openSession(for: id)
        _ = await library.content(of: session)
        let loaded = try #require(try await store.note(id))
        library.edit(Body([.text("画面の入力")]), in: session)

        // 画面のセッションが観測しないまま、メタデータの変更と本文の更新が確定した状態
        let requestID = UUID()
        let metadata = AgentWrite.setMetadata(id: id, baseRevision: loaded.revision, isPinned: true, folder: nil, agentFlag: nil)
        let first = try await store.perform(metadata, requestID: requestID)
        _ = try await store.perform(.update(id: id, baseRevision: first.revision, text: "エージェント"), requestID: UUID())
        let server = try start(library)
        defer { server.stop() }

        let resent = try await call("nota_set_metadata", ["request_id": requestID.uuidString.lowercased(), "id": id.description,
                                                         "base_revision": loaded.revision.description, "is_pinned": true])
        #expect((resent["result"] as? [String: Any])?["revision"] as? String == first.revision.description)
        library.close(session)
        await library.written()
        let bodies = try await store.notes().map(\.body)
        #expect(bodies.count == 2 && bodies.contains(Body([.text("エージェント")])) && bodies.contains(Body([.text("画面の入力")])))
    }

    @Test func concurrentStartsBindExactlyOneServer() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let path = socket
        // why: 並行した起動が umask の変更と復元を交互に行うので、他のテストに残らないよう元の値に戻す
        let mask = umask(0o022)
        defer { umask(mask) }
        let servers = await withTaskGroup(of: MCPServer?.self) { group in
            for _ in 0..<8 {
                group.addTask { try? MCPServer(path: path) { $0 } }
            }
            var started: [MCPServer] = []
            for await server in group { if let server { started.append(server) } }
            return started
        }
        #expect(servers.count == 1)
        #expect(try permissions(of: socket.deletingLastPathComponent().appending(path: "mcp.lock")) == 0o600)
        for server in servers { server.stop() }
    }

    @Test func leavesForeignFilesAndLiveSocketsInPlace() async throws {
        defer { try? FileManager.default.removeItem(at: directory) }
        let library = Library(store: try NoteStore(directory: directory.appending(path: "store")))
        try FileManager.default.createDirectory(at: socket.deletingLastPathComponent(), withIntermediateDirectories: true)

        try Data("通常ファイル".utf8).write(to: socket)
        #expect(throws: MCPServerError.self) { try start(library) }
        #expect(try Data(contentsOf: socket) == Data("通常ファイル".utf8))
        try FileManager.default.removeItem(at: socket)

        try FileManager.default.createSymbolicLink(at: socket, withDestinationURL: directory.appending(path: "target"))
        #expect(throws: MCPServerError.self) { try start(library) }
        #expect(try FileManager.default.destinationOfSymbolicLink(atPath: socket.path) == directory.appending(path: "target").path)
        try FileManager.default.removeItem(at: socket)

        let server = try start(library)
        #expect(throws: MCPServerError.self) { try start(library) }
        #expect(FileManager.default.fileExists(atPath: socket.path))
        server.stop()
        #expect(!FileManager.default.fileExists(atPath: socket.path))

        // 異常終了したプロセスが残したソケットは置換する
        let stale = Darwin.socket(AF_UNIX, SOCK_STREAM, 0)
        _ = withSocketAddress(socket.path) { bind(stale, $0, $1) }
        close(stale)
        let replaced = try start(library)
        replaced.stop()
    }
}

private func permissions(of url: URL) throws -> Int {
    try #require(try FileManager.default.attributesOfItem(atPath: url.path)[.posixPermissions] as? Int)
}

private func withSocketAddress<T>(_ path: String, _ body: (UnsafePointer<sockaddr>, socklen_t) -> T) -> T {
    var address = sockaddr_un()
    address.sun_family = sa_family_t(AF_UNIX)
    withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: Array(path.utf8)) }
    return withUnsafePointer(to: &address) {
        $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { body($0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
    }
}

private func exchange(path: String, payload: Data, declaredLength: Int?) -> Data? {
    let descriptor = socket(AF_UNIX, SOCK_STREAM, 0)
    defer { close(descriptor) }
    guard withSocketAddress(path, { connect(descriptor, $0, $1) }) == 0 else { return nil }
    var frame = withUnsafeBytes(of: UInt32(declaredLength ?? payload.count).bigEndian) { Data($0) }
    frame.append(payload)
    guard frame.withUnsafeBytes({ write(descriptor, $0.baseAddress!, frame.count) }) == frame.count else { return nil }
    var received = Data()
    var buffer = [UInt8](repeating: 0, count: 65_536)
    while case let count = read(descriptor, &buffer, buffer.count), count > 0 {
        received.append(contentsOf: buffer[..<count])
    }
    guard received.count >= 4 else { return nil }
    let length = received.prefix(4).reduce(0) { $0 << 8 | Int($1) }
    return received.count == 4 + length ? received.dropFirst(4) : nil
}
