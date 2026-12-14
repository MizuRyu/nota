import Foundation

/// メモへのリンクは `nota://notes/<id>` の URL を持つ link run で表す
public enum NoteLink {
    public static let maxTitleLength = 20

    public static func url(for id: NoteID) -> URL {
        URL(string: "nota://notes/\(id.description)")!
    }

    public static func noteID(from url: URL) -> NoteID? {
        guard url.scheme == "nota", url.host == "notes", url.pathComponents.count == 2 else { return nil }
        return NoteID(url.pathComponents[1])
    }

    /// リンクの表示名。解決できるメモがあれば現在のタイトル（無ければ本文先頭）の先頭 20 文字、
    /// できなければリンクに保存した `storedText` を使う
    public static func displayTitle(of url: URL, storedText: String, body: (NoteID) -> Body?) -> String {
        guard let id = noteID(from: url), let body = body(id) else { return storedText }
        let title = String(body.title.prefix(maxTitleLength))
        return title.isEmpty ? storedText : title
    }
}
