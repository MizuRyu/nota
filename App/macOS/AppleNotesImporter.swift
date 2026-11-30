import Foundation
import ImageIO
import Observation
import NotaModel
import NotaStore
import UniformTypeIdentifiers

@MainActor @Observable
final class AppleNotesImporter {
    struct Summary: Equatable, Sendable {
        let imported: Int
        let skippedExisting: Int
        let skippedLocked: Int
        let failed: Int
        let images: Int
    }

    struct RawAttachment: Equatable, Sendable {
        let url: URL
        let name: String
    }

    struct RawNote: Equatable, Sendable {
        let externalID: String
        let plaintext: String
        let createdAt: Date
        let modifiedAt: Date
        let locked: Bool
        let attachments: [RawAttachment]
    }

    enum ImportError: LocalizedError {
        case automationDenied
        case scriptFailed(String)
        case malformedOutput

        var errorDescription: String? {
            switch self {
            case .automationDenied:
                "システム設定の「プライバシーとセキュリティ」→「オートメーション」でメモへのアクセスを許可してください"
            case .scriptFailed(let reason):
                "Apple メモの読み取りに失敗しました: \(reason)"
            case .malformedOutput:
                "Apple メモの読み取り結果を解釈できませんでした"
            }
        }
    }

    static let lastImportedAtKey = "nota.lastAppleNotesImportAt"

    private(set) var isRunning = false
    private(set) var lastResult = "取り込み: 未実行"
    private(set) var lastImportedAt: Date?
    @ObservationIgnored private let library: Library
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var runningTask: Task<Void, Never>?

    init(library: Library, defaults: UserDefaults = .standard) {
        self.library = library
        self.defaults = defaults
        let timestamp = defaults.double(forKey: Self.lastImportedAtKey)
        if timestamp > 0 {
            self.lastImportedAt = Date(timeIntervalSince1970: timestamp)
        }
    }

    func run() async {
        guard !isRunning else { return }
        isRunning = true
        defer { isRunning = false }
        let task = Task { await performRun() }
        runningTask = task
        await task.value
        runningTask = nil
    }

    /// 実行中の取り込みの完了を待つ。アプリの終了前に呼ぶ
    func finish() async {
        await runningTask?.value
    }

    private func performRun() async {
        library.flush()
        await library.written()

        let tempDir = FileManager.default.temporaryDirectory
            .appending(path: "NotaAppleNotesImport-\(UUID().uuidString)", directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let store = library.store
        let time = Date.now.formatted(date: .omitted, time: .standard)
        do {
            try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
            let summary = try await Task.detached {
                let rawNotes = try Self.fetchFromAppleNotes(attachmentDirectory: tempDir)
                return await Self.importNotes(rawNotes, into: store)
            }.value
            await library.refreshAfterImport()
            let finishedAt = Date.now
            lastImportedAt = finishedAt
            defaults.set(finishedAt.timeIntervalSince1970, forKey: Self.lastImportedAtKey)
            lastResult = Self.formatSummary(summary, at: time)
        } catch {
            lastResult = "取り込み \(time): 失敗"
            library.failure = error.localizedDescription
        }
    }

    static func formatSummary(_ summary: Summary, at time: String) -> String {
        var parts = ["追加 \(summary.imported) 件", "既存 \(summary.skippedExisting) 件"]
        if summary.images > 0 { parts.append("画像 \(summary.images) 枚") }
        if summary.skippedLocked > 0 { parts.append("ロック \(summary.skippedLocked) 件") }
        if summary.failed > 0 { parts.append("失敗 \(summary.failed) 件") }
        return "取り込み \(time): " + parts.joined(separator: "、")
    }

    /// 取得済みのメモを NoteStore へ取り込む。既存 ID は上書きせず、ロック済みや大きすぎるメモはスキップして続行する
    nonisolated static func importNotes(_ rawNotes: [RawNote], into store: NoteStore) async -> Summary {
        var imported = 0
        var skippedExisting = 0
        var skippedLocked = 0
        var failed = 0
        var images = 0

        for raw in rawNotes {
            if raw.locked {
                skippedLocked += 1
                continue
            }
            let id = importedNoteID(source: "apple-notes", externalID: raw.externalID)
            do {
                if try await store.note(id) != nil {
                    skippedExisting += 1
                    continue
                }
                // 本文だけで上限を超える場合は、添付をストアへ書き込む前に失敗として弾き、孤立した blob を残さない
                let textOnly = Self.body(from: raw.plaintext, imageIDs: [])
                guard textOnly.json().count <= Body.maxEncodedBytes else {
                    failed += 1
                    continue
                }
                var imageIDs: [AttachmentID] = []
                for attachment in raw.attachments {
                    guard let data = try? Data(contentsOf: attachment.url),
                          let typeID = Self.imageTypeIdentifier(for: data) else {
                        continue
                    }
                    let stored = try await store.importAttachment(data, typeIdentifier: typeID)
                    imageIDs.append(stored.id)
                }
                let body = imageIDs.isEmpty ? textOnly : Self.body(from: raw.plaintext, imageIDs: imageIDs)
                if try await store.importNote(id: id, body: body, createdAt: raw.createdAt, modifiedAt: raw.modifiedAt) {
                    imported += 1
                    images += imageIDs.count
                } else {
                    skippedExisting += 1
                }
            } catch {
                failed += 1
            }
        }
        return Summary(imported: imported, skippedExisting: skippedExisting,
                       skippedLocked: skippedLocked, failed: failed, images: images)
    }

    /// プレーンテキストから scheme 付き URL をリンクとして検出し、末尾に画像添付を並べる
    nonisolated static func body(from plaintext: String, imageIDs: [AttachmentID]) -> Body {
        let cleaned = plaintext.replacingOccurrences(of: "\u{FFFC}", with: "")
        var runs: [Run] = []
        let nsText = cleaned as NSString
        let full = NSRange(location: 0, length: nsText.length)
        var cursor = 0

        for match in linkDetector.matches(in: cleaned, range: full) {
            guard match.range.location >= cursor,
                  let url = match.url, let scheme = url.scheme else { continue }
            let matched = nsText.substring(with: match.range)
            guard matched.lowercased().hasPrefix(scheme.lowercased() + ":") else { continue }
            if match.range.location > cursor {
                runs.append(.text(nsText.substring(with: NSRange(location: cursor, length: match.range.location - cursor))))
            }
            runs.append(.link(text: matched, url: url))
            cursor = match.range.location + match.range.length
        }
        if cursor < nsText.length {
            runs.append(.text(nsText.substring(from: cursor)))
        }
        if !imageIDs.isEmpty {
            if !cleaned.isEmpty, !cleaned.hasSuffix("\n") {
                runs.append(.text("\n"))
            }
            for (index, id) in imageIDs.enumerated() {
                if index > 0 { runs.append(.text("\n")) }
                runs.append(.image(id))
            }
        }
        return Body(runs)
    }

    /// 実際に画像としてデコード可能なデータだけを許可し、0 バイトや破損データの取り込みを防ぐ
    nonisolated static func imageTypeIdentifier(for data: Data) -> String? {
        guard !data.isEmpty,
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              CGImageSourceGetCount(source) > 0,
              let type = CGImageSourceGetType(source) as String?,
              UTType(type)?.conforms(to: .image) == true else {
            return nil
        }
        return type
    }

    /// osascript で Apple メモから削除済み以外の全メモと添付ファイルを読み取る
    nonisolated static func fetchFromAppleNotes(attachmentDirectory: URL) throws -> [RawNote] {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
        process.arguments = ["-", attachmentDirectory.path]

        let stdinPipe = Pipe()
        let stdoutPipe = Pipe()
        let stderrPipe = Pipe()
        process.standardInput = stdinPipe
        process.standardOutput = stdoutPipe
        process.standardError = stderrPipe

        try process.run()
        try stdinPipe.fileHandleForWriting.write(contentsOf: Data(appleScript.utf8))
        try stdinPipe.fileHandleForWriting.close()

        // stdout と stderr を並列で読み切り、64 KB 超の出力によるパイプデッドロックを防ぐ
        let group = DispatchGroup()
        let stderrBox = DataBox()
        group.enter()
        DispatchQueue.global(qos: .userInitiated).async {
            stderrBox.data = stderrPipe.fileHandleForReading.readDataToEndOfFile()
            group.leave()
        }
        let stdoutData = stdoutPipe.fileHandleForReading.readDataToEndOfFile()
        group.wait()
        process.waitUntilExit()

        guard process.terminationStatus == 0 else {
            let reason = String(decoding: stderrBox.data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            if reason.contains("-1743") { throw ImportError.automationDenied }
            throw ImportError.scriptFailed(reason.isEmpty ? "終了コード \(process.terminationStatus)" : reason)
        }

        return try parseScriptOutput(stdoutData, attachmentDirectory: attachmentDirectory)
    }

    nonisolated static func parseScriptOutput(_ data: Data, attachmentDirectory: URL) throws -> [RawNote] {
        guard let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let baseOffset = payload["now"] as? Double,
              let rows = payload["notes"] as? [[Any]] else {
            throw ImportError.malformedOutput
        }
        let referenceDate = Date(timeIntervalSince1970: baseOffset)
        var result: [RawNote] = []
        result.reserveCapacity(rows.count)
        for row in rows {
            guard row.count == 6,
                  let externalID = row[0] as? String,
                  let createdOffset = row[1] as? Double,
                  let modifiedOffset = row[2] as? Double,
                  let plaintext = row[3] as? String,
                  let locked = row[4] as? Bool,
                  let rawAttachments = row[5] as? [[String]] else {
                throw ImportError.malformedOutput
            }
            let attachments = try rawAttachments.map { pair -> RawAttachment in
                guard pair.count == 2 else { throw ImportError.malformedOutput }
                return RawAttachment(url: attachmentDirectory.appending(path: pair[0]), name: pair[1])
            }
            result.append(RawNote(
                externalID: externalID,
                plaintext: plaintext,
                createdAt: referenceDate.addingTimeInterval(createdOffset),
                modifiedAt: referenceDate.addingTimeInterval(modifiedOffset),
                locked: locked,
                attachments: attachments
            ))
        }
        return result
    }

    private nonisolated static let linkDetector = try! NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)

    private nonisolated static let appleScript = #"""
    use framework "Foundation"
    use scripting additions

    on run argv
        set attDir to item 1 of argv
        set nowDate to current date
        set nowUnix to (current application's NSDate's |date|()'s timeIntervalSince1970()) as real

        with timeout of 600 seconds
            tell application id "com.apple.Notes"
                set {noteIDs, createdDates, modifiedDates, plaintexts, lockedFlags, attLists} to {id, creation date, modification date, plaintext, password protected, attachments} of every note
                set deletedIDs to {}
                repeat with deletedFolder in (folders whose name is "Recently Deleted" or name is "最近削除した項目")
                    set deletedIDs to deletedIDs & (id of notes of deletedFolder)
                end repeat
            end tell
        end timeout

        set deletedSet to current application's NSSet's setWithArray:deletedIDs
        set outRows to {}
        set noteCount to count of noteIDs
        repeat with i from 1 to noteCount
            set nid to item i of noteIDs
            if not (deletedSet's containsObject:nid) as boolean then
                set isLocked to item i of lockedFlags
                set txt to ""
                if not isLocked then
                    try
                        set rawTxt to item i of plaintexts
                        if rawTxt is not missing value then set txt to rawTxt as text
                    end try
                end if
                set cOff to 0.0
                try
                    set cDate to item i of createdDates
                    if cDate is not missing value then set cOff to cDate - nowDate
                end try
                set mOff to cOff
                try
                    set mDate to item i of modifiedDates
                    if mDate is not missing value then set mOff to mDate - nowDate
                end try
                set savedAtts to {}
                if not isLocked then
                    set noteAtts to item i of attLists
                    if (count of noteAtts) > 0 then
                        set pos to 0
                        repeat with att in noteAtts
                            set pos to pos + 1
                            set relPath to (i as text) & "_" & (pos as text)
                            set attName to ""
                            try
                                tell application id "com.apple.Notes"
                                    set rawName to name of att
                                    if rawName is not missing value then set attName to rawName as text
                                end tell
                            end try
                            try
                                with timeout of 120 seconds
                                    tell application id "com.apple.Notes"
                                        save att in POSIX file (attDir & "/" & relPath)
                                    end tell
                                end timeout
                                set end of savedAtts to {relPath, attName}
                            end try
                        end repeat
                    end if
                end if
                set end of outRows to {nid, cOff, mOff, txt, isLocked, savedAtts}
            end if
        end repeat

        set payload to current application's NSDictionary's dictionaryWithObjects:{nowUnix, outRows} forKeys:{"now", "notes"}
        set jsonData to current application's NSJSONSerialization's dataWithJSONObject:payload options:0 |error|:(missing value)
        return (current application's NSString's alloc()'s initWithData:jsonData encoding:(current application's NSUTF8StringEncoding)) as text
    end run
    """#
}

private final class DataBox: @unchecked Sendable {
    var data = Data()
}
