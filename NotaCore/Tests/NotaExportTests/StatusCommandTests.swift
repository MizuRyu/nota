import Darwin
import Foundation
import NotaModel
import Testing

struct StatusCommandTests {
    let path = "/tmp/nota-\(UUID().uuidString).sock"

    private func run(_ arguments: [String]) throws -> (Process, Pipe, Pipe) {
        let process = Process()
        process.executableURL = URL(filePath: #filePath).appending(path: "../../../.build/debug/nota-mcp").standardizedFileURL
        process.environment = ["NOTA_MCP_SOCKET": path]
        process.arguments = ["set-status"] + arguments
        process.standardInput = FileHandle.nullDevice
        let output = Pipe(), errors = Pipe()
        process.standardOutput = output
        process.standardError = errors
        try process.run()
        return (process, output, errors)
    }

    @Test func sendsOnlySelectedFieldsAndPrintsOneResult() throws {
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

        let id = NoteID().description
        let (process, output, errors) = try run([id.uppercased(), "--link", "clear", "--append-log", "- 済：確認"])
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
        #expect(request["tool"] as? String == "nota_set_status" && request["version"] as? Int == 1)
        let args = try #require(request["arguments"] as? [String: Any])
        #expect(Set(args.keys) == ["id", "request_id", "link", "append_log"])
        #expect(args["id"] as? String == id && args["link"] is NSNull && args["append_log"] as? String == "- 済：確認")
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
        #expect(try JSONSerialization.jsonObject(with: stdout) as? [String: String] == result)
    }

    @Test func reportsInvalidInputAndMissingSocketOnStderr() throws {
        let id = NoteID().description
        for (args, code) in [([id, "--log", "a", "--append-log", "b"], "INVALID_ARGUMENT"),
                             ([id, "--status", "working"], "APP_UNAVAILABLE")] {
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
