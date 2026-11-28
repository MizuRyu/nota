import Foundation
import SchedaModel

let date = Date(timeIntervalSince1970: 1_795_831_444.123)

func note(_ runs: Run...) -> Note {
    Note(id: NoteID(), body: Body(runs), revision: RevisionID(), createdAt: date, modifiedAt: date)
}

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
