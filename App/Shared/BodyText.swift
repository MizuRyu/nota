import Foundation
import ImageIO
import NotaModel
import UniformTypeIdentifiers
#if os(macOS)
import AppKit
typealias PlatformImage = NSImage
private typealias BodyFont = NSFont
private typealias BodyFontColor = NSColor
private let quoteColor = NSColor.secondaryLabelColor
private let codeBackground = NSColor.quaternaryLabelColor
#else
import UIKit
typealias PlatformImage = UIImage
private typealias BodyFont = UIFont
private typealias BodyFontColor = UIColor
private let quoteColor = UIColor.secondaryLabel
private let codeBackground = UIColor.quaternaryLabel
#endif

/// 本文の画像の 1 文字。表示用に画像の内容も保持する
final class ImageAttachment: NSTextAttachment {
    let attachmentID: AttachmentID
    // why: `image` に代入すると AppKit が `contents` を消去し、複製に元のバイト列が残らない。表示用の画像は別に保持する
    private let picture: PlatformImage?

    // why: 実体が未受信の画像も、編集して保存したときに参照が消えないように 1 文字として残す
    init(id: AttachmentID, content: (data: Data, typeIdentifier: String)?) {
        attachmentID = id
        let display = content.flatMap { Self.makeDisplayImage(from: $0.data) }
        picture = display
        super.init(data: content?.data, ofType: content?.typeIdentifier)
        #if os(macOS)
        // why: TextKit 1 の NSTextView は attachmentCell 経由で描画するため、contents を保持したまま表示用セルを明示する
        if let display {
            attachmentCell = NotaImageAttachmentCell(image: display)
        }
        #endif
    }

    /// 描画時の毎フレーム縮小コストを避けるため、表示用画像だけを最大 1080px（Retina 3x で 360pt 相当）に事前デコードする。
    /// 保存用の元データ（contents）には一切手を加えない。
    private static func makeDisplayImage(from data: Data) -> PlatformImage? {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: 1080,
        ]
        if let source = CGImageSourceCreateWithData(data as CFData, nil),
           let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) {
            #if os(macOS)
            return NSImage(cgImage: cgImage, size: NSSize(width: cgImage.width, height: cgImage.height))
            #else
            return UIImage(cgImage: cgImage, scale: 2.0, orientation: .up)
            #endif
        }
        return PlatformImage(data: data)
    }

    required init?(coder: NSCoder) { nil }

    // 貼り付けは別の端末や別のストアから届く場合があり、ID の添付が手元にあるとは限らない。
    // 複製は ID を持たない添付として受け取り、内容から取り込み直す。ID は内容のハッシュなので同じ画像は同じ ID になる
    override var classForCoder: AnyClass { NSTextAttachment.self }

    #if os(macOS)
    override func encode(with coder: NSCoder) {
        // why: attachmentCell が付いたままだと NSKeyedArchiver が元の contents ではなくセルを優先して保存するため一時退避する
        let savedCell = attachmentCell
        attachmentCell = nil
        super.encode(with: coder)
        attachmentCell = savedCell
    }
    #endif

    override func image(for bounds: CGRect, attributes: [NSAttributedString.Key: Any], location: any NSTextLocation,
                        textContainer: NSTextContainer?) -> PlatformImage? {
        picture
    }

    override func image(forBounds imageBounds: CGRect, textContainer: NSTextContainer?, characterIndex charIndex: Int) -> PlatformImage? {
        picture
    }

    override func attachmentBounds(for attributes: [NSAttributedString.Key: Any], location: any NSTextLocation,
                                   textContainer: NSTextContainer?, proposedLineFragment: CGRect,
                                   position: CGPoint) -> CGRect {
        fittedBounds(textContainer: textContainer, proposedLineFragment: proposedLineFragment)
    }

    override func attachmentBounds(for textContainer: NSTextContainer?, proposedLineFragment lineFrag: CGRect,
                                   glyphPosition position: CGPoint, characterIndex charIndex: Int) -> CGRect {
        fittedBounds(textContainer: textContainer, proposedLineFragment: lineFrag)
    }

    private func fittedBounds(textContainer: NSTextContainer?, proposedLineFragment: CGRect) -> CGRect {
        guard let size = picture?.size, size.width > 0, size.height > 0 else {
            return CGRect(x: 0, y: 0, width: 48, height: 48)
        }
        let padding = 2 * (textContainer?.lineFragmentPadding ?? 0)
        let containerWidth = textContainer.map { $0.size.width - padding } ?? 0
        let lineWidth = proposedLineFragment.width - padding
        let availableWidth: CGFloat
        if containerWidth > 40, containerWidth < 10_000 {
            availableWidth = min(containerWidth, lineWidth > 40 ? lineWidth : containerWidth)
        } else if lineWidth > 40 {
            availableWidth = lineWidth
        } else {
            availableWidth = 320
        }
        // 高解像度スクリーンショットが画面を占有しないよう、幅・高さの上限内にアスペクト比を保って収める
        let maxWidth = min(availableWidth, 420)
        let maxHeight: CGFloat = 360
        let scale = min(1.0, min(maxWidth / size.width, maxHeight / size.height))
        let width = max(1, floor(size.width * scale))
        let height = max(1, floor(size.height * scale))
        return CGRect(x: 0, y: 0, width: width, height: height)
    }
}

#if os(macOS)
private final class NotaImageAttachmentCell: NSTextAttachmentCell {
    private let displayImage: NSImage

    init(image: NSImage) {
        self.displayImage = image
        super.init(imageCell: image)
    }

    required init(coder: NSCoder) {
        self.displayImage = NSImage()
        super.init(coder: coder)
    }

    override var classForCoder: AnyClass { NSTextAttachmentCell.self }

    override func cellFrame(for textContainer: NSTextContainer, proposedLineFragment lineFrag: NSRect,
                            glyphPosition position: NSPoint, characterIndex charIndex: Int) -> NSRect {
        let size = displayImage.size
        guard size.width > 0, size.height > 0 else { return NSRect(x: 0, y: 0, width: 48, height: 48) }
        let padding = 2 * textContainer.lineFragmentPadding
        let containerWidth = textContainer.size.width - padding
        let lineWidth = lineFrag.width - padding
        let availableWidth: CGFloat
        if containerWidth > 40, containerWidth < 10_000 {
            availableWidth = min(containerWidth, lineWidth > 40 ? lineWidth : containerWidth)
        } else if lineWidth > 40 {
            availableWidth = lineWidth
        } else {
            availableWidth = 320
        }
        let maxWidth = min(availableWidth, 420)
        let maxHeight: CGFloat = 360
        let scale = min(1.0, min(maxWidth / size.width, maxHeight / size.height))
        return NSRect(x: 0, y: 0, width: max(1, floor(size.width * scale)), height: max(1, floor(size.height * scale)))
    }

    override func draw(withFrame cellFrame: NSRect, in controlView: NSView?) {
        displayImage.draw(in: cellFrame, from: .zero, operation: .sourceOver, fraction: 1.0, respectFlipped: true, hints: nil)
    }
}
#endif

enum BodyText {
    /// 入力から検出したリンクの印。印のあるリンクは、編集のたびに文字から求め直す。印の無いリンクは表示文字列を持つ
    static let detectedLink = NSAttributedString.Key("NotaDetectedLink")
    /// 引用行の左アクセントバー描画用属性
    static let quoteLine = NSAttributedString.Key("NotaQuoteLine")
    /// 非アクティブ行の箇条書きマーカー（黒丸描画用、値はネスト深さ Int）
    static let bulletMarker = NSAttributedString.Key("NotaBulletMarker")
    /// 非アクティブ行のチェックボックス描画用属性（値は完了状態 Bool）
    static let checkboxMarker = NSAttributedString.Key("NotaCheckboxMarker")
    /// インラインコードの角丸背景描画用属性
    static let inlineCodeRange = NSAttributedString.Key("NotaInlineCodeRange")
    /// フェンスコードブロックの角丸カード背景描画用属性
    static let codeBlockLine = NSAttributedString.Key("NotaCodeBlockLine")

    struct TextPatch: Equatable, Sendable {
        let range: NSRange
        let text: String
    }

    struct TextEditResult: Equatable, Sendable {
        /// 適用時は末尾（大きい location）から順に置換すること
        let patches: [TextPatch]
        let newSelection: NSRange

        var replacementRange: NSRange { patches.first?.range ?? NSRange(location: 0, length: 0) }
        var replacementText: String { patches.first?.text ?? "" }

        init(replacementRange: NSRange, replacementText: String, newSelection: NSRange) {
            self.patches = [TextPatch(range: replacementRange, text: replacementText)]
            self.newSelection = newSelection
        }

        init(patches: [TextPatch], newSelection: NSRange) {
            self.patches = patches
            self.newSelection = newSelection
        }
    }

    static var baseAttributes: [NSAttributedString.Key: Any] {
        #if os(macOS)
        [.font: NSFont.preferredFont(forTextStyle: .body), .foregroundColor: NSColor.textColor]
        #else
        [.font: UIFont.preferredFont(forTextStyle: .body), .foregroundColor: UIColor.label]
        #endif
    }

    private static func blockCodeFont() -> BodyFont {
        let size = BodyFont.preferredFont(forTextStyle: .body).pointSize
        return BodyFont.monospacedSystemFont(ofSize: max(11, size * 0.94), weight: .regular)
    }

    private static func inlineCodeFont() -> BodyFont {
        let size = BodyFont.preferredFont(forTextStyle: .body).pointSize
        return BodyFont.monospacedSystemFont(ofSize: max(10.5, size * 0.88), weight: .regular)
    }

    private static func headingPointSize(for line: String,
                                         lineIndex: Int,
                                         startStyle: NoteStartStyle,
                                         isQuote: Bool,
                                         isList: Bool) -> CGFloat? {
        let explicitHeading: CGFloat? = line.hasPrefix("# ") ? 22
            : line.hasPrefix("## ") ? 20
            : line.hasPrefix("### ") ? 18 : nil
        // 暗黙タイトルは startStyle == .title かつ 1 行目（lineIndex == 0）が通常の本文のときのみ適用する。
        // 1 行目を空行にして 2 行目から書き始めた場合はタイトルにならない。
        let implicitTitle = startStyle == .title && lineIndex == 0 && !isQuote && !isList && explicitHeading == nil
        return explicitHeading ?? (implicitTitle ? 22 : nil)
    }

    private static func headingParagraphStyle(lineIndex: Int, lineSpacing: EditorLineSpacing) -> NSMutableParagraphStyle {
        let paragraph = NSMutableParagraphStyle()
        paragraph.lineSpacing = lineSpacing.points
        paragraph.paragraphSpacingBefore = lineIndex == 0 ? 0 : 8
        paragraph.paragraphSpacing = 3
        return paragraph
    }

    private static func codeBlockParagraphStyle(lineSpacing: EditorLineSpacing,
                                                isOpening: Bool,
                                                isClosing: Bool) -> NSMutableParagraphStyle {
        let paragraph = NSMutableParagraphStyle()
        paragraph.lineSpacing = max(2, lineSpacing.points * 0.6)
        paragraph.firstLineHeadIndent = 14
        paragraph.headIndent = 14
        paragraph.tailIndent = -14
        if isOpening { paragraph.paragraphSpacingBefore = 8 }
        if isClosing { paragraph.paragraphSpacing = 8 }
        return paragraph
    }

    /// カーソル位置の行スタイルに合った入力属性を返す。IME 変換前の未確定文字列にも同じ書式を適用するために使う。
    /// リンクや添付の属性は含めない。
    static func typingAttributes(in string: NSString,
                                 selection: NSRange?,
                                 startStyle: NoteStartStyle = .title,
                                 indentSpaces: Int = 2,
                                 lineSpacing: EditorLineSpacing = .standard,
                                 letterSpacing: EditorLetterSpacing = .normal) -> [NSAttributedString.Key: Any] {
        var attributes = baseAttributes
        let baseParagraph = NSMutableParagraphStyle()
        baseParagraph.lineSpacing = lineSpacing.points
        attributes[.paragraphStyle] = baseParagraph
        if letterSpacing.kern > 0 {
            attributes[.kern] = letterSpacing.kern
        }
        guard let selection else { return attributes }
        let cursor = min(max(0, selection.location), string.length)

        if string.length == 0 {
            if let heading = headingPointSize(for: "", lineIndex: 0, startStyle: startStyle, isQuote: false, isList: false) {
                attributes[.font] = BodyFont.boldSystemFont(ofSize: heading)
                attributes[.paragraphStyle] = headingParagraphStyle(lineIndex: 0, lineSpacing: lineSpacing)
            }
            return attributes
        }

        var lineIndex = 0
        var opening: NSRange?
        var start = 0
        while start < string.length {
            var end = 0, contentsEnd = 0
            string.getLineStart(nil, end: &end, contentsEnd: &contentsEnd, for: NSRange(location: start, length: 0))
            let range = NSRange(location: start, length: contentsEnd - start)
            let currentLineIndex = lineIndex
            lineIndex += 1
            let isTargetLine = cursor < end || (end == string.length && contentsEnd == end && cursor == end)
            let fence = range.length >= 3 && string.compare("```", options: .literal, range: NSRange(location: range.location, length: 3)) == .orderedSame

            if opening != nil || fence {
                let isOpening = opening == nil
                let isClosing = opening != nil && fence
                if isTargetLine {
                    attributes[.font] = blockCodeFont()
                    attributes[.paragraphStyle] = codeBlockParagraphStyle(
                        lineSpacing: lineSpacing,
                        isOpening: isOpening,
                        isClosing: isClosing
                    )
                    return attributes
                }
                if isClosing {
                    opening = nil
                } else if fence {
                    opening = range
                }
                start = end
                continue
            }

            if isTargetLine {
                let line = string.substring(with: range)
                let parsedList = parseListLine(line, indentSpaces: indentSpaces)
                let quote = line.hasPrefix("> ")
                if let heading = headingPointSize(for: line,
                                                  lineIndex: currentLineIndex,
                                                  startStyle: startStyle,
                                                  isQuote: quote,
                                                  isList: parsedList != nil) {
                    attributes[.font] = BodyFont.boldSystemFont(ofSize: heading)
                    attributes[.paragraphStyle] = headingParagraphStyle(lineIndex: currentLineIndex, lineSpacing: lineSpacing)
                }
                if quote {
                    let paragraph = NSMutableParagraphStyle()
                    paragraph.lineSpacing = lineSpacing.points
                    paragraph.firstLineHeadIndent = 0
                    paragraph.headIndent = 0
                    attributes[.paragraphStyle] = paragraph
                    attributes[.foregroundColor] = quoteColor
                } else if let list = parsedList {
                    let paragraph = NSMutableParagraphStyle()
                    paragraph.lineSpacing = lineSpacing.points
                    paragraph.firstLineHeadIndent = 0
                    paragraph.headIndent = 18 + CGFloat(list.depth) * 14
                    attributes[.paragraphStyle] = paragraph
                    if case .checkbox(let checked) = list.kind, checked, cursor >= range.location + list.prefixUTF16 {
                        attributes[.foregroundColor] = quoteColor
                        attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue
                    }
                }
                let localCursor = cursor - range.location
                for match in inlineCode.matches(in: line, range: NSRange(location: 0, length: range.length)) {
                    if localCursor > match.range.location && localCursor < NSMaxRange(match.range) {
                        attributes[.font] = inlineCodeFont()
                        attributes[.baselineOffset] = 0.5
                        break
                    }
                }
                return attributes
            }
            start = end
        }

        // 末尾改行の直後にカーソルがある場合は、閉じていないコードブロック内のみ等幅にする
        if opening != nil {
            attributes[.font] = blockCodeFont()
            attributes[.paragraphStyle] = codeBlockParagraphStyle(
                lineSpacing: lineSpacing,
                isOpening: false,
                isClosing: false
            )
        }
        return attributes
    }

    static func attributedString(for body: Body,
                                 startStyle: NoteStartStyle = .title,
                                 indentSpaces: Int = 2,
                                 lineSpacing: EditorLineSpacing = .standard,
                                 letterSpacing: EditorLetterSpacing = .normal,
                                 linkTarget: (NoteID) -> Body? = { _ in nil },
                                 content: (AttachmentID) -> (data: Data, typeIdentifier: String)?)
        -> NSMutableAttributedString {
        let base = baseAttributes
        let result = NSMutableAttributedString()
        for run in body.runs {
            switch run {
            case .text(let text):
                result.append(NSAttributedString(string: text, attributes: base))
            case .link(let stored, let url):
                // why: 他のメモへのリンクは保存した表示名ではなく現在のタイトルで描画する。保存し直すと解決後の表示名になる
                let text = NoteLink.displayTitle(of: url, storedText: stored, body: linkTarget)
                result.append(linkString(text: text, url: url))
            case .image(let id):
                let image = NSMutableAttributedString(attachment: ImageAttachment(id: id, content: content(id)))
                image.addAttributes(base, range: NSRange(location: 0, length: image.length))
                result.append(image)
            }
        }
        decorate(result, startStyle: startStyle, indentSpaces: indentSpaces, lineSpacing: lineSpacing, letterSpacing: letterSpacing)
        return result
    }

    /// テキストビューの範囲を、`Body` の表示文字の範囲にする。画像は表示文字では長さ 0 だが、
    /// テキストビューでは 1 文字の添付なので、手前にある添付の数だけ引く
    static func displayRange(of range: NSRange, in text: NSAttributedString) -> Range<Int> {
        func attachments(before location: Int) -> Int {
            var count = 0
            text.enumerateAttribute(.attachment, in: NSRange(location: 0, length: location)) { value, found, _ in
                if value != nil { count += found.length }
            }
            return count
        }
        let end = NSMaxRange(range)
        return (range.location - attachments(before: range.location))..<(end - attachments(before: end))
    }

    /// 切り出し先のメモへのリンク。保存する本文では `.link(text:, url:)` になる
    static func noteLink(to id: NoteID, title: String) -> NSAttributedString {
        var attributes = baseAttributes
        attributes[.link] = NoteLink.url(for: id)
        return NSAttributedString(string: title, attributes: attributes)
    }

    /// 本文の `.link(text:url:)` の表示と同じ属性の文字列。表示テキストが URL そのものなら入力した URL として扱う。
    /// 空の表示テキストは `Body.init` の正規化と同じく URL 文字列にする
    static func linkString(text: String, url: URL) -> NSAttributedString {
        let text = text.isEmpty ? url.absoluteString : text
        var attributes = baseAttributes
        attributes[.link] = url
        if URL(string: text)?.absoluteString == url.absoluteString { attributes[detectedLink] = true }
        return NSAttributedString(string: text, attributes: attributes)
    }

    /// 取り込み前の添付は本文に含めない
    static func body(from text: NSAttributedString) -> Body {
        let string = text.string as NSString
        var runs: [Run] = []
        text.enumerateAttributes(in: NSRange(location: 0, length: text.length)) { attributes, range, _ in
            if let attachment = attributes[.attachment] {
                if let image = attachment as? ImageAttachment {
                    runs.append(contentsOf: repeatElement(.image(image.attachmentID), count: range.length))
                }
                return
            }
            let substring = string.substring(with: range).replacingOccurrences(of: "\u{FFFC}", with: "")
            guard let url = url(attributes[.link]) else {
                runs.append(.text(substring))
                return
            }
            if case .link(let previous, url) = runs.last {
                runs[runs.count - 1] = .link(text: previous + substring, url: url)
            } else {
                runs.append(.link(text: substring, url: url))
            }
        }
        return Body(runs)
    }

    /// 書式を本文が保持する属性だけにし、入力した URL をリンクにする。
    /// 全文を処理する。長い本文で入力の遅延が実測で問題になった時点で、編集した段落だけに限定する
    static func normalize(_ text: NSMutableAttributedString,
                          selection: NSRange? = nil,
                          startStyle: NoteStartStyle = .title,
                          indentSpaces: Int = 2,
                          lineSpacing: EditorLineSpacing = .standard,
                          letterSpacing: EditorLetterSpacing = .normal) {
        let full = NSRange(location: 0, length: text.length)
        let base = baseAttributes
        text.enumerateAttributes(in: full) { attributes, range, _ in
            var kept = base
            for key in [NSAttributedString.Key.attachment, .link, detectedLink] { kept[key] = attributes[key] }
            if !NSDictionary(dictionary: attributes).isEqual(to: kept) { text.setAttributes(kept, range: range) }
        }

        decorate(text, selection: selection, startStyle: startStyle, indentSpaces: indentSpaces, lineSpacing: lineSpacing, letterSpacing: letterSpacing)
        var current: [NSRange: URL] = [:]
        text.enumerateAttribute(.link, in: full) { value, range, _ in
            if let url = url(value), text.attribute(detectedLink, at: range.location, effectiveRange: nil) != nil {
                current[range] = url
            }
        }
        var detected: [NSRange: URL] = [:]
        let string = text.string as NSString
        for match in linkDetector.matches(in: text.string, range: full) {
            // 「example.com」のような scheme の無い文字列は、入力した URL として扱わない
            guard var url = match.url, let scheme = url.scheme,
                  string.substring(with: match.range).lowercased().hasPrefix(scheme + ":") else { continue }
            // `~~URL~~` の閉じる記号は URL に使える文字なので、検出した範囲から除く
            var range = match.range
            let before = NSRange(location: string.lineRange(for: range).location, length: range.location - string.lineRange(for: range).location)
            for marker in [InlineStyle.strikethrough.marker, InlineStyle.bold.marker] {
                let closing = string.range(of: marker, range: range)
                if closing.location != NSNotFound, string.range(of: marker, range: before).location != NSNotFound {
                    range.length = closing.location - range.location
                }
            }
            if range != match.range {
                guard let shortened = URL(string: string.substring(with: range)) else { continue }
                url = shortened
            }
            var occupied = false
            text.enumerateAttributes(in: range) { attributes, _, stop in
                if attributes[.attachment] != nil || (attributes[.link] != nil && attributes[detectedLink] == nil) {
                    occupied = true
                    stop.pointee = true
                }
            }
            if !occupied { detected[range] = url }
        }
        // 変化が無いときに属性を書き換えると、入力のたびに再レイアウトが発生する
        guard current != detected else { return }
        for range in current.keys {
            text.removeAttribute(.link, range: range)
            text.removeAttribute(detectedLink, range: range)
        }
        for (range, url) in detected {
            text.addAttributes([.link: url, detectedLink: true], range: range)
        }
    }

    /// 表示中の本文を `restyle` の結果にする。
    /// why: 属性を書いた行は高さが推定値に戻り、カーソルの移動とスクロールの位置が狂うので、変わった行だけに書く
    static func update(_ storage: NSTextStorage, restyle: (NSMutableAttributedString) -> Void) {
        let styled = NSMutableAttributedString(attributedString: storage)
        restyle(styled)
        let full = NSRange(location: 0, length: styled.length)
        // why: storage のフォントは日本語用に置換済みなので、同じ置換をしてから比較する
        styled.fixAttributes(in: full)
        storage.beginEditing()
        let string = styled.string as NSString
        var line = NSRange(location: 0, length: 0)
        while NSMaxRange(line) < full.length {
            line = string.lineRange(for: NSRange(location: NSMaxRange(line), length: 0))
            guard !storage.attributedSubstring(from: line).isEqual(to: styled.attributedSubstring(from: line)) else { continue }
            styled.enumerateAttributes(in: line) { attributes, range, _ in storage.setAttributes(attributes, range: range) }
        }
        storage.endEditing()
    }

    static func selectedLines(in string: NSString, selection: NSRange?) -> NSRange? {
        guard let selection, selection.location <= string.length, selection.length <= string.length - selection.location else { return nil }
        return string.lineRange(for: selection)
    }

    // 記号を削除すると選択位置・リンク・添付がずれるため、元の UTF-16 範囲に表示属性だけを付ける。
    static func decorate(_ text: NSMutableAttributedString,
                         selection: NSRange? = nil,
                         startStyle: NoteStartStyle = .title,
                         indentSpaces: Int = 2,
                         lineSpacing: EditorLineSpacing = .standard,
                         letterSpacing: EditorLetterSpacing = .normal) {
        let full = NSRange(location: 0, length: text.length)
        let baseParagraph = NSMutableParagraphStyle()
        baseParagraph.lineSpacing = lineSpacing.points
        if full.length > 0 {
            var base = baseAttributes
            base[.paragraphStyle] = baseParagraph
            if letterSpacing.kern > 0 {
                base[.kern] = letterSpacing.kern
            }
            text.addAttributes(base, range: full)
            for key: NSAttributedString.Key in [.backgroundColor, .strikethroughStyle, .baselineOffset,
                                                quoteLine, bulletMarker, checkboxMarker, inlineCodeRange, codeBlockLine] {
                text.removeAttribute(key, range: full)
            }
            if letterSpacing.kern == 0 {
                text.removeAttribute(.kern, range: full)
            }
        }
        let source = text.string
        let string = source as NSString
        let blockCodeFont = Self.blockCodeFont()
        let inlineCodeFont = Self.inlineCodeFont()
        let activeLines = selectedLines(in: string, selection: selection)
        func isActive(_ range: NSRange) -> Bool {
            activeLines.map { NSIntersectionRange($0, range).length > 0 } ?? false
        }
        func mark(_ range: NSRange, visible: Bool, font: BodyFont) {
            text.addAttributes([.font: visible ? font : BodyFont.systemFont(ofSize: 0.1),
                                .foregroundColor: visible ? quoteColor : .clear], range: range)
        }
        let normal = BodyFont.preferredFont(forTextStyle: .body)
        var lineIndex = 0
        var opening: NSRange?
        var start = 0
        while start < string.length {
            var end = 0, contentsEnd = 0
            string.getLineStart(nil, end: &end, contentsEnd: &contentsEnd, for: NSRange(location: start, length: 0))
            let range = NSRange(location: start, length: contentsEnd - start)
            let paragraphRange = NSRange(location: start, length: end - start)
            let currentLineIndex = lineIndex
            lineIndex += 1
            start = end
            let line = string.substring(with: range)
            let fence = line.hasPrefix("```")
            if opening != nil || fence {
                let paragraph = codeBlockParagraphStyle(
                    lineSpacing: lineSpacing,
                    isOpening: opening == nil,
                    isClosing: opening != nil && fence
                )
                text.addAttribute(.paragraphStyle, value: paragraph, range: paragraphRange)
                text.addAttributes([.font: blockCodeFont, codeBlockLine: true], range: paragraphRange)
                if let begin = opening, fence {
                    let visible = isActive(NSUnionRange(begin, paragraphRange))
                    mark(begin, visible: visible, font: blockCodeFont)
                    mark(range, visible: visible, font: blockCodeFont)
                    opening = nil
                } else if fence { opening = range }
                continue
            }
            guard !line.trimmingCharacters(in: .whitespaces).isEmpty else { continue }
            let visible = isActive(paragraphRange)
            let parsedList = parseListLine(line, indentSpaces: indentSpaces)
            let quote = line.hasPrefix("> ")
            let heading = headingPointSize(for: line,
                                           lineIndex: currentLineIndex,
                                           startStyle: startStyle,
                                           isQuote: quote,
                                           isList: parsedList != nil)
            if let heading {
                text.addAttribute(.font, value: BodyFont.boldSystemFont(ofSize: heading), range: paragraphRange)
                text.addAttribute(.paragraphStyle,
                                  value: headingParagraphStyle(lineIndex: currentLineIndex, lineSpacing: lineSpacing),
                                  range: paragraphRange)
            }
            if quote {
                // 引用ブロックは左端を通常本文と揃え、ガタガタする文字背景は使わず左外側に縦アクセントバーを描画する
                let paragraph = NSMutableParagraphStyle()
                paragraph.lineSpacing = lineSpacing.points
                paragraph.firstLineHeadIndent = 0
                paragraph.headIndent = 0
                text.addAttribute(.paragraphStyle, value: paragraph, range: range)
                text.addAttributes([.foregroundColor: quoteColor, quoteLine: true], range: range)
            } else if let list = parsedList {
                let paragraph = NSMutableParagraphStyle()
                paragraph.lineSpacing = lineSpacing.points
                paragraph.firstLineHeadIndent = 0
                paragraph.headIndent = 18 + CGFloat(list.depth) * 14
                text.addAttribute(.paragraphStyle, value: paragraph, range: range)
                switch list.kind {
                case .bullet:
                    let markerRange = NSRange(location: range.location + list.indentUTF16, length: 1)
                    if visible {
                        text.addAttribute(.foregroundColor, value: quoteColor, range: markerRange)
                    } else {
                        text.addAttributes([.foregroundColor: BodyFontColor.clear, bulletMarker: list.depth], range: markerRange)
                    }
                case .checkbox(let checked):
                    // "- [ ] " または "- [x] " の 5 文字（"- [ ]"）をボックス描画対象にする
                    let boxRange = NSRange(location: range.location + list.indentUTF16, length: 5)
                    if visible {
                        text.addAttribute(.foregroundColor, value: quoteColor, range: boxRange)
                    } else {
                        text.addAttributes([.foregroundColor: BodyFontColor.clear, checkboxMarker: checked], range: boxRange)
                    }
                    if checked {
                        let contentStart = range.location + list.prefixUTF16
                        let contentLength = NSMaxRange(range) - contentStart
                        if contentLength > 0 {
                            text.addAttributes([
                                .foregroundColor: quoteColor,
                                .strikethroughStyle: NSUnderlineStyle.single.rawValue,
                            ], range: NSRange(location: contentStart, length: contentLength))
                        }
                    }
                case .ordered:
                    let numRange = NSRange(location: range.location + list.indentUTF16, length: list.prefixUTF16 - list.indentUTF16)
                    text.addAttribute(.foregroundColor, value: quoteColor, range: numRange)
                }
            }
            if let prefix = ["### ", "## ", "# ", "> "].first(where: line.hasPrefix) {
                mark(NSRange(location: range.location, length: prefix.utf16.count), visible: visible,
                     font: heading.map { BodyFont.boldSystemFont(ofSize: $0) } ?? normal)
            }
            let codes = inlineCode.matches(in: source, range: range).map(\.range)
            for style in [InlineStyle.bold, .strikethrough] where line.contains(style.marker) {
                for span in style.spans(in: source, range: range, outside: codes) {
                    let inner = style.inner(of: span)
                    if style == .bold {
                        text.addAttribute(.font, value: BodyFont.boldSystemFont(ofSize: heading ?? normal.pointSize), range: inner)
                    } else {
                        text.addAttribute(.strikethroughStyle, value: NSUnderlineStyle.single.rawValue, range: inner)
                    }
                    for marker in [NSRange(location: span.location, length: style.length),
                                   NSRange(location: NSMaxRange(inner), length: style.length)] {
                        mark(marker, visible: visible, font: heading.map { BodyFont.boldSystemFont(ofSize: $0) } ?? normal)
                    }
                }
            }
            for code in codes {
                // 日本語本文とベースラインが揃うよう等幅フォントを 0.88 倍＋わずかに持ち上げ、角丸ピル背景をカスタム描画する
                text.addAttributes([
                    .font: inlineCodeFont,
                    .baselineOffset: 0.5,
                    inlineCodeRange: true,
                ], range: code)
                for index in [code.location, NSMaxRange(code) - 1] {
                    mark(NSRange(location: index, length: 1), visible: visible, font: inlineCodeFont)
                }
            }
        }
        if let begin = opening {
            // 閉じていないフェンスでは、末尾の空行にある挿入点もブロック内。
            let active = activeLines.map { NSMaxRange($0) > begin.location } ?? false
            mark(begin, visible: active, font: blockCodeFont)
        }
    }

    // MARK: - リスト・引用の解析と編集 UX

    enum ListKind: Equatable, Sendable {
        case bullet(Character)
        case checkbox(checked: Bool)
        case ordered(Int)
    }

    struct ParsedListLine: Equatable, Sendable {
        let indent: String
        let indentUTF16: Int
        let depth: Int
        let kind: ListKind
        let prefixUTF16: Int
        let content: String
    }

    static func parseListLine(_ line: String, indentSpaces: Int = 2) -> ParsedListLine? {
        let step = max(1, indentSpaces)
        var idx = line.startIndex
        var spaceCount = 0
        while idx < line.endIndex, line[idx] == " " || line[idx] == "\t" {
            spaceCount += (line[idx] == "\t") ? step : 1
            idx = line.index(after: idx)
        }
        let indent = String(line[..<idx])
        let rest = String(line[idx...])
        let indentUTF16 = indent.utf16.count
        let depth = spaceCount / step

        // チェックリスト: "- [ ] ", "- [x] ", "* [ ] " など
        if rest.count >= 6 {
            let chars = Array(rest.prefix(6))
            if (chars[0] == "-" || chars[0] == "*" || chars[0] == "+"),
               chars[1] == " ", chars[2] == "[",
               (chars[3] == " " || chars[3] == "x" || chars[3] == "X"),
               chars[4] == "]", chars[5] == " " {
                let checked = chars[3] == "x" || chars[3] == "X"
                let content = String(rest.dropFirst(6))
                return ParsedListLine(indent: indent, indentUTF16: indentUTF16, depth: depth,
                                      kind: .checkbox(checked: checked), prefixUTF16: indentUTF16 + 6, content: content)
            }
        }
        // 箇条書き: "- ", "* ", "+ "
        if rest.count >= 2 {
            let first = rest[rest.startIndex]
            let second = rest[rest.index(after: rest.startIndex)]
            if (first == "-" || first == "*" || first == "+") && second == " " {
                let content = String(rest.dropFirst(2))
                return ParsedListLine(indent: indent, indentUTF16: indentUTF16, depth: depth,
                                      kind: .bullet(first), prefixUTF16: indentUTF16 + 2, content: content)
            }
        }
        // 番号付きリスト: "1. "（算術オーバーフローを防ぐため 9 桁以下に制限）
        if let dotIndex = rest.firstIndex(of: ".") {
            let numStr = String(rest[..<dotIndex])
            let afterDot = rest.index(after: dotIndex)
            if !numStr.isEmpty, numStr.count <= 9, numStr.allSatisfy(\.isNumber), let number = Int(numStr),
               afterDot < rest.endIndex, rest[afterDot] == " " {
                let prefixLen = numStr.utf16.count + 2
                let contentStart = rest.index(after: afterDot)
                let content = String(rest[contentStart...])
                return ParsedListLine(indent: indent, indentUTF16: indentUTF16, depth: depth,
                                      kind: .ordered(number), prefixUTF16: indentUTF16 + prefixLen, content: content)
            }
        }
        return nil
    }

    /// Enter キー押下時のリスト・引用の自動継続と空行解除
    static func handleReturn(in string: NSString, selection: NSRange) -> TextEditResult? {
        guard selection.length == 0, selection.location <= string.length else { return nil }
        var lineStart = 0, lineEnd = 0, contentsEnd = 0
        string.getLineStart(&lineStart, end: &lineEnd, contentsEnd: &contentsEnd, for: selection)
        let lineRange = NSRange(location: lineStart, length: contentsEnd - lineStart)
        let line = string.substring(with: lineRange)

        if let list = parseListLine(line) {
            let contentOffset = lineStart + list.prefixUTF16
            // マーカーより前にカーソルがあるときは標準の改行に任せる
            guard selection.location >= contentOffset else { return nil }
            if list.content.trimmingCharacters(in: .whitespaces).isEmpty {
                // 空のリスト行で Enter → リスト記号を消して通常行へ戻す
                return TextEditResult(
                    replacementRange: lineRange,
                    replacementText: "",
                    newSelection: NSRange(location: lineStart, length: 0)
                )
            }
            let nextPrefix: String
            switch list.kind {
            case .bullet(let marker):
                nextPrefix = "\(list.indent)\(marker) "
            case .checkbox:
                nextPrefix = "\(list.indent)- [ ] "
            case .ordered(let number):
                nextPrefix = "\(list.indent)\(number + 1). "
            }
            let insertion = "\n" + nextPrefix
            return TextEditResult(
                replacementRange: selection,
                replacementText: insertion,
                newSelection: NSRange(location: selection.location + insertion.utf16.count, length: 0)
            )
        }

        // 引用行の自動継続・空引用解除
        if line.hasPrefix("> ") {
            guard selection.location >= lineStart + 2 else { return nil }
            let content = String(line.dropFirst(2))
            if content.trimmingCharacters(in: .whitespaces).isEmpty {
                return TextEditResult(
                    replacementRange: lineRange,
                    replacementText: "",
                    newSelection: NSRange(location: lineStart, length: 0)
                )
            }
            let insertion = "\n> "
            return TextEditResult(
                replacementRange: selection,
                replacementText: insertion,
                newSelection: NSRange(location: selection.location + insertion.utf16.count, length: 0)
            )
        }

        return nil
    }

    /// リスト行での Tab / Shift+Tab によるインデント増減
    static func handleTab(in string: NSString, selection: NSRange, shift: Bool, indentSpaces: Int = 2) -> TextEditResult? {
        guard selection.length == 0, selection.location <= string.length else { return nil }
        let step = max(1, indentSpaces)
        let indentUnit = String(repeating: " ", count: step)
        var lineStart = 0, lineEnd = 0, contentsEnd = 0
        string.getLineStart(&lineStart, end: &lineEnd, contentsEnd: &contentsEnd, for: selection)
        let lineRange = NSRange(location: lineStart, length: contentsEnd - lineStart)
        let line = string.substring(with: lineRange)
        guard parseListLine(line, indentSpaces: step) != nil else { return nil }

        if shift {
            if line.hasPrefix("\t") {
                return TextEditResult(
                    replacementRange: NSRange(location: lineStart, length: 1),
                    replacementText: "",
                    newSelection: NSRange(location: max(lineStart, selection.location - 1), length: 0)
                )
            }
            let leadingSpaces = line.prefix(while: { $0 == " " }).count
            if leadingSpaces > 0 {
                let removeCount = min(step, leadingSpaces)
                return TextEditResult(
                    replacementRange: NSRange(location: lineStart, length: removeCount),
                    replacementText: "",
                    newSelection: NSRange(location: max(lineStart, selection.location - removeCount), length: 0)
                )
            }
            return nil
        } else {
            return TextEditResult(
                replacementRange: NSRange(location: lineStart, length: 0),
                replacementText: indentUnit,
                newSelection: NSRange(location: selection.location + step, length: 0)
            )
        }
    }

    /// カーソル位置のチェックボックスをトグルする（クリック操作用）
    static func toggleCheckbox(at characterIndex: Int, in string: NSString) -> TextEditResult? {
        guard characterIndex >= 0, characterIndex < string.length else { return nil }
        var lineStart = 0, lineEnd = 0, contentsEnd = 0
        string.getLineStart(&lineStart, end: &lineEnd, contentsEnd: &contentsEnd, for: NSRange(location: characterIndex, length: 0))
        let line = string.substring(with: NSRange(location: lineStart, length: contentsEnd - lineStart))
        guard let list = parseListLine(line), case .checkbox(let checked) = list.kind else { return nil }
        let checkCharLocation = lineStart + list.indentUTF16 + 3
        guard checkCharLocation < string.length else { return nil }
        let replacement = checked ? " " : "x"
        return TextEditResult(
            replacementRange: NSRange(location: checkCharLocation, length: 1),
            replacementText: replacement,
            newSelection: NSRange(location: lineStart + list.prefixUTF16, length: 0)
        )
    }

    // MARK: - 選択範囲の書式

    enum InlineStyle: Sendable {
        case bold, strikethrough, code

        var marker: String {
            switch self {
            case .bold: "**"
            case .strikethrough: "~~"
            case .code: "`"
            }
        }

        var length: Int { marker.utf16.count }

        fileprivate func spans(in string: String, range: NSRange, outside codes: [NSRange]) -> [NSRange] {
            let pattern = switch self {
            case .bold: BodyText.bold
            case .strikethrough: BodyText.strikethrough
            case .code: BodyText.inlineCode
            }
            return pattern.matches(in: string, range: range).map(\.range).filter { span in
                // 記号がコードの中にあるものは、書式ではなくコードの文字
                !codes.contains { NSLocationInRange(span.location, $0) || NSLocationInRange(NSMaxRange(span) - 1, $0) }
            }
        }

        fileprivate func inner(of span: NSRange) -> NSRange {
            NSRange(location: span.location + length, length: span.length - 2 * length)
        }
    }

    /// 選択範囲に太字・取り消し線・コードを付ける。全体に付いているときは外す。
    /// 書式は行をまたげないので、行頭の記号を除いた行ごとに付ける。選択が無いときは、カーソルの前後に記号を入れる
    static func toggleInlineStyle(_ style: InlineStyle, in string: NSString, selection: NSRange) -> TextEditResult {
        let marker = style.marker, length = style.length
        var styled: [NSRange] = []
        var plain: [(segment: NSRange, spans: [NSRange])] = []
        for line in lines(in: string, selection: selection) {
            let content = string.substring(with: line)
            let prefix = knownPrefixUTF16Length(in: content)
            let target = NSRange(location: line.location + prefix, length: line.length - prefix)
            let segment = trimmed(selection.length == 0 ? selection : NSIntersectionRange(selection, target), in: string)
            guard segment.length > 0 || selection.length == 0 else { continue }
            let codes = style == .code ? [] : inlineCode.matches(in: string as String, range: line).map(\.range)
            let spans = style.spans(in: string as String, range: line, outside: codes)
            if let span = spans.first(where: { $0.location <= segment.location && NSMaxRange(segment) <= NSMaxRange($0) }) {
                styled.append(span)
            } else {
                plain.append((segment, spans.filter { NSIntersectionRange($0, segment).length > 0 }))
            }
        }
        if selection.length == 0, let caret = plain.first?.segment {
            // 続けて 2 回押したときは、入れた記号の組を取り除く
            let pair = NSRange(location: caret.location - length, length: 2 * length)
            if pair.location >= 0, NSMaxRange(pair) <= string.length, string.substring(with: pair) == marker + marker {
                return TextEditResult(replacementRange: pair, replacementText: "", newSelection: NSRange(location: pair.location, length: 0))
            }
            return TextEditResult(replacementRange: caret, replacementText: marker + marker,
                                  newSelection: NSRange(location: caret.location + length, length: 0))
        }
        var patches: [TextPatch] = []
        if plain.isEmpty {
            for span in styled {
                patches.append(TextPatch(range: NSRange(location: span.location, length: length), text: ""))
                patches.append(TextPatch(range: NSRange(location: NSMaxRange(span) - length, length: length), text: ""))
            }
        }
        for (segment, spans) in plain {
            // 一部に付いているときは、その記号を外側へ広げる。端がそろう記号はそのまま使う
            let whole = spans.reduce(segment, NSUnionRange)
            if !spans.contains(where: { $0.location == whole.location }) {
                patches.append(TextPatch(range: NSRange(location: whole.location, length: 0), text: marker))
            }
            if !spans.contains(where: { NSMaxRange($0) == NSMaxRange(whole) }) {
                patches.append(TextPatch(range: NSRange(location: NSMaxRange(whole), length: 0), text: marker))
            }
            for span in spans {
                if span.location != whole.location {
                    patches.append(TextPatch(range: NSRange(location: span.location, length: length), text: ""))
                }
                if NSMaxRange(span) != NSMaxRange(whole) {
                    patches.append(TextPatch(range: NSRange(location: NSMaxRange(span) - length, length: length), text: ""))
                }
            }
        }
        return TextEditResult(patches: patches, newSelection: shifted(selection, by: patches))
    }

    /// 選択した各行の行頭に `prefix` を付ける。すべての行に付いているときは `removal` にする。
    /// 番号付きリストは上から 1 ずつ増やす
    static func toggleLinePrefix(_ prefix: String, removal: String = "", in string: NSString, selection: NSRange) -> TextEditResult {
        let target = parseListLine(prefix)?.kind
        func matches(_ line: String) -> Bool {
            switch (target, parseListLine(line)?.kind) {
            case (nil, _): line.hasPrefix(prefix)
            case (.bullet, .bullet), (.ordered, .ordered): true
            // 完了の切替だけは、未完了の行を対象にする
            case (.checkbox(let checked), .checkbox(let current)): !checked || current
            default: false
            }
        }
        let all = lines(in: string, selection: selection)
        let filled = all.filter { !string.substring(with: $0).trimmingCharacters(in: .whitespaces).isEmpty }
        let lines = filled.isEmpty ? Array(all.prefix(1)) : filled
        let removes = lines.allSatisfy { matches(string.substring(with: $0)) }
        var patches: [TextPatch] = []
        for (index, line) in lines.enumerated() {
            let content = string.substring(with: line)
            let isOrdered = if case .ordered = target { true } else { false }
            guard removes || isOrdered || !matches(content) else { continue }
            // リストのインデントは、リストの種類を変えても残す
            let indent = target == nil ? 0 : parseListLine(content)?.indentUTF16 ?? 0
            let existing = NSRange(location: line.location + indent, length: knownPrefixUTF16Length(in: content) - indent)
            let text = removes ? removal : (isOrdered ? "\(index + 1). " : prefix)
            if string.substring(with: existing) != text { patches.append(TextPatch(range: existing, text: text)) }
        }
        return TextEditResult(patches: patches, newSelection: shifted(selection, by: patches))
    }

    /// 選択範囲にかかる行。行末の改行は含まない
    private static func lines(in string: NSString, selection: NSRange) -> [NSRange] {
        var lines: [NSRange] = []
        var location = selection.location
        repeat {
            var start = 0, end = 0, contentsEnd = 0
            string.getLineStart(&start, end: &end, contentsEnd: &contentsEnd, for: NSRange(location: location, length: 0))
            lines.append(NSRange(location: start, length: contentsEnd - start))
            guard end > location else { break }
            location = end
        } while location < NSMaxRange(selection)
        return lines
    }

    private static func trimmed(_ range: NSRange, in string: NSString) -> NSRange {
        let blank = CharacterSet.whitespaces
        var start = range.location, end = NSMaxRange(range)
        func isBlank(_ index: Int) -> Bool { Unicode.Scalar(string.character(at: index)).map(blank.contains) ?? false }
        while start < end, isBlank(start) { start += 1 }
        while end > start, isBlank(end - 1) { end -= 1 }
        return NSRange(location: start, length: end - start)
    }

    /// 置換の後も同じ文字を選択する。範囲の端に付けた記号は選択に含めない
    private static func shifted(_ selection: NSRange, by patches: [TextPatch]) -> NSRange {
        func shift(_ position: Int, _ patches: [TextPatch]) -> Int {
            patches.reduce(position) { $0 + $1.text.utf16.count - min($1.range.length, position - $1.range.location) }
        }
        let start = shift(selection.location, patches.filter { $0.range.location <= selection.location })
        guard selection.length > 0 else { return NSRange(location: start, length: 0) }
        let end = shift(NSMaxRange(selection), patches.filter { $0.range.location < NSMaxRange(selection) })
        return NSRange(location: start, length: max(0, end - start))
    }

    // MARK: - クイックコマンド（; トリガー）

    /// カーソル直前のトリガー（例: ";h1"）を検出する。行頭または空白直後のトリガーのみ反応する。
    static func activeQuickCommandQuery(in string: NSString,
                                        selection: NSRange,
                                        trigger: String) -> (triggerRange: NSRange, query: String)? {
        guard selection.length == 0, selection.location <= string.length, trigger.count == 1 else { return nil }
        var lineStart = 0, lineEnd = 0, contentsEnd = 0
        string.getLineStart(&lineStart, end: &lineEnd, contentsEnd: &contentsEnd, for: selection)
        let prefixRange = NSRange(location: lineStart, length: selection.location - lineStart)
        let beforeCursor = string.substring(with: prefixRange)
        guard let triggerChar = trigger.first else { return nil }

        // 末尾から空白に当たるまで遡ってトリガー文字を探す
        var idx = beforeCursor.endIndex
        while idx > beforeCursor.startIndex {
            let prev = beforeCursor.index(before: idx)
            let ch = beforeCursor[prev]
            if ch.isWhitespace { return nil }
            if ch == triggerChar {
                let validBoundary = prev == beforeCursor.startIndex || beforeCursor[beforeCursor.index(before: prev)].isWhitespace
                guard validBoundary else { return nil }
                let query = String(beforeCursor[idx...])
                let triggerUTF16Start = lineStart + String(beforeCursor[..<prev]).utf16.count
                let triggerRange = NSRange(location: triggerUTF16Start, length: selection.location - triggerUTF16Start)
                return (triggerRange, query)
            }
            idx = prev
        }
        return nil
    }

    /// テキスト変更を伴うクイックコマンド（挿入・行頭書式・完了切替）の編集結果を計算する。
    /// メタデータ系コマンド（ラベル・ピン）はトリガー文字列の削除のみ返す。
    static func applyQuickCommand(_ command: QuickCommand,
                                  in string: NSString,
                                  triggerRange: NSRange) -> TextEditResult {
        switch command.action {
        case .insertText(let inserted):
            let cursorOffset: Int
            if inserted == "```\n\n```" {
                cursorOffset = 4 // 中央の空行へ
            } else {
                cursorOffset = inserted.utf16.count
            }
            return TextEditResult(
                replacementRange: triggerRange,
                replacementText: inserted,
                newSelection: NSRange(location: triggerRange.location + cursorOffset, length: 0)
            )
        case .linePrefix(let prefix):
            // 行内の画像添付やリンク属性を壊さないよう、トリガー削除と行頭プレフィックス置換を最小範囲のパッチに分ける
            var lineStart = 0, lineEnd = 0, contentsEnd = 0
            string.getLineStart(&lineStart, end: &lineEnd, contentsEnd: &contentsEnd, for: NSRange(location: triggerRange.location, length: 0))
            let lineRange = NSRange(location: lineStart, length: contentsEnd - lineStart)
            let line = string.substring(with: lineRange)
            let existingPrefixLen = knownPrefixUTF16Length(in: line)
            let prefixRange = NSRange(location: lineStart, length: existingPrefixLen)

            var patches: [TextPatch] = []
            if triggerRange.location >= NSMaxRange(prefixRange) {
                if triggerRange.length > 0 {
                    patches.append(TextPatch(range: triggerRange, text: ""))
                }
                patches.append(TextPatch(range: prefixRange, text: prefix))
                let deltaBeforeTrigger = prefix.utf16.count - existingPrefixLen
                let newCursor = max(lineStart, triggerRange.location + deltaBeforeTrigger)
                return TextEditResult(patches: patches, newSelection: NSRange(location: newCursor, length: 0))
            } else {
                let union = NSUnionRange(prefixRange, triggerRange)
                patches.append(TextPatch(range: union, text: prefix))
                return TextEditResult(patches: patches, newSelection: NSRange(location: lineStart + prefix.utf16.count, length: 0))
            }
        case .toggleDone:
            var lineStart = 0, lineEnd = 0, contentsEnd = 0
            string.getLineStart(&lineStart, end: &lineEnd, contentsEnd: &contentsEnd, for: NSRange(location: triggerRange.location, length: 0))
            let lineRange = NSRange(location: lineStart, length: contentsEnd - lineStart)
            let line = string.substring(with: lineRange)

            let prefixRange: NSRange
            let newPrefix: String
            if let list = parseListLine(line), case .checkbox(let checked) = list.kind {
                prefixRange = NSRange(location: lineStart + list.indentUTF16 + 3, length: 1)
                newPrefix = checked ? " " : "x"
            } else {
                let existingLen = knownPrefixUTF16Length(in: line)
                prefixRange = NSRange(location: lineStart, length: existingLen)
                newPrefix = "- [x] "
            }

            var patches: [TextPatch] = []
            if triggerRange.location >= NSMaxRange(prefixRange) {
                if triggerRange.length > 0 {
                    patches.append(TextPatch(range: triggerRange, text: ""))
                }
                patches.append(TextPatch(range: prefixRange, text: newPrefix))
                let delta = newPrefix.utf16.count - prefixRange.length
                let newCursor = max(lineStart, triggerRange.location + delta)
                return TextEditResult(patches: patches, newSelection: NSRange(location: newCursor, length: 0))
            } else {
                let union = NSUnionRange(prefixRange, triggerRange)
                patches.append(TextPatch(range: union, text: newPrefix))
                return TextEditResult(patches: patches, newSelection: NSRange(location: union.location + newPrefix.utf16.count, length: 0))
            }
        case .setLabel, .clearLabel, .togglePin, .extractSelection:
            return TextEditResult(
                replacementRange: triggerRange,
                replacementText: "",
                newSelection: NSRange(location: triggerRange.location, length: 0)
            )
        }
    }

    private static func knownPrefixUTF16Length(in line: String) -> Int {
        for prefix in ["### ", "## ", "# ", "> "] {
            if line.hasPrefix(prefix) { return prefix.utf16.count }
        }
        if let list = parseListLine(line) {
            return list.prefixUTF16
        }
        return 0
    }

    /// 添付がある場合は OS のリッチ貼り付けを使い、normalize で画像以外の書式を除去する。
    static func prefersPlainPaste(types: [String], html: String?) -> Bool {
        !types.compactMap(UTType.init).contains { $0.conforms(to: .image) || $0.conforms(to: .rtfd) || $0.conforms(to: .flatRTFD) }
            && html?.range(of: "<(img|picture|object|svg)\\b", options: [.regularExpression, .caseInsensitive]) == nil
    }

    private static let inlineCode = try! NSRegularExpression(pattern: "`[^`]+`")
    private static let bold = try! NSRegularExpression(pattern: #"\*\*(?=[^\s*])(.+?)(?<=\S)\*\*"#)
    private static let strikethrough = try! NSRegularExpression(pattern: #"~~(?=[^\s~])(.+?)(?<=\S)~~"#)

    // why: 貼り付けとドラッグの経路は OS と元のアプリで異なるので、OS の text view が挿入した添付から内容を取り出して取り込む
    static func importable(_ attachment: NSTextAttachment) -> (data: Data, typeIdentifier: String)? {
        let wrapper = attachment.fileWrapper?.isRegularFile == true ? attachment.fileWrapper : nil
        let filename = wrapper?.preferredFilename ?? wrapper?.filename
        if let data = attachment.contents ?? wrapper?.regularFileContents,
           let type = attachment.fileType.flatMap(UTType.init)
            ?? filename.flatMap({ UTType(filenameExtension: ($0 as NSString).pathExtension) }),
           type.conforms(to: .image) {
            return (data, type.identifier)
        }
        if let image = attachment.image, let data = pngData(image) {
            return (data, UTType.png.identifier)
        }
        return nil
    }

    private static let linkDetector = try! NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)

    private static func url(_ value: Any?) -> URL? {
        switch value {
        case let url as URL: url
        case let string as String: URL(string: string)
        default: nil
        }
    }

    private static func pngData(_ image: PlatformImage) -> Data? {
        #if os(macOS)
        image.tiffRepresentation.flatMap(NSBitmapImageRep.init(data:))?.representation(using: .png, properties: [:])
        #else
        image.pngData()
        #endif
    }
}
