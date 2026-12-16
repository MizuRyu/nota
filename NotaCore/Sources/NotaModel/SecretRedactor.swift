import Foundation

/// 秘密（API キー・秘密鍵・パスワード類・カード番号）の検出と伏せ字化。
/// 書き出しは `redact`、書き戻しは `restore` を使う。どちらも同じ規則に基づき、結果は入力だけで決まる。
///
/// 既知形式の規則は gitleaks（MIT）の規則集の接頭辞と形を参考に、誤検出を減らす方向で手書きしたもの。
public enum SecretRedactor {
    public struct RestoreResult: Equatable, Sendable {
        /// 戻せた伏せ字を元の値に置き換えた本文。`secrets` に無い番号の伏せ字はそのまま残る
        public let text: String
        /// `secrets` に対応する値が無かった伏せ字の番号（出現順、重複なし）
        public let missing: [Int]
    }

    public static func placeholder(_ index: Int) -> String { "⟦secret:\(index)⟧" }

    /// 検出した秘密を出現順に `⟦secret:1⟧`… へ置き換える。N 番目の元の値は `secrets[N-1]`
    public static func redact(_ text: String) -> (text: String, secrets: [String]) {
        let ns = text as NSString
        let spans = mergedSpans(in: text).sorted { $0.location < $1.location }
        var out = ""
        var secrets: [String] = []
        var cursor = 0
        for span in spans {
            out += ns.substring(with: NSRange(location: cursor, length: span.location - cursor))
            secrets.append(ns.substring(with: span))
            out += placeholder(secrets.count)
            cursor = span.location + span.length
        }
        out += ns.substring(from: cursor)
        return (out, secrets)
    }

    public static func containsPlaceholder(_ text: String) -> Bool {
        placeholderRegex.firstMatch(in: text, range: NSRange(location: 0, length: (text as NSString).length)) != nil
    }

    public static func restore(_ text: String, secrets: [String]) -> RestoreResult {
        let ns = text as NSString
        var out = ""
        var missing: [Int] = []
        var cursor = 0
        for match in placeholderRegex.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            out += ns.substring(with: NSRange(location: cursor, length: match.range.location - cursor))
            let number = Int(ns.substring(with: match.range(at: 1)))
            if let number, number >= 1, number <= secrets.count {
                out += secrets[number - 1]
            } else {
                out += ns.substring(with: match.range)
                if let number, !missing.contains(number) { missing.append(number) }
            }
            cursor = match.range.location + match.range.length
        }
        out += ns.substring(from: cursor)
        return RestoreResult(text: out, missing: missing)
    }

    // MARK: - 検出

    private static let placeholderRegex = try! NSRegularExpression(pattern: "⟦secret:([0-9]{1,9})⟧")

    private static let knownPatterns: [NSRegularExpression] = [
        "-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?-----END [A-Z ]*PRIVATE KEY-----",
        "\\bgh[pousr]_[A-Za-z0-9]{36,}",
        "\\bgithub_pat_[A-Za-z0-9_]{22,}",
        "\\bglpat-[A-Za-z0-9_-]{20,}",
        "\\b(?:AKIA|ASIA)[A-Z0-9]{16}\\b",
        "\\bxox[abprs]-[A-Za-z0-9-]{10,}",
        "\\b[spr]k_(?:live|test)_[A-Za-z0-9]{16,}",
        "\\bsk-ant-[A-Za-z0-9_-]{20,}",
        "\\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}",
        "\\bAIza[0-9A-Za-z_-]{35}",
    ].map { try! NSRegularExpression(pattern: $0) }

    /// 見出し語（後ろに識別子の続きを許す: `client_secret`）＋ 区切り ＋ 値。値は第 1 グループ
    private static let keywordPattern = try! NSRegularExpression(
        pattern: "(?:token|secret|password|passwd|api[_-]?key|apikey|パスワード)[A-Za-z0-9_]*[\"']?(?:\\s*[:=]\\s*|\\s+)[\"']?([^\\s\"'`,;]{8,})",
        options: .caseInsensitive)

    private static let cardPattern = try! NSRegularExpression(
        pattern: "(?<![A-Za-z0-9-])(?:[0-9][ -]?){12,18}[0-9](?![A-Za-z0-9-])")

    private static let uuidPattern = try! NSRegularExpression(
        pattern: "^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$")

    private static func mergedSpans(in text: String) -> [NSRange] {
        let ns = text as NSString
        let all = NSRange(location: 0, length: ns.length)
        var found: [NSRange] = []
        for regex in knownPatterns {
            found += regex.matches(in: text, range: all).map(\.range)
        }
        for match in keywordPattern.matches(in: text, range: all) {
            let value = match.range(at: 1)
            if isHighEntropyValue(ns.substring(with: value)) { found.append(value) }
        }
        for match in cardPattern.matches(in: text, range: all) {
            let digits = ns.substring(with: match.range).filter(\.isNumber)
            if (13...19).contains(digits.count), passesLuhn(digits) { found.append(match.range) }
        }
        // 重なりは先頭が早い方、同じなら長い方に寄せて 1 つにする
        found.sort { ($0.location, -$0.length) < ($1.location, -$1.length) }
        var merged: [NSRange] = []
        for range in found {
            if let last = merged.last, range.location < last.location + last.length {
                let end = max(last.location + last.length, range.location + range.length)
                merged[merged.count - 1] = NSRange(location: last.location, length: end - last.location)
            } else {
                merged.append(range)
            }
        }
        return merged
    }

    private static func isHighEntropyValue(_ value: String) -> Bool {
        let range = NSRange(location: 0, length: (value as NSString).length)
        if uuidPattern.firstMatch(in: value, range: range) != nil { return false }
        if value.contains("://") || containsPlaceholder(value) { return false }
        guard value.contains(where: \.isLetter), value.contains(where: \.isNumber) else { return false }
        return shannonEntropy(value) >= 3.0
    }

    private static func shannonEntropy(_ value: String) -> Double {
        var counts: [Character: Int] = [:]
        for character in value { counts[character, default: 0] += 1 }
        let total = Double(value.count)
        return counts.values.reduce(0) { sum, count in
            let p = Double(count) / total
            return sum - p * log2(p)
        }
    }

    private static func passesLuhn(_ digits: String) -> Bool {
        var sum = 0
        for (offset, character) in digits.reversed().enumerated() {
            guard var digit = character.wholeNumberValue else { return false }
            if offset % 2 == 1 {
                digit *= 2
                if digit > 9 { digit -= 9 }
            }
            sum += digit
        }
        return sum % 10 == 0
    }
}
