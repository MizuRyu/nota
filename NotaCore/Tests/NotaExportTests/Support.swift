import Foundation
import NotaExport
import NotaModel
import NotaStore
import SQLite3

/// テストごとの一時ディレクトリ。ストアと書き出し先を置き、インスタンスの破棄で消去する
final class Workspace: Sendable {
    let directory = FileManager.default.temporaryDirectory
        .appending(path: "NotaExportTests-\(UUID().uuidString)", directoryHint: .isDirectory)

    deinit { try? FileManager.default.removeItem(at: directory) }

    func open() throws -> NoteStore { try NoteStore(directory: directory.appending(path: "store")) }

    var root: URL { directory.appending(path: "export", directoryHint: .isDirectory) }

    func export(from store: NoteStore) async throws -> ExportSummary {
        try await store.export(to: root)
    }

    func file(_ path: String) -> URL { root.appending(path: path) }

    func contents(of path: String) throws -> String { try String(contentsOf: file(path), encoding: .utf8) }

    func names(in subdirectory: String) throws -> Set<String> {
        Set(try FileManager.default.contentsOfDirectory(atPath: file(subdirectory).path))
    }

    /// `notes/` と `attachments/` のファイルの、root からの相対パスと更新時刻
    func modificationDates() throws -> [String: Date] {
        var dates: [String: Date] = [:]
        for subdirectory in ["notes", "attachments"] {
            for name in try names(in: subdirectory) {
                let path = "\(subdirectory)/\(name)"
                dates[path] = try FileManager.default.attributesOfItem(atPath: file(path).path)[.modificationDate] as? Date
            }
        }
        return dates
    }

    /// 書き込みの有無を更新時刻で判定できるように、全部のファイルの更新時刻を過去にする
    func backdate() throws {
        for path in try modificationDates().keys {
            try FileManager.default.setAttributes([.modificationDate: past], ofItemAtPath: file(path).path)
        }
    }

    /// 書き出しのコードとは別の接続で、`index.sqlite` を読み取り専用で開いて問い合わせる
    func query(_ sql: String, _ arguments: String...) throws -> [[String?]] {
        try rows(sql, arguments, flags: SQLITE_OPEN_READONLY)
    }

    /// 以前の版が書いた索引の内容を再現する
    func write(index sql: String, _ arguments: String...) throws {
        _ = try rows(sql, arguments, flags: SQLITE_OPEN_READWRITE)
    }

    private func rows(_ sql: String, _ arguments: [String], flags: Int32) throws -> [[String?]] {
        var handle: OpaquePointer?
        defer { sqlite3_close_v2(handle) }
        guard sqlite3_open_v2(file("index.sqlite").path, &handle, flags, nil) == SQLITE_OK else {
            throw SQLiteFailure(message: "sqlite3_open_v2")
        }
        var statement: OpaquePointer?
        defer { sqlite3_finalize(statement) }
        guard sqlite3_prepare_v2(handle, sql, -1, &statement, nil) == SQLITE_OK else {
            throw SQLiteFailure(message: String(cString: sqlite3_errmsg(handle)))
        }
        // SQLITE_TRANSIENT。Swift の文字列は呼び出しの後に解放されるので、SQLite に複製させる
        let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        for (position, argument) in arguments.enumerated() {
            sqlite3_bind_text(statement, Int32(position + 1), argument, -1, transient)
        }
        var rows: [[String?]] = []
        var code = sqlite3_step(statement)
        while code == SQLITE_ROW {
            rows.append((0..<sqlite3_column_count(statement)).map { column in
                sqlite3_column_text(statement, column).map { String(cString: $0) }
            })
            code = sqlite3_step(statement)
        }
        guard code == SQLITE_DONE else { throw SQLiteFailure(message: String(cString: sqlite3_errmsg(handle))) }
        return rows
    }
}

struct SQLiteFailure: Error {
    let message: String
}

let date = Date(timeIntervalSince1970: 1_795_831_444.123)
let past = Date(timeIntervalSince1970: 1_000_000_000)

func note(_ runs: Run...) -> Note {
    Note(id: NoteID(), body: Body(runs), revision: RevisionID(), createdAt: date, modifiedAt: date)
}

func text(_ string: String) -> Body { Body([.text(string)]) }

/// front matter の後の本文。本文の `---` の行はエスケープされるので、最初の閉じの行が front matter の終端である
func body(of markdown: String) -> String {
    String(markdown[markdown.range(of: "\n---\n")!.upperBound...])
}

/// `\` と直後の 1 文字の組を直後の 1 文字に置換した文字列と、`\` が直前に無い `target` の個数
func unescaped(_ escaped: String, target: Unicode.Scalar) -> (text: String, bare: Int) {
    var text = String.UnicodeScalarView()
    var bare = 0
    var scalars = escaped.unicodeScalars.makeIterator()
    while let scalar = scalars.next() {
        if scalar == "\\", let next = scalars.next() {
            text.append(next)
            continue
        }
        if scalar == target { bare += 1 }
        text.append(scalar)
    }
    return (String(text), bare)
}
