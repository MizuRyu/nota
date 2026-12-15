import Foundation
import NotaExport
import NotaFixtures
import NotaModel
import Testing

/// E02 の 1 件。`text` は `character` を、CommonMark が記法として解釈する位置にだけ含む
struct Notation: Sendable, CustomTestStringConvertible {
    let character: Unicode.Scalar
    let text: String

    var testDescription: String { "\(character)" }
}

let notations = [
    Notation(character: "\\", text: #"C:\Users\メモ"#),
    Notation(character: "`", text: "`code` の表記"),
    Notation(character: "*", text: "*強調* と 2*3"),
    Notation(character: "_", text: "_強調_ と snake_case"),
    Notation(character: "[", text: "[リンク](https://example.com)"),
    Notation(character: "]", text: "[x] 完了"),
    Notation(character: "<", text: "<br> の要素"),
    Notation(character: ">", text: "> 引用"),
    Notation(character: "&", text: "&amp; と AT&T"),
    Notation(character: "|", text: "| 列 | 列 |"),
    Notation(character: "~", text: "~~取り消し~~"),
    Notation(character: "#", text: "  # 見出し"),
    Notation(character: "+", text: "+ 項目"),
    Notation(character: "-", text: "買う物\n- 牛乳"),
    Notation(character: "=", text: "見出し\n="),
    Notation(character: ".", text: "買う物\n1. 牛乳"),
    Notation(character: ")", text: "12) 項目"),
    Notation(character: "!", text: "警告!"),
]

struct MarkdownTests {
    @Test("E01 見本のメモの Markdown が、front matter、テキスト、画像の相対パス、リンクを本文の順序で含む")
    func sampleNote() {
        let image = AttachmentID(contentOf: SampleNote.image)
        let note = Note(id: NoteID("0b8f6c1e-5a2d-4c3b-9e7f-1a2b3c4d5e6f")!, body: SampleNote.body,
                        revision: RevisionID(), createdAt: date,
                        modifiedAt: Date(timeIntervalSince1970: 1_795_831_800))

        let document = markdown(for: note) { $0 == image ? "../attachments/\($0).png" : nil }

        #expect(document == """
            ---
            id: 0b8f6c1e-5a2d-4c3b-9e7f-1a2b3c4d5e6f
            revision: \(note.revision)
            created: 2026-11-28T02:04:04.123Z
            modified: 2026-11-28T02:10:00.000Z
            ---
            買う物
            牛乳と卵、ＡＢＣの文具
            ![](../attachments/\(image).png)
            [店のページ](<https://example.com/shop>)
            来週の土曜までに確認する
            """)
    }

    @Test("E02 記法として解釈される文字を含むテキストが、CommonMark の解釈で元の文字列に戻る", arguments: notations)
    func escapedText(_ notation: Notation) {
        let escaped = body(of: markdown(for: note(.text(notation.text))) { _ in nil })

        let (restored, bare) = unescaped(escaped, target: notation.character)
        #expect(restored == notation.text)
        #expect(bare == 0)
    }

    @Test("E03 リンクは [表示文字列](<URL>) になり、直前の ! で画像にならず、URL の中の & が文字参照として解釈されない")
    func link() throws {
        let url = try #require(URL(string: "https://example.com/?x=&copy;"))

        let document = markdown(for: note(.text("警告!"), .link(text: "[x] *店*", url: url), .text("\n"),
                                          .link(text: url.absoluteString, url: url))) { _ in nil }

        #expect(body(of: document) == """
            警告\\![\\[x\\] \\*店\\*](<https://example.com/?x=&amp;copy;>)
            [https://example.com/?x=\\&copy;](<https://example.com/?x=&amp;copy;>)
            """)
        // Foundation の Markdown のパーサーで、宛先と種別が保存した値と一致することを確認する
        let parsed = try AttributedString(markdown: body(of: document))
        #expect(Set(parsed.runs.compactMap(\.link)) == [url])
        #expect(parsed.runs.allSatisfy { $0.imageURL == nil })
        #expect(String(parsed.characters).contains("警告![x] *店*"))
    }

    @Test("E18 行の先頭の 4 桁以上の字下げが、CommonMark のパーサーでコードブロックにならず、本文の文字が残る", arguments: [
        [Run.text("    本文の先頭の字下げ")],
        [.text("段落\n\n    空行の後の字下げ")],
        [.text("\tタブの字下げ")],
        [.text("段落\n\n  \t空白とタブの字下げ")],
        [.text("段落\n\n    # 見出しの記号の前の字下げ")],
        [.text("段落\n\n    "), .link(text: "字下げの後のリンク", url: URL(string: "https://example.com")!)],
    ])
    func indentation(_ runs: [Run]) throws {
        let document = markdown(for: Note(id: NoteID(), body: Body(runs), revision: RevisionID(),
                                          createdAt: date, modifiedAt: date)) { _ in nil }

        let parsed = try AttributedString(markdown: body(of: document), options: .init(interpretedSyntax: .full))
        #expect(!parsed.runs.contains { $0.presentationIntent?.components.contains { $0.kind == .codeBlock(languageHint: nil) } == true })
        let texts = runs.map { run in
            switch run {
            case .text(let text), .link(let text, _): text
            case .image: ""
            }
        }
        // `.full` の解釈は段落の間に区切りの文字を入れない。字下げの空白とタブは、桁数と並びまで残る
        #expect(String(parsed.characters) == texts.joined().replacing("\n\n", with: ""))
        let urls = runs.compactMap { run in
            if case .link(_, let url) = run { url } else { nil }
        }
        #expect(parsed.runs.compactMap(\.link) == urls)
    }

    @Test("E18 字下げの先頭の空白だけが文字参照になり、4 桁未満の字下げと空白だけの行は変わらない")
    func indentationFormat() {
        let document = markdown(for: note(.text("a\n    b\n   c\n    \n\td"))) { _ in nil }

        #expect(body(of: document) == "a\n&#32;   b\n   c\n    \n&#9;d")
    }

    @Test("E04 実体が未受信の画像は、画像の記法ではなく missing-attachment のコメントになる")
    func missingAttachment() {
        let image = AttachmentID(contentOf: SampleNote.image)

        let document = markdown(for: note(.text("前\n"), .image(image), .text("\n後"))) { _ in nil }

        #expect(body(of: document) == "前\n<!-- missing-attachment: \(image) -->\n後")
        #expect(!document.contains("!["))
    }

    @Test("E04 E18 字下げの後に未受信の画像の印とリンクが続く行は、字下げの先頭の空白が文字参照になり、印とリンクの記法は変わらない")
    func missingAttachmentAfterIndentation() throws {
        let image = AttachmentID(contentOf: SampleNote.image)
        let url = try #require(URL(string: "https://example.com"))

        let document = markdown(for: note(.text("段落\n\n    "), .image(image), .link(text: "店のページ", url: url))) { _ in nil }

        #expect(body(of: document) == "段落\n\n&#32;   <!-- missing-attachment: \(image) -->[店のページ](<https://example.com>)")
    }
}
