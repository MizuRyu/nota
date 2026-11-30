import Foundation
import NotaModel
import UniformTypeIdentifiers
#if os(macOS)
import AppKit
typealias PlatformImage = NSImage
private typealias BodyFont = NSFont
private let quoteColor = NSColor.secondaryLabelColor
private let codeBackground = NSColor.quaternaryLabelColor
#else
import UIKit
typealias PlatformImage = UIImage
private typealias BodyFont = UIFont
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
        picture = content.flatMap { PlatformImage(data: $0.data) }
        super.init(data: content?.data, ofType: content?.typeIdentifier)
    }

    required init?(coder: NSCoder) { nil }

    // 貼り付けは別の端末や別のストアから届く場合があり、ID の添付が手元にあるとは限らない。
    // 複製は ID を持たない添付として受け取り、内容から取り込み直す。ID は内容のハッシュなので同じ画像は同じ ID になる
    override var classForCoder: AnyClass { NSTextAttachment.self }

    override func image(for bounds: CGRect, attributes: [NSAttributedString.Key: Any], location: any NSTextLocation,
                        textContainer: NSTextContainer?) -> PlatformImage? {
        picture
    }

    override func attachmentBounds(for attributes: [NSAttributedString.Key: Any], location: any NSTextLocation,
                                   textContainer: NSTextContainer?, proposedLineFragment: CGRect,
                                   position: CGPoint) -> CGRect {
        guard let size = picture?.size, size.width > 0 else {
            return super.attachmentBounds(for: attributes, location: location, textContainer: textContainer,
                                          proposedLineFragment: proposedLineFragment, position: position)
        }
        let available = proposedLineFragment.width - 2 * (textContainer?.lineFragmentPadding ?? 0)
        let width = min(size.width, max(available, 1))
        return CGRect(x: 0, y: 0, width: width, height: size.height * width / size.width)
    }
}

enum BodyText {
    /// 入力から検出したリンクの印。印のあるリンクは、編集のたびに文字から求め直す。印の無いリンクは表示文字列を持つ
    static let detectedLink = NSAttributedString.Key("NotaDetectedLink")

    static var baseAttributes: [NSAttributedString.Key: Any] {
        #if os(macOS)
        [.font: NSFont.preferredFont(forTextStyle: .body), .foregroundColor: NSColor.textColor]
        #else
        [.font: UIFont.preferredFont(forTextStyle: .body), .foregroundColor: UIColor.label]
        #endif
    }

    static func attributedString(for body: Body,
                                 content: (AttachmentID) -> (data: Data, typeIdentifier: String)?)
        -> NSMutableAttributedString {
        let base = baseAttributes
        let result = NSMutableAttributedString()
        for run in body.runs {
            switch run {
            case .text(let text):
                result.append(NSAttributedString(string: text, attributes: base))
            case .link(let text, let url):
                var attributes = base
                attributes[.link] = url
                if URL(string: text)?.absoluteString == url.absoluteString { attributes[detectedLink] = true }
                result.append(NSAttributedString(string: text, attributes: attributes))
            case .image(let id):
                let image = NSMutableAttributedString(attachment: ImageAttachment(id: id, content: content(id)))
                image.addAttributes(base, range: NSRange(location: 0, length: image.length))
                result.append(image)
            }
        }
        decorate(result)
        return result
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
    static func normalize(_ text: NSMutableAttributedString, selection: NSRange? = nil) {
        let full = NSRange(location: 0, length: text.length)
        let base = baseAttributes
        text.enumerateAttributes(in: full) { attributes, range, _ in
            var kept = base
            for key in [NSAttributedString.Key.attachment, .link, detectedLink] { kept[key] = attributes[key] }
            if !NSDictionary(dictionary: attributes).isEqual(to: kept) { text.setAttributes(kept, range: range) }
        }

        decorate(text, selection: selection)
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
            guard let url = match.url, let scheme = url.scheme,
                  string.substring(with: match.range).lowercased().hasPrefix(scheme + ":") else { continue }
            var occupied = false
            text.enumerateAttributes(in: match.range) { attributes, _, stop in
                if attributes[.attachment] != nil || (attributes[.link] != nil && attributes[detectedLink] == nil) {
                    occupied = true
                    stop.pointee = true
                }
            }
            if !occupied { detected[match.range] = url }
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

    static func selectedLines(in string: NSString, selection: NSRange?) -> NSRange? {
        guard let selection, selection.location <= string.length, selection.length <= string.length - selection.location else { return nil }
        return string.lineRange(for: selection)
    }

    // 記号を削除すると選択位置・リンク・添付がずれるため、元の UTF-16 範囲に表示属性だけを付ける。
    static func decorate(_ text: NSMutableAttributedString, selection: NSRange? = nil) {
        let source = text.string
        let string = source as NSString
        let size = BodyFont.preferredFont(forTextStyle: .body).pointSize
        let code: [NSAttributedString.Key: Any] = [
            .font: BodyFont.monospacedSystemFont(ofSize: size, weight: .regular), .backgroundColor: codeBackground,
        ]
        let activeLines = selectedLines(in: string, selection: selection)
        func isActive(_ range: NSRange) -> Bool {
            activeLines.map { NSIntersectionRange($0, range).length > 0 } ?? false
        }
        func mark(_ range: NSRange, visible: Bool, font: BodyFont) {
            text.addAttributes([.font: visible ? font : BodyFont.systemFont(ofSize: 0.1),
                                .foregroundColor: visible ? quoteColor : .clear], range: range)
        }
        let normal = BodyFont.preferredFont(forTextStyle: .body)
        let mono = BodyFont.monospacedSystemFont(ofSize: size, weight: .regular)
        var first = true
        var opening: NSRange?
        var start = 0
        while start < string.length {
            var end = 0, contentsEnd = 0
            string.getLineStart(nil, end: &end, contentsEnd: &contentsEnd, for: NSRange(location: start, length: 0))
            let range = NSRange(location: start, length: contentsEnd - start)
            let paragraphRange = NSRange(location: start, length: end - start)
            start = end
            let line = string.substring(with: range)
            let fence = line.hasPrefix("```")
            if opening != nil || fence {
                let paragraph = NSMutableParagraphStyle()
                paragraph.firstLineHeadIndent = 14
                paragraph.headIndent = 14
                paragraph.tailIndent = -14
                if opening == nil { paragraph.paragraphSpacingBefore = 8 }
                if opening != nil && fence { paragraph.paragraphSpacing = 8 }
                text.addAttribute(.paragraphStyle, value: paragraph, range: paragraphRange)
                text.addAttributes(code, range: paragraphRange)
                if let begin = opening, fence {
                    let visible = isActive(NSUnionRange(begin, paragraphRange))
                    mark(begin, visible: visible, font: mono)
                    mark(range, visible: visible, font: mono)
                    opening = nil
                } else if fence { opening = range }
                first = false
                continue
            }
            guard !line.trimmingCharacters(in: .whitespaces).isEmpty else { continue }
            let heading: CGFloat? = first || line.hasPrefix("# ") ? 22
                : line.hasPrefix("## ") ? 20 : line.hasPrefix("### ") ? 18 : nil
            first = false
            if let heading { text.addAttribute(.font, value: BodyFont.boldSystemFont(ofSize: heading), range: range) }
            let quote = line.hasPrefix("> ")
            let visible = isActive(paragraphRange)
            if quote || line.hasPrefix("- ") || line.hasPrefix("* ") {
                let paragraph = NSMutableParagraphStyle()
                paragraph.firstLineHeadIndent = 12
                paragraph.headIndent = quote ? 12 : 26
                text.addAttribute(.paragraphStyle, value: paragraph, range: range)
                if quote {
                    text.addAttributes([.foregroundColor: quoteColor, .backgroundColor: codeBackground], range: range)
                }
            }
            if let prefix = ["### ", "## ", "# ", "> "].first(where: line.hasPrefix) {
                mark(NSRange(location: range.location, length: prefix.utf16.count), visible: visible,
                     font: heading.map { BodyFont.boldSystemFont(ofSize: $0) } ?? normal)
            }
            for match in inlineCode.matches(in: source, range: range) {
                text.addAttributes(code, range: match.range)
                for index in [match.range.location, NSMaxRange(match.range) - 1] {
                    mark(NSRange(location: index, length: 1), visible: visible, font: mono)
                }
            }
        }
        if let begin = opening {
            // 閉じていないフェンスでは、末尾の空行にある挿入点もブロック内。
            let active = activeLines.map { NSMaxRange($0) > begin.location } ?? false
            mark(begin, visible: active, font: mono)
        }
    }

    /// 添付がある場合は OS のリッチ貼り付けを使い、normalize で画像以外の書式を除去する。
    static func prefersPlainPaste(types: [String], html: String?) -> Bool {
        !types.compactMap(UTType.init).contains { $0.conforms(to: .image) || $0.conforms(to: .rtfd) || $0.conforms(to: .flatRTFD) }
            && html?.range(of: "<(img|picture|object|svg)\\b", options: [.regularExpression, .caseInsensitive]) == nil
    }

    private static let inlineCode = try! NSRegularExpression(pattern: "`[^`]+`")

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
