import Foundation

/// `Body.extract(range:)` の結果
public struct Extraction: Equatable, Sendable {
    public let rest: Body
    public let extracted: Body
    /// 切り出した部分があった位置。`rest` の表示文字の UTF-16 オフセットで、リンク run を置く位置になる
    public let insertionOffset: Int
}

extension Body {
    /// 表示文字の UTF-16 での長さ。画像は 0、リンクは表示名の長さ
    public var displayLength: Int {
        runs.reduce(0) { $0 + $1.displayLength }
    }

    /// 表示文字の UTF-16 の範囲を切り出す。範囲は本文の長さに収める。
    /// 範囲の始点にある画像は切り出し側、終点にある画像は残す側に入る。
    /// リンクは原子的なので、範囲と重なる時は全体を切り出し、`insertionOffset` はそのリンクの始点まで下がる。
    /// 文字の途中（サロゲートペアの内側）の端は、その手前に丸める。
    /// 残す側にリンクを置く責務は持たない。呼び出し側が `inserting(_:atOffset:)` で置く
    public func extract(range: Range<Int>) -> Extraction {
        let lower = max(0, min(range.lowerBound, displayLength))
        let upper = max(lower, min(range.upperBound, displayLength))
        var rest: [Run] = []
        var extracted: [Run] = []
        var restLength = 0
        var insertion: Int?
        var position = 0

        func take(_ run: Run) {
            if insertion == nil { insertion = restLength }
            extracted.append(run)
        }
        func keep(_ run: Run) {
            rest.append(run)
            restLength += run.displayLength
        }

        for run in runs {
            let length = run.displayLength
            defer { position += length }
            switch run {
            case .image:
                if lower <= position, position < upper { take(run) } else { keep(run) }
            case .link:
                if position < upper, position + length > lower { take(run) } else { keep(run) }
            case .text(let text):
                let start = max(lower - position, 0), end = min(upper - position, length)
                guard start < end else { keep(run); continue }
                let units = text.utf16
                let head = Self.scalarBoundary(text, offset: start), tail = Self.scalarBoundary(text, offset: end)
                if head > 0 { keep(.text(String(units.prefix(head))!)) }
                take(.text(String(units[units.index(units.startIndex, offsetBy: head)..<units.index(units.startIndex, offsetBy: tail)])!))
                if tail < length { keep(.text(String(units.dropFirst(tail))!)) }
            }
        }
        let restBody = Body(rest)
        return Extraction(rest: restBody, extracted: Body(extracted), insertionOffset: insertion ?? restBody.displayLength)
    }

    /// 範囲が空白と改行だけで、画像もリンクも含まない。切り出しを拒否する判定に使う
    public func isBlank(range: Range<Int>) -> Bool {
        extract(range: range).extracted.runs.allSatisfy { run in
            if case .text(let text) = run { text.allSatisfy(\.isWhitespace) } else { false }
        }
    }

    /// 表示文字の UTF-16 オフセットに run を挿入する。テキストの途中なら分割し、リンクの内側は指定できないので手前に置く
    public func inserting(_ run: Run, atOffset offset: Int) -> Body {
        let target = max(0, min(offset, displayLength))
        var result: [Run] = []
        var position = 0
        var done = false
        for existing in runs {
            let length = existing.displayLength
            if !done, position + length > target || position == target {
                if case .text(let text) = existing, position < target {
                    let cut = Self.scalarBoundary(text, offset: target - position)
                    result.append(.text(String(text.utf16.prefix(cut))!))
                    result.append(run)
                    result.append(.text(String(text.utf16.dropFirst(cut))!))
                } else {
                    result.append(run)
                    result.append(existing)
                }
                done = true
            } else {
                result.append(existing)
            }
            position += length
        }
        if !done { result.append(run) }
        return Body(result)
    }

    /// UTF-16 のオフセットがサロゲートペアの内側なら、その手前に丸める
    private static func scalarBoundary(_ text: String, offset: Int) -> Int {
        var offset = offset
        let units = text.utf16
        while offset > 0, String(units.prefix(offset)) == nil { offset -= 1 }
        return offset
    }
}

extension Run {
    var displayLength: Int {
        switch self {
        case .text(let text), .link(let text, _): text.utf16.count
        case .image: 0
        }
    }
}
