import Foundation
import NotaModel

/// 書き出す本文の秘密を伏せ字にした本文。Markdown と索引は必ずこれを使い、元の値をどのファイルにも残さない。
/// 検出は text と link の表示名ごとに行い、伏せ字の番号は本文の全体で通し番号にする。
/// メモ単位の解除は無い
func redacted(_ body: Body) -> Body {
    var count = 0
    return Body(body.runs.map { run -> Run in
        switch run {
        case .text(let text): .text(redactRun(text, count: &count))
        case .link(let text, let url): .link(text: redactRun(text, count: &count), url: url)
        case .image: run
        }
    })
}

private func redactRun(_ text: String, count: inout Int) -> String {
    let result = SecretRedactor.redact(text)
    guard !result.secrets.isEmpty else { return text }
    guard count > 0 else {
        count = result.secrets.count
        return result.text
    }
    // 先頭から数えて、この run の秘密の個数までの伏せ字を通し番号に直す
    var output = result.text
    for index in stride(from: result.secrets.count, through: 1, by: -1) {
        output = output.replacing(SecretRedactor.placeholder(index), with: SecretRedactor.placeholder(index + count))
    }
    count += result.secrets.count
    return output
}
