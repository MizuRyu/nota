import Foundation
import NotaModel

/// `attachmentPath` は、実体がある添付に Markdown のファイルからの相対パスを返し、実体が無い添付に nil を返す
public func markdown(for note: Note, attachmentPath: (AttachmentID) -> String?) -> String {
    var document = "---\nid: \(note.id)\nrevision: \(note.revision)\ncreated: \(iso8601(note.createdAt))\nmodified: \(iso8601(note.modifiedAt))\n"
    if let original = note.conflict?.originalID { document += "conflict_of: \(original)\n" }
    if note.isPinned { document += "pinned: true\n" }
    if let folder = note.folder { document += "folder: \(yamlString(folder))\n" }
    if let flag = note.agentFlag { document += "agent_flag: \(yamlString(flag))\n" }
    if let status = note.agentStatus { document += "agent_status: \(status.rawValue)\n" }
    if let link = note.sessionLink { document += "session_link: \(yamlString(link))\n" }
    if let log = note.agentLog { document += "agent_log: \(yamlString(log))\n" }
    if let parent = note.parentID { document += "parent: \(NoteLink.url(for: parent).absoluteString)\n" }
    document += "---\n"
    var body = ""
    for run in note.body.runs {
        switch run {
        case .text(let text):
            body += escaped(text, atLineStart: body.isEmpty || body.hasSuffix("\n"))
        case .image(let id):
            body += attachmentPath(id).map { "![](\($0))" } ?? "<!-- missing-attachment: \(id) -->"
        case .link(let text, let url):
            // 山括弧で囲む宛先は文字参照を解釈するので、& を文字参照にする。URL の型が空白と山括弧を符号化済みである
            let destination = url.absoluteString.replacing("&", with: "&amp;")
            body += "[\(escaped(text, atLineStart: false))](<\(destination)>)"
        }
    }
    return document + unindented(body)
}

/// 行の先頭の 4 桁以上の字下げは、段落の外でコードブロックになる。字下げの後の文字は複数の run にまたがるので、本文の全体で判定する。
/// 先頭の空白を文字参照にして、字下げにせず空白の文字を残す。空白だけの行は空行のままにする
private func unindented(_ body: String) -> String {
    var result = String.UnicodeScalarView()
    var indentation = String.UnicodeScalarView()
    var columns = 0
    var atLineStart = true
    for scalar in body.unicodeScalars {
        if atLineStart, scalar == " " || scalar == "\t" {
            indentation.append(scalar)
            // タブは次の 4 の倍数の桁まで進める
            columns = scalar == "\t" ? (columns / 4 + 1) * 4 : columns + 1
            continue
        }
        let lineEnd = scalar == "\n" || scalar == "\r"
        if atLineStart, columns >= 4, !lineEnd, let first = indentation.first {
            result.append(contentsOf: "&#\(first.value);".unicodeScalars)
            result.append(contentsOf: indentation.dropFirst())
        } else {
            result.append(contentsOf: indentation)
        }
        result.append(scalar)
        indentation = String.UnicodeScalarView()
        columns = 0
        atLineStart = lineEnd
    }
    result.append(contentsOf: indentation)
    return String(result)
}

/// JSON の文字列リテラルは YAML でも文字列になる。改行や true 等の名前でも型や項目が変わらない。
private func yamlString(_ value: String) -> String {
    // URL の `/` を `\/` にしない。読む側が見る値と同じにする
    let encoder = JSONEncoder()
    encoder.outputFormatting = .withoutEscapingSlashes
    return String(decoding: try! encoder.encode(value), as: UTF8.self)
}

/// ISO8601FormatStyle は小数の秒を切り捨てるので、ミリ秒に切り捨て済みの時刻を浮動小数点の誤差で 1 ミリ秒小さく出力する。
/// ミリ秒の整数に丸めてから組み立てる
func iso8601(_ date: Date) -> String {
    let milliseconds = Int((date.timeIntervalSince1970 * 1000).rounded())
    // 1970 年より前の時刻でも、小数部を 0 以上にする
    let fraction = (milliseconds % 1000 + 1000) % 1000
    let seconds = Date(timeIntervalSince1970: Double((milliseconds - fraction) / 1000))
    return seconds.formatted(.iso8601).dropLast() + String(format: ".%03ldZ", fraction)
}

/// 文字が CommonMark の記法として解釈される位置
private enum Position {
    case anywhere
    /// 行の先頭、または行の先頭の空白の後
    case lineStart
    /// 行の先頭の数字の列の直後
    case afterLeadingDigits
}

/// `\` を付与する文字。`|` と `~` は GFM の表と取り消し線の記法である
private let escapes: [Unicode.Scalar: Position] = [
    "\\": .anywhere, "`": .anywhere, "*": .anywhere, "_": .anywhere, "[": .anywhere, "]": .anywhere,
    "<": .anywhere, ">": .anywhere, "&": .anywhere, "|": .anywhere, "~": .anywhere,
    // テキストの末尾の ! は、直後のリンクを画像の記法にする
    "!": .anywhere,
    "#": .lineStart, "+": .lineStart, "-": .lineStart, "=": .lineStart,
    ".": .afterLeadingDigits, ")": .afterLeadingDigits,
]

/// CommonMark は Unicode のスカラー値の単位で記法を解釈するので、結合文字が続く記号も書記素ではなくスカラー値で判定する
private func escaped(_ text: String, atLineStart: Bool) -> String {
    var result = String.UnicodeScalarView()
    var position: Position = atLineStart ? .lineStart : .anywhere
    for scalar in text.unicodeScalars {
        if let required = escapes[scalar], required == .anywhere || required == position {
            result.append("\\")
        }
        result.append(scalar)
        position = switch scalar {
        case "\n", "\r": .lineStart
        case " ", "\t": position == .lineStart ? .lineStart : .anywhere
        case "0"..."9": position == .anywhere ? .anywhere : .afterLeadingDigits
        default: .anywhere
        }
    }
    return String(result)
}
