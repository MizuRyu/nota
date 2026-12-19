import Foundation
import NotaModel
import NotaStore
import UniformTypeIdentifiers

public struct ExportSummary: Equatable, Sendable {
    /// 書き出しの後に存在するメモのファイルの件数
    public let notes: Int
    /// 内容が変化して書き込んだメモと画像のファイルの件数。索引は毎回更新するので数えない
    public let written: Int
    /// 対応するメモが無くなって削除したメモと画像のファイルの件数
    public let removed: Int
    /// 実体が未受信の画像の参照の件数
    public let missingAttachments: Int
}

public enum ExportError: Error, Equatable {
    /// 出力先に、書き出しが作成していない項目がある
    case foreignDirectory
}

/// 書き出しが作成した出力先であることを示す空のファイル
private let marker = ".nota-export"

extension NoteStore {
    /// 途中に中断点を持たないので、同じストアからの書き出しは 1 件ずつ実行され、各回は同じ時点のメモと添付を出力する。
    /// 毎回、削除済みでない全部のメモを書き出す。所要時間が実測で 1 秒を超えた時点で差分の方式を追加する
    public func export(to root: URL) throws -> ExportSummary {
        let fileManager = FileManager.default
        let notesDirectory = root.appending(path: "notes", directoryHint: .isDirectory)
        let attachmentsDirectory = root.appending(path: "attachments", directoryHint: .isDirectory)
        try fileManager.createDirectory(at: root, withIntermediateDirectories: true)
        if !fileManager.fileExists(atPath: root.appending(path: marker).path) {
            // 出力先は利用者が選択する。既存の項目を上書きも削除もしないように、空のディレクトリだけを受理する
            let existing = try fileManager.contentsOfDirectory(atPath: root.path).filter { $0 != ".DS_Store" }
            guard existing.isEmpty else { throw ExportError.foreignDirectory }
            try Data().write(to: root.appending(path: marker))
        }
        try fileManager.createDirectory(at: notesDirectory, withIntermediateDirectories: true)
        try fileManager.createDirectory(at: attachmentsDirectory, withIntermediateDirectories: true)
        // why: メモの本文を他のユーザーが読めないようにする。以前の版が作成した出力先も、毎回所有者専用に直す
        for directory in [root, notesDirectory, attachmentsDirectory] { try ownerOnly(directory, 0o700) }
        try ownerOnly(root.appending(path: marker), 0o600)

        let stored = try notes()
        // 内部リンクの表示名は、書き出すメモの現在のタイトルで差し込む。Markdown と索引の両方が同じ本文を使う
        // why: 表示名はリンク先の題名の先頭だけで、切り詰めた秘密は検出できない。切り詰める前のリンク先の本文で伏せる
        let bodies = Dictionary(uniqueKeysWithValues: stored.map { ($0.id, SecretRedactor.masked($0.body)) })
        let notes = stored.map { note in
            var note = note
            let titled = Body(note.body.runs.map { run -> Run in
                guard case .link(let text, let url) = run else { return run }
                return .link(text: NoteLink.displayTitle(of: url, storedText: text) { bodies[$0] }, url: url)
            })
            // why: 秘密の元の値を書き出し先に残さない。Markdown と索引は、この伏せ字化後の本文だけから作る
            note.body = SecretRedactor.redact(titled).body
            return note
        }
        var written = 0
        var attachmentNames: [AttachmentID: String] = [:]
        for id in Set(notes.flatMap(\.body.attachmentIDs)) {
            guard let attachment = try attachment(id), let blob = attachmentFile(id) else { continue }
            let name = "\(id).\(UTType(attachment.typeIdentifier)?.preferredFilenameExtension ?? "bin")"
            if try writeIfChanged(Data(contentsOf: blob), to: attachmentsDirectory.appending(path: name)) { written += 1 }
            attachmentNames[id] = name
        }
        for note in notes {
            let document = markdown(for: note) { attachmentNames[$0].map { "../attachments/\($0)" } }
            if try writeIfChanged(Data(document.utf8), to: notesDirectory.appending(path: "\(note.id).md")) { written += 1 }
        }
        try writeIndex(of: notes, to: root)
        try ownerOnly(root.appending(path: "index.sqlite"), 0o600)

        // 索引の更新の後に削除する。索引が指すファイルが、索引の更新まで存在するようにするため
        let noteNames = Set(notes.map { "\($0.id).md" })
        let attachmentFiles = Set(attachmentNames.values)
        let staleNotes = try exportedFiles(in: notesDirectory).filter {
            $0.pathExtension == "md" && NoteID($0.deletingPathExtension().lastPathComponent) != nil
                && !noteNames.contains($0.lastPathComponent)
        }
        let staleAttachments = try exportedFiles(in: attachmentsDirectory).filter {
            AttachmentID($0.deletingPathExtension().lastPathComponent) != nil && !attachmentFiles.contains($0.lastPathComponent)
        }
        for file in staleNotes + staleAttachments { try fileManager.removeItem(at: file) }

        let missingAttachments = notes.flatMap(\.body.runs).count { run in
            if case .image(let id) = run { attachmentNames[id] == nil } else { false }
        }
        return ExportSummary(notes: notes.count, written: written, removed: staleNotes.count + staleAttachments.count,
                             missingAttachments: missingAttachments)
    }
}

/// 書き出しが作成するのは通常のファイルだけなので、ディレクトリとリンクは削除の候補にしない
private func exportedFiles(in directory: URL) throws -> [URL] {
    try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.isRegularFileKey])
        .filter { try $0.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true }
}

/// 内容が同じファイルには書き込まない。読み取る側が更新時刻で変更を判定するため。
/// 書き込みは一時ファイルと rename で行い、読み取る側が書きかけのファイルを読まないようにする
private func writeIfChanged(_ data: Data, to file: URL) throws -> Bool {
    let changed = (try? Data(contentsOf: file)) != data
    if changed { try data.write(to: file, options: .atomic) }
    try ownerOnly(file, 0o600)
    return changed
}

/// 権限の変更は更新時刻を変えないので、内容が同じファイルにも実行する
private func ownerOnly(_ item: URL, _ permissions: Int) throws {
    try FileManager.default.setAttributes([.posixPermissions: permissions], ofItemAtPath: item.path)
}
