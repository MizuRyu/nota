import Foundation
import SchedaModel

/// `attachmentPath` は、実体がある添付に Markdown のファイルからの相対パスを返し、実体が無い添付に nil を返す
public func markdown(for note: Note, attachmentPath: (AttachmentID) -> String?) -> String {
    var document = "---\nid: \(note.id)\ncreated: \(iso8601(note.createdAt))\nmodified: \(iso8601(note.modifiedAt))\n"
    if let original = note.conflict?.originalID { document += "conflict_of: \(original)\n" }
    document += "---\n"
    for run in note.body.runs {
        switch run {
        case .text(let text):
            document += escaped(text, atLineStart: document.hasSuffix("\n"))
        case .image(let id):
            document += attachmentPath(id).map { "![](\($0))" } ?? "<!-- missing-attachment: \(id) -->"
        case .link(let text, let url):
            let destination = url.absoluteString.unicodeScalars.map { destinationEncoding[$0] ?? String($0) }.joined()
            document += text == url.absoluteString
                ? "<\(destination)>"
                : "[\(escaped(text, atLineStart: false))](<\(destination)>)"
        }
    }
    return document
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
    "#": .lineStart, "+": .lineStart, "-": .lineStart, "=": .lineStart,
    ".": .afterLeadingDigits, ")": .afterLeadingDigits,
]

/// 自動リンクは空白を、山括弧で囲む宛先は `<` と `>` を含められない
private let destinationEncoding: [Unicode.Scalar: String] = [" ": "%20", "<": "%3C", ">": "%3E"]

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
