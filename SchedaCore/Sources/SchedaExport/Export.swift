import Foundation
import SchedaModel
import SchedaStore
import UniformTypeIdentifiers

public struct ExportSummary: Equatable, Sendable {
    /// 書き出しの後に存在するメモのファイルの件数
    public let notes: Int
    /// 内容が変化して書き込んだファイルの件数
    public let written: Int
    /// 対応するメモが無くなって削除したファイルの件数
    public let removed: Int
    /// 実体が未受信の画像の参照の件数
    public let missingAttachments: Int
}

/// 呼び出すのは NoteStore を開いているアプリのプロセスだけとする。アプリの外のプロセスは、書き出した結果だけを読む。
/// 毎回、削除済みでない全部のメモを書き出す。所要時間が実測で 1 秒を超えた時点で差分の方式を追加する
public func export(from store: NoteStore, to root: URL) async throws -> ExportSummary {
    let fileManager = FileManager.default
    let notesDirectory = root.appending(path: "notes", directoryHint: .isDirectory)
    let attachmentsDirectory = root.appending(path: "attachments", directoryHint: .isDirectory)
    try fileManager.createDirectory(at: notesDirectory, withIntermediateDirectories: true)
    try fileManager.createDirectory(at: attachmentsDirectory, withIntermediateDirectories: true)

    let notes = try await store.notes()
    var written = 0
    var attachmentNames: [AttachmentID: String] = [:]
    for id in Set(notes.flatMap(\.body.attachmentIDs)) {
        guard let attachment = try await store.attachment(id), let blob = store.attachmentFile(id) else { continue }
        let name = "\(id).\(UTType(attachment.typeIdentifier)?.preferredFilenameExtension ?? "bin")"
        if try writeIfChanged(Data(contentsOf: blob), to: attachmentsDirectory.appending(path: name)) { written += 1 }
        attachmentNames[id] = name
    }
    for note in notes {
        let document = markdown(for: note) { attachmentNames[$0].map { "../attachments/\($0)" } }
        if try writeIfChanged(Data(document.utf8), to: notesDirectory.appending(path: "\(note.id).md")) { written += 1 }
    }
    try writeIndex(of: notes, to: root)

    // 索引の置換の後に削除する。置換の前の索引を読んでいるプロセスが、索引の指すファイルを置換まで読めるようにするため
    // 出力先は利用者が選択するディレクトリなので、名前が書き出しの形式と一致するファイルだけを削除する
    let noteNames = Set(notes.map { "\($0.id).md" })
    let attachmentFiles = Set(attachmentNames.values)
    let staleNotes = try fileManager.contentsOfDirectory(at: notesDirectory, includingPropertiesForKeys: nil).filter {
        $0.pathExtension == "md" && NoteID($0.deletingPathExtension().lastPathComponent) != nil
            && !noteNames.contains($0.lastPathComponent)
    }
    let staleAttachments = try fileManager.contentsOfDirectory(at: attachmentsDirectory, includingPropertiesForKeys: nil).filter {
        AttachmentID($0.deletingPathExtension().lastPathComponent) != nil && !attachmentFiles.contains($0.lastPathComponent)
    }
    for file in staleNotes + staleAttachments { try fileManager.removeItem(at: file) }

    let missingAttachments = notes.flatMap(\.body.runs).count { run in
        if case .image(let id) = run { attachmentNames[id] == nil } else { false }
    }
    return ExportSummary(notes: notes.count, written: written, removed: staleNotes.count + staleAttachments.count,
                         missingAttachments: missingAttachments)
}

/// 内容が同じファイルには書き込まない。読み取る側が更新時刻で変更を判定するため。
/// 書き込みは一時ファイルと rename で行い、読み取る側が書きかけのファイルを読まないようにする
private func writeIfChanged(_ data: Data, to file: URL) throws -> Bool {
    guard (try? Data(contentsOf: file)) != data else { return false }
    try data.write(to: file, options: .atomic)
    return true
}
