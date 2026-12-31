import Darwin
import Foundation
import NotaModel
import NotaStore
import Testing

struct StatusCommandTests {
    let path = "/tmp/nota-\(UUID().uuidString).sock"

    let workspace = Workspace()

    private func run(_ arguments: [String]) throws -> (Process, Pipe, Pipe) {
        let process = Process()
        process.executableURL = URL(filePath: #filePath).appending(path: "../../../.build/debug/nota-mcp").standardizedFileURL
        process.environment = ["NOTA_MCP_SOCKET": path, "NOTA_EXPORT_DIR": workspace.root.path]
        process.arguments = arguments
        process.standardInput = FileHandle.nullDevice
        let output = Pipe(), errors = Pipe()
        process.standardOutput = output
        process.standardError = errors
        try process.run()
        return (process, output, errors)
    }

    private func exchange(_ command: [String], tool: String, id: String) throws -> [String: Any] {
        let server = socket(AF_UNIX, SOCK_STREAM, 0)
        try #require(server >= 0)
        defer { close(server) }
        var address = sockaddr_un()
        address.sun_family = sa_family_t(AF_UNIX)
        withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: path.utf8) }
        let bound = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(server, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
        try #require(bound == 0)
        defer { unlink(path) }
        try #require(chmod(path, 0o600) == 0 && listen(server, 1) == 0)

        let (process, output, errors) = try run(command)
        var event = pollfd(fd: server, events: Int16(POLLIN), revents: 0)
        try #require(poll(&event, 1, 5000) == 1)
        let client = accept(server, nil, nil)
        try #require(client >= 0)
        defer { close(client) }
        var size: UInt32 = 0
        try #require(recv(client, &size, 4, MSG_WAITALL) == 4)
        let length = Int(size.bigEndian)
        try #require((1...4096).contains(length))
        var data = [UInt8](repeating: 0, count: length)
        try #require(recv(client, &data, length, MSG_WAITALL) == length)
        let request = try #require(try JSONSerialization.jsonObject(with: Data(data)) as? [String: Any])
        #expect(request["tool"] as? String == tool && request["version"] as? Int == 1)
        let args = try #require(request["arguments"] as? [String: Any])
        let key = try #require(args["request_id"] as? String)
        #expect(UUID(uuidString: key)?.uuidString.lowercased() == key)

        let result = ["status": "saved", "id": id, "revision": RevisionID().description]
        let response = try JSONSerialization.data(withJSONObject: ["result": result])
        var frame = withUnsafeBytes(of: UInt32(response.count).bigEndian) { Data($0) }
        frame.append(response)
        try FileHandle(fileDescriptor: client, closeOnDealloc: false).write(contentsOf: frame)
        process.waitUntilExit()
        #expect(process.terminationStatus == 0)
        #expect(errors.fileHandleForReading.readDataToEndOfFile().isEmpty)
        let stdout = output.fileHandleForReading.readDataToEndOfFile()
        #expect(stdout.filter { $0 == 10 }.count == 1)
        let expected = command.first == "todo" ? ["id": id] : result
        #expect(try JSONSerialization.jsonObject(with: stdout) as? [String: String] == expected)
        return args
    }

    @Test func sendsOnlySelectedFieldsAndPrintsOneResult() throws {
        let id = NoteID().description
        let args = try exchange(["set-status", id.uppercased(), "--link", "clear", "--append-log", "- 済：確認"],
                                tool: "nota_set_status", id: id)
        #expect(Set(args.keys) == ["id", "request_id", "link", "append_log"])
        #expect(args["id"] as? String == id && args["link"] is NSNull && args["append_log"] as? String == "- 済：確認")
    }

    @Test func todoListReturnsAllOpenTodosFromOneExport() async throws {
        let store = try workspace.open()
        let ids = (0...100).map { _ in NoteID() }
        for (index, id) in ids.enumerated() {
            _ = try await store.save(text("題名\n説明"), for: id, basedOn: nil, initialFolder: Note.todoFolder,
                                     at: Date(timeIntervalSince1970: Double(index)))
        }
        _ = try await store.save(text("別のメモ"), for: NoteID(), basedOn: nil, initialFolder: "todo")
        let done = NoteID()
        _ = try await store.save(text("完了"), for: done, basedOn: nil, initialFolder: Note.todoFolder)
        try await store.updateMetadata(for: done, agentStatus: .done)
        _ = try await workspace.export(from: store)
        let (process, output, errors) = try run(["todo", "list"])
        let stdout = output.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        #expect(process.terminationStatus == 0)
        #expect(errors.fileHandleForReading.readDataToEndOfFile().isEmpty)
        let page = try #require(try JSONSerialization.jsonObject(with: stdout) as? [String: Any])
        let items = try #require(page["items"] as? [[String: Any]])
        #expect(items.compactMap { $0["id"] as? String } == ids.reversed().map(\.description))
        let item = try #require(items.first)
        #expect(item["title"] as? String == "題名" && item["description"] as? String == "説明")
        #expect(item["created"] as? String == "1970-01-01T00:01:40.000Z" && item["agent_status"] is NSNull)
    }

    @Test func todoAddAlwaysCreatesAnUnpinnedUnlabelledTodo() throws {
        for description in [[], ["--description", "説明\n続き"]] {
            let args = try exchange(["todo", "add", "題名"] + description, tool: "nota_create_note", id: NoteID().description)
            #expect(Set(args.keys) == ["request_id", "folder", "text"])
            #expect(args["folder"] as? String == "ToDo")
            #expect(args["text"] as? String == (description.isEmpty ? "題名" : "題名\n説明\n続き"))
        }
    }

    @Test func todoDoneOnlySendsTheIDToTheRestrictedOperation() throws {
        let id = NoteID().description
        let args = try exchange(["todo", "done", id.uppercased()], tool: "nota_complete_todo", id: id)
        #expect(Set(args.keys) == ["request_id", "id"])
        #expect(args["id"] as? String == id)
    }

    @Test func reportsInvalidInputAndMissingSocketOnStderr() throws {
        let id = NoteID().description
        let invalid = [["set-status", id, "--log", "a", "--append-log", "b"], ["todo"], ["todo", "remove"],
                       ["todo", "list", "--allow-write"], ["todo", "add", "題名", "--folder", "別"],
                       ["todo", "add", "題名", "--is-pinned"], ["todo", "add", "題名", "--agent-flag", "label1"],
                       ["todo", "add", "題名", "--description"], ["todo", "add", "複数\r\n行"],
                       ["todo", "add", " "], ["todo", "done", "invalid"], ["todo", "done", id, "--log", "x"]]
        let unavailable = [["set-status", id, "--status", "working"], ["todo", "add", "題名"], ["todo", "done", id]]
        for (args, code) in invalid.map({ ($0, "INVALID_ARGUMENT") }) + unavailable.map({ ($0, "APP_UNAVAILABLE") }) {
            let (process, output, errors) = try run(args)
            process.waitUntilExit()
            #expect(process.terminationStatus == 1)
            #expect(output.fileHandleForReading.readDataToEndOfFile().isEmpty)
            let stderr = errors.fileHandleForReading.readDataToEndOfFile()
            #expect(stderr.filter { $0 == 10 }.count == 1)
            #expect((try JSONSerialization.jsonObject(with: stderr) as? [String: Any])?["code"] as? String == code)
        }
    }
}
