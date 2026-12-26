import Foundation
import SQLite3

enum SQLValue: Equatable {
    case null
    case integer(Int64)
    case text(String)
    case blob(Data)

    var integer: Int64? { if case .integer(let value) = self { value } else { nil } }
    var text: String? { if case .text(let value) = self { value } else { nil } }
    var blob: Data? { if case .blob(let value) = self { value } else { nil } }
}

/// SQLite の接続 1 本。NoteStore の actor の内側だけで使用する
final class Database {
    private let handle: OpaquePointer

    init(path: String) throws {
        var handle: OpaquePointer?
        let code = sqlite3_open_v2(path, &handle, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, nil)
        guard code == SQLITE_OK, let handle else {
            let message = handle.map { String(cString: sqlite3_errmsg($0)) } ?? "sqlite3_open_v2"
            sqlite3_close_v2(handle)
            throw StoreError.sqlite(code: code, message: message)
        }
        self.handle = handle
    }

    deinit { sqlite3_close_v2(handle) }

    /// 引数の無い複数の文を順に実行する
    func execute(_ sql: String) throws {
        try check(sqlite3_exec(handle, sql, nil, nil, nil))
    }

    func run(_ sql: String, _ values: [SQLValue] = []) throws {
        _ = try rows(sql, values)
    }

    func rows(_ sql: String, _ values: [SQLValue] = []) throws -> [[SQLValue]] {
        var statement: OpaquePointer?
        try check(sqlite3_prepare_v2(handle, sql, -1, &statement, nil))
        defer { sqlite3_finalize(statement) }
        for (index, value) in values.enumerated() {
            try check(bind(value, at: Int32(index + 1), in: statement))
        }
        var rows: [[SQLValue]] = []
        while true {
            switch sqlite3_step(statement) {
            case SQLITE_ROW: rows.append((0..<sqlite3_column_count(statement)).map { column($0, of: statement) })
            case SQLITE_DONE: return rows
            case let code: throw failure(code)
            }
        }
    }

    func transaction<T>(_ body: () throws -> T) throws -> T {
        try execute("BEGIN IMMEDIATE")
        do {
            let result = try body()
            try execute("COMMIT")
            return result
        } catch {
            // 取り消しの失敗より、取り消しの原因の例外を呼び出し元に返す
            try? execute("ROLLBACK")
            throw error
        }
    }

    private func check(_ code: Int32) throws {
        guard code == SQLITE_OK else { throw failure(code) }
    }

    private func failure(_ code: Int32) -> StoreError {
        .sqlite(code: code, message: String(cString: sqlite3_errmsg(handle)))
    }

    private func bind(_ value: SQLValue, at index: Int32, in statement: OpaquePointer?) -> Int32 {
        // SQLITE_TRANSIENT。Swift の文字列とバイト列は呼び出しの後に解放されるので、SQLite に複製させる
        let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        switch value {
        case .null:
            return sqlite3_bind_null(statement, index)
        case .integer(let value):
            return sqlite3_bind_int64(statement, index, value)
        case .text(let value):
            // why: -1 では作業ログ中の NUL 以降が欠落する
            return sqlite3_bind_text(statement, index, value, Int32(value.utf8.count), transient)
        case .blob(let value) where value.isEmpty:
            // 長さ 0 のバイト列はアドレスを持たず、sqlite3_bind_blob が NULL として保存する
            return sqlite3_bind_zeroblob(statement, index, 0)
        case .blob(let value):
            return value.withUnsafeBytes { sqlite3_bind_blob(statement, index, $0.baseAddress, Int32($0.count), transient) }
        }
    }

    private func column(_ index: Int32, of statement: OpaquePointer?) -> SQLValue {
        switch sqlite3_column_type(statement, index) {
        case SQLITE_INTEGER:
            return .integer(sqlite3_column_int64(statement, index))
        case SQLITE_TEXT:
            let bytes = UnsafeBufferPointer(start: sqlite3_column_text(statement, index), count: Int(sqlite3_column_bytes(statement, index)))
            return .text(String(decoding: bytes, as: UTF8.self))
        case SQLITE_BLOB:
            let count = Int(sqlite3_column_bytes(statement, index))
            return .blob(sqlite3_column_blob(statement, index).map { Data(bytes: $0, count: count) } ?? Data())
        default:
            return .null
        }
    }
}

extension SQLValue {
    static func optional(_ value: (any CustomStringConvertible)?) -> SQLValue {
        value.map { .text($0.description) } ?? .null
    }
}

/// 保存済みの行が想定の形でない場合は、データベースの破損として扱う
func required<T>(_ value: T?) throws -> T {
    guard let value else { throw StoreError.sqlite(code: SQLITE_CORRUPT, message: "unexpected column value") }
    return value
}
