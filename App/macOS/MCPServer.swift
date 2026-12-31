import Darwin
import Foundation
import NotaModel
import NotaStore
import os

/// `nota-mcp` の書き込み要求を受け付ける Unix ドメインソケット。接続ごとに、4 バイトのネットワークバイト順の長さと
/// UTF-8 JSON の要求を 1 件受け取り、同じ形式で応答を 1 件返す
final class MCPServer: @unchecked Sendable {
    static let maxFrameBytes = 8 << 20

    @MainActor static var path: URL {
        #if DEBUG
        if let demo = Library.demoDirectory { return demo.appending(path: "run/mcp.sock") }
        #endif
        return FileManager.default.homeDirectoryForCurrentUser.appending(path: ".local/share/nota/run/mcp.sock")
    }

    private let path: String
    private let socketFile: (device: dev_t, inode: ino_t)
    private let source: any DispatchSourceRead

    init(path: URL, handle: @escaping @Sendable (Data) async -> Data) throws {
        self.path = path.path
        let directory = path.deletingLastPathComponent().path
        try FileManager.default.createDirectory(atPath: (directory as NSString).deletingLastPathComponent,
                                                withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        // umask はプロセス全体の値なので、作成の間だけ所有者専用にする
        let mask = umask(0o077)
        defer { umask(mask) }
        try Self.prepareDirectory(directory)
        // why: 同時に起動した 2 つのプロセスが、互いの確認と bind の間に相手のソケットを残存と判定して削除しないよう、listen までを排他する
        let lock = try Self.lock(in: directory)
        defer { close(lock) }
        try Self.removeStaleSocket(at: self.path)

        let listener = try socketDescriptor()
        do {
            try withAddress(of: self.path) { try check(bind(listener, $0, $1), "bind") }
            try check(chmod(self.path, 0o600), "chmod")
            try check(listen(listener, 16), "listen")
            try check(fcntl(listener, F_SETFL, fcntl(listener, F_GETFL) | O_NONBLOCK), "fcntl")
            var status = stat()
            try check(lstat(self.path, &status), "lstat")
            socketFile = (status.st_dev, status.st_ino)
        } catch {
            close(listener)
            throw error
        }
        source = DispatchSource.makeReadSource(fileDescriptor: listener, queue: DispatchQueue(label: "nota.mcp"))
        source.setEventHandler {
            while case let client = accept(listener, nil, nil), client >= 0 {
                DispatchQueue.global().async { Self.serve(client, handle: handle) }
            }
        }
        source.setCancelHandler { close(listener) }
        source.resume()
    }

    /// 受け付けを止め、このサーバーが作成したソケットだけを削除する。受理済みの要求は処理を続ける
    func stop() {
        guard !source.isCancelled else { return }
        source.cancel()
        var status = stat()
        if lstat(path, &status) == 0, status.st_dev == socketFile.device, status.st_ino == socketFile.inode {
            unlink(path)
        }
    }

    private static func prepareDirectory(_ directory: String) throws {
        if mkdir(directory, 0o700) != 0, errno != EEXIST { throw MCPServerError.system("mkdir", errno) }
        var status = stat()
        try check(lstat(directory, &status), "lstat")
        guard status.st_mode & S_IFMT == S_IFDIR, status.st_uid == getuid() else {
            throw MCPServerError.untrusted(directory)
        }
        try check(chmod(directory, 0o700), "chmod")
    }

    /// 閉じると flock が解除される記述子を返す
    private static func lock(in directory: String) throws -> Int32 {
        let descriptor = open(directory + "/mcp.lock", O_CREAT | O_RDWR | O_NOFOLLOW | O_CLOEXEC, 0o600)
        guard descriptor >= 0 else { throw MCPServerError.system("open", errno) }
        while flock(descriptor, LOCK_EX) != 0 {
            guard errno == EINTR else {
                let code = errno
                close(descriptor)
                throw MCPServerError.system("flock", code)
            }
        }
        return descriptor
    }

    /// 終了しなかったプロセスのソケットだけを削除する。リンク、通常ファイル、使用中のソケットは残す
    private static func removeStaleSocket(at path: String) throws {
        var status = stat()
        guard lstat(path, &status) == 0 else {
            if errno == ENOENT { return }
            throw MCPServerError.system("lstat", errno)
        }
        guard status.st_mode & S_IFMT == S_IFSOCK, status.st_uid == getuid() else { throw MCPServerError.untrusted(path) }
        let probe = try socketDescriptor()
        defer { close(probe) }
        let failure = try withAddress(of: path) { address, length -> Int32 in
            connect(probe, address, length) == 0 ? 0 : errno
        }
        // why: 接続を拒否したソケットだけを残存と判定する。時間切れなど判定できない失敗で、使用中のソケットを削除しない
        guard failure == ECONNREFUSED else {
            if failure == 0 { throw MCPServerError.inUse(path) }
            throw MCPServerError.system("connect", failure)
        }
        try check(unlink(path), "unlink")
    }

    private static func serve(_ client: Int32, handle: @escaping @Sendable (Data) async -> Data) {
        // why: BSD の accept は待機しない設定を受け付け側から引き継ぐ。読み書きは期限付きで待機させる
        _ = fcntl(client, F_SETFL, fcntl(client, F_GETFL) & ~O_NONBLOCK)
        configure(client)
        var uid = uid_t(), gid = gid_t()
        guard getpeereid(client, &uid, &gid) == 0, uid == geteuid(),
              let header = read(client, count: 4) else { close(client); return }
        let length = header.reduce(0) { $0 << 8 | Int($1) }
        guard length <= maxFrameBytes else {
            send(MCPRequest.encode(.invalidArgument("要求が 8 MiB を超えています")), to: client)
            close(client); return
        }
        guard let request = read(client, count: length) else { close(client); return }
        Task {
            let response = await handle(request)
            DispatchQueue.global().async {
                send(response, to: client)
                close(client)
            }
        }
    }

    private static func send(_ response: Data, to client: Int32) {
        var frame = withUnsafeBytes(of: UInt32(response.count).bigEndian) { Data($0) }
        frame.append(response)
        _ = write(client, frame)
    }
}

enum MCPServerError: Error {
    case system(String, Int32)
    case untrusted(String)
    case inUse(String)
    case pathTooLong(String)
}

// MARK: - 要求の検証と実行

/// IPC の要求を検査し、Library の書き込みの列で実行する
@MainActor
enum MCPRequest {
    private static let log = Logger(subsystem: "nota", category: "mcp")

    struct Failure: Error {
        let code: String
        let message: String

        static func invalidArgument(_ message: String) -> Failure { Failure(code: "INVALID_ARGUMENT", message: message) }
    }

    static func respond(to request: Data, library: Library, permitted: @escaping @MainActor () -> Bool) async -> Data {
        var tool = "-"
        var requestID: UUID?
        do {
            let parsed = try parse(request)
            tool = parsed.tool
            requestID = parsed.requestID
            let result = try await library.agentWrite(parsed.operation, requestID: parsed.requestID, permitted: permitted)
            let response = jsonData(["result": [
                "request_id": parsed.requestID.uuidString.lowercased(),
                "status": result.status.rawValue,
                "id": result.id.description,
                "revision": result.revision.description,
                "conflict_of": result.conflictOf.map { $0.description as Any } ?? NSNull(),
            ]])
            log.info("\(tool, privacy: .public) \(parsed.requestID.uuidString.lowercased(), privacy: .public) \(result.status.rawValue, privacy: .public)")
            return response
        } catch {
            let failure = classify(error)
            log.info("\(tool, privacy: .public) \(requestID?.uuidString.lowercased() ?? "-", privacy: .public) \(failure.code, privacy: .public)")
            return encode(failure)
        }
    }

    nonisolated static func encode(_ failure: Failure) -> Data {
        jsonData(["error": ["code": failure.code, "message": failure.message, "retryable": false]])
    }

    private static func classify(_ error: any Error) -> Failure {
        switch error {
        case let failure as Failure: failure
        case is AgentWritePermissionDenied: Failure(code: "PERMISSION_DENIED", message: "アプリで MCP の書き込みが許可されていません")
        case AgentWriteError.invalidArgument(let message): .invalidArgument(message)
        case AgentWriteError.notFound: Failure(code: "NOT_FOUND", message: "メモが存在しないか削除されています")
        case AgentWriteError.revisionConflict: Failure(code: "REVISION_CONFLICT", message: "base_revision が現在の版と一致しません")
        case AgentWriteError.requestIDReused: Failure(code: "REQUEST_ID_REUSED", message: "request_id が別の内容で使用済みです")
        case StoreError.bodyTooLarge: Failure(code: "BODY_TOO_LARGE", message: "本文が 800,000 バイトの上限を超えます")
        default: Failure(code: "STORE_ERROR", message: "保存できませんでした")
        }
    }

    static func parse(_ request: Data) throws(Failure) -> (tool: String, requestID: UUID, operation: AgentWrite) {
        guard let object = (try? JSONSerialization.jsonObject(with: request)) as? [String: Any],
              Set(object.keys) == ["version", "tool", "arguments"],
              let version = object["version"] as? NSNumber, !isBool(version), version == 1,
              let tool = object["tool"] as? String
        else { throw .invalidArgument("要求は {version:1, tool, arguments} の JSON にしてください") }
        let arguments = try Arguments(object["arguments"], tool: tool)
        let requestID = try arguments.requestID()
        let operation: AgentWrite = switch tool {
        case "nota_create_note":
            .create(text: try arguments.string("text"), isPinned: try arguments.bool("is_pinned") ?? false,
                    folder: try arguments.nullableString("folder") ?? nil,
                    agentFlag: try arguments.nullableString("agent_flag") ?? nil)
        case "nota_update_note":
            .update(id: try arguments.id(), baseRevision: try arguments.baseRevision(), text: try arguments.string("text"))
        case "nota_append_note":
            .append(id: try arguments.id(), baseRevision: try arguments.baseRevision(), text: try arguments.string("text"))
        case "nota_complete_todo":
            .completeTodo(id: try arguments.id())
        case "nota_set_status":
            .setStatus(id: try arguments.id(), baseRevision: try arguments.optionalBaseRevision(),
                       status: try arguments.status(), link: try arguments.nullableString("link"),
                       log: try arguments.nullableString("log"), appendLog: try arguments.nullableString("append_log"))
        default:
            .setMetadata(id: try arguments.id(), baseRevision: try arguments.baseRevision(),
                         isPinned: try arguments.bool("is_pinned"), folder: try arguments.nullableString("folder"),
                         agentFlag: try arguments.nullableString("agent_flag"))
        }
        return (tool, requestID, operation)
    }

    private struct Arguments {
        private static let keys: [String: (all: Set<String>, required: Set<String>)] = [
            "nota_create_note": (["request_id", "text", "is_pinned", "folder", "agent_flag"], ["request_id", "text"]),
            "nota_update_note": (["request_id", "id", "base_revision", "text"], ["request_id", "id", "base_revision", "text"]),
            "nota_append_note": (["request_id", "id", "base_revision", "text"], ["request_id", "id", "base_revision", "text"]),
            "nota_complete_todo": (["request_id", "id"], ["request_id", "id"]),
            "nota_set_status": (["request_id", "id", "base_revision", "status", "link", "log", "append_log"],
                                ["request_id", "id"]),
            "nota_set_metadata": (["request_id", "id", "base_revision", "is_pinned", "folder", "agent_flag"],
                                  ["request_id", "id", "base_revision"]),
        ]

        let values: [String: Any]

        init(_ value: Any?, tool: String) throws(Failure) {
            guard let keys = Self.keys[tool] else { throw Failure(code: "PERMISSION_DENIED", message: "書き込みツールではありません") }
            guard let values = value as? [String: Any] else { throw .invalidArgument("arguments はオブジェクトにしてください") }
            let names = Set(values.keys)
            guard names.isSubset(of: keys.all), keys.required.isSubset(of: names) else {
                throw .invalidArgument("引数は \(keys.all.sorted().joined(separator: ", ")) のうち、必須の \(keys.required.sorted().joined(separator: ", ")) を含めてください")
            }
            self.values = values
        }

        func string(_ key: String) throws(Failure) -> String {
            guard let value = values[key] as? String else { throw .invalidArgument("\(key) は文字列にしてください") }
            return value
        }

        /// 外側の nil は省略、.some(nil) は null
        func nullableString(_ key: String) throws(Failure) -> String?? {
            guard let value = values[key] else { return nil }
            if value is NSNull { return .some(nil) }
            guard let string = value as? String else { throw .invalidArgument("\(key) は文字列か null にしてください") }
            return .some(string)
        }

        /// 空文字列と null は解除。4 値以外は INVALID_ARGUMENT
        func status() throws(Failure) -> AgentStatus?? {
            guard let value = try nullableString("status") else { return nil }
            guard let raw = value, !raw.isEmpty else { return .some(nil) }
            guard let status = AgentStatus(rawValue: raw) else {
                throw .invalidArgument("status は investigating、working、needs_answer、done のいずれか、または解除する場合は空文字列か null にしてください")
            }
            return .some(status)
        }

        func bool(_ key: String) throws(Failure) -> Bool? {
            guard let value = values[key] else { return nil }
            guard let number = value as? NSNumber, isBool(number) else { throw .invalidArgument("\(key) は真偽値にしてください") }
            return number.boolValue
        }

        func requestID() throws(Failure) -> UUID {
            let string = try string("request_id")
            guard let uuid = UUID(uuidString: string), uuid.uuidString.lowercased() == string else {
                throw .invalidArgument("request_id は小文字の UUID にしてください")
            }
            return uuid
        }

        func id() throws(Failure) -> NoteID {
            guard let id = NoteID(try string("id")) else { throw .invalidArgument("id は小文字の UUID にしてください") }
            return id
        }

        func optionalBaseRevision() throws(Failure) -> RevisionID? {
            guard let value = values["base_revision"], !(value is NSNull) else { return nil }
            return try baseRevision()
        }

        func baseRevision() throws(Failure) -> RevisionID {
            guard let revision = RevisionID(try string("base_revision")) else {
                throw .invalidArgument("base_revision は小文字の UUID にしてください")
            }
            return revision
        }
    }
}

// MARK: - ソケットの操作

private func isBool(_ number: NSNumber) -> Bool {
    CFGetTypeID(number) == CFBooleanGetTypeID()
}

private func jsonData(_ object: [String: Any]) -> Data {
    // why: 文字列、真偽値、null、その辞書だけの値は、JSON に必ず直列化できるので失敗を扱わない
    try! JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
}

private func check(_ result: Int32, _ operation: String) throws {
    guard result == 0 else { throw MCPServerError.system(operation, errno) }
}

private func socketDescriptor() throws -> Int32 {
    let descriptor = socket(AF_UNIX, SOCK_STREAM, 0)
    guard descriptor >= 0 else { throw MCPServerError.system("socket", errno) }
    return descriptor
}

private func withAddress<T>(of path: String, _ body: (UnsafePointer<sockaddr>, socklen_t) throws -> T) throws -> T {
    var address = sockaddr_un()
    let bytes = Array(path.utf8)
    // 末尾の NUL を残す
    guard bytes.count < MemoryLayout.size(ofValue: address.sun_path) else { throw MCPServerError.pathTooLong(path) }
    address.sun_family = sa_family_t(AF_UNIX)
    address.sun_len = UInt8(MemoryLayout<sockaddr_un>.size)
    withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: bytes) }
    return try withUnsafePointer(to: &address) {
        try $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { try body($0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
    }
}

private func configure(_ descriptor: Int32) {
    var on: Int32 = 1
    setsockopt(descriptor, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
    var timeout = timeval(tv_sec: 10, tv_usec: 0)
    setsockopt(descriptor, SOL_SOCKET, SO_RCVTIMEO, &timeout, socklen_t(MemoryLayout<timeval>.size))
    setsockopt(descriptor, SOL_SOCKET, SO_SNDTIMEO, &timeout, socklen_t(MemoryLayout<timeval>.size))
}

private func read(_ descriptor: Int32, count: Int) -> Data? {
    var data = Data(count: count)
    var offset = 0
    while offset < count {
        let received = data.withUnsafeMutableBytes { Darwin.read(descriptor, $0.baseAddress! + offset, count - offset) }
        if received < 0, errno == EINTR { continue }
        guard received > 0 else { return nil }
        offset += received
    }
    return data
}

@discardableResult
private func write(_ descriptor: Int32, _ data: Data) -> Bool {
    var offset = 0
    while offset < data.count {
        let sent = data.withUnsafeBytes { Darwin.write(descriptor, $0.baseAddress! + offset, data.count - offset) }
        if sent < 0, errno == EINTR { continue }
        guard sent > 0 else { return false }
        offset += sent
    }
    return true
}
