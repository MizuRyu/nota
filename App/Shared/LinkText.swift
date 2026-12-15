import Foundation

/// X（旧 Twitter）のポスト URL。
struct XPost: Equatable {
    var user: String
    var id: String

    /// 取得前、または取得できなかったときの表示文字列。
    var defaultTitle: String { "@\(user) のポスト" }

    init(user: String, id: String) {
        self.user = user
        self.id = id
    }

    private static let hosts: Set<String> = ["x.com", "twitter.com"]

    /// `https://x.com/<user>/status/<id>` を解析する。status 以外や user の取れない URL は nil。
    init?(_ url: URL) {
        guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
              var host = url.host?.lowercased() else { return nil }
        for prefix in ["www.", "mobile."] where host.hasPrefix(prefix) { host.removeFirst(prefix.count) }
        guard Self.hosts.contains(host) else { return nil }
        let parts = url.path.split(separator: "/").map(String.init)
        guard parts.count >= 3, parts[1] == "status", parts[0] != "i",
              parts[0].allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_") }),
              !parts[2].isEmpty, parts[2].allSatisfy({ $0.isASCII && $0.isNumber }) else { return nil }
        user = parts[0]
        id = parts[2]
    }
}

enum LinkText {
    static let excerptLength = 25

    /// 文字列全体が `[別名](URL)` のとき `(text, url)` を返す。http/https のみ、別名が空なら nil。
    static func markdownLink(_ string: String) -> (text: String, url: URL)? {
        let string = string.trimmingCharacters(in: .whitespacesAndNewlines)
        guard string.hasPrefix("["), string.hasSuffix(")"),
              let split = string.range(of: "](") else { return nil }
        let text = String(string[string.index(after: string.startIndex)..<split.lowerBound])
        let destination = String(string[split.upperBound..<string.index(before: string.endIndex)])
        guard !text.trimmingCharacters(in: .whitespaces).isEmpty,
              !text.contains("]"), !text.contains("\n"),
              !destination.contains(where: \.isWhitespace), !destination.contains(")"),
              let url = URL(string: destination),
              let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
              url.host?.isEmpty == false else { return nil }
        return (text, url)
    }

    /// oEmbed から `@<user>: <本文冒頭>…` を作る。取得・解析できなければ nil で、呼び出し側は `defaultTitle` を保つ。
    /// `fetch` は URLSession を差し替えるための取得処理。
    static func oEmbedTitle(
        for post: XPost, original: URL,
        fetch: (URL) async throws -> Data = LinkText.fetchData
    ) async -> String? {
        var components = URLComponents(string: "https://publish.twitter.com/oembed")!
        // 値の & や # が残らないよう、クエリ値で許される文字だけを残して符号化する
        var allowed = CharacterSet.urlQueryAllowed
        allowed.remove(charactersIn: "&=+#?:/")
        let encoded = original.absoluteString.addingPercentEncoding(withAllowedCharacters: allowed) ?? ""
        components.percentEncodedQuery = "url=\(encoded)&omit_script=1"
        guard let endpoint = components.url,
              let data = try? await fetch(endpoint),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let html = object["html"] as? String,
              let body = tweetText(fromHTML: html) else { return nil }
        let flat = body.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        guard !flat.isEmpty else { return nil }
        let excerpt = String(flat.prefix(excerptLength))
        return "@\(post.user): \(excerpt)\(flat.count > excerptLength ? "…" : "")"
    }

    static func fetchData(_ url: URL) async throws -> Data {
        var request = URLRequest(url: url)
        request.timeoutInterval = 5
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return data
    }

    /// `<blockquote>` 内の最初の `<p>` を、タグ除去・実体参照のデコード・末尾リンク除去して返す。
    static func tweetText(fromHTML html: String) -> String? {
        guard let quote = html.range(of: "<blockquote"),
              let open = html.range(of: "<p", range: quote.upperBound..<html.endIndex),
              let openEnd = html.range(of: ">", range: open.upperBound..<html.endIndex),
              let close = html.range(of: "</p>", range: openEnd.upperBound..<html.endIndex) else { return nil }
        var text = String(html[openEnd.upperBound..<close.lowerBound])
        text = text.replacingOccurrences(of: "<br\\s*/?>", with: " ", options: [.regularExpression, .caseInsensitive])
        text = text.replacingOccurrences(of: "<[^>]*>", with: "", options: .regularExpression)
        text = decodeEntities(text)
        text = text.replacingOccurrences(
            of: "(\\s*(https?://t\\.co/\\S+|pic\\.twitter\\.com/\\S+))+\\s*$", with: "", options: .regularExpression)
        let result = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return result.isEmpty ? nil : result
    }

    private static func decodeEntities(_ string: String) -> String {
        let named = ["&lt;": "<", "&gt;": ">", "&quot;": "\"", "&apos;": "'", "&nbsp;": " "]
        var result = ""
        var rest = Substring(string)
        while let amp = rest.firstIndex(of: "&") {
            result += rest[..<amp]
            rest = rest[amp...]
            guard let semi = rest.firstIndex(of: ";"), rest.distance(from: rest.startIndex, to: semi) <= 10 else {
                result.append("&")
                rest = rest.dropFirst()
                continue
            }
            let entity = String(rest[...semi])
            var decoded: String?
            if entity == "&amp;" {
                decoded = "&"
            } else if let value = named[entity] {
                decoded = value
            } else if entity.hasPrefix("&#") {
                let digits = entity.dropFirst(2).dropLast()
                let code = digits.first == "x" || digits.first == "X"
                    ? UInt32(digits.dropFirst(), radix: 16) : UInt32(digits)
                decoded = code.flatMap(Unicode.Scalar.init).map { String(Character($0)) }
            }
            if let decoded {
                result += decoded
                rest = rest[rest.index(after: semi)...]
            } else {
                result.append("&")
                rest = rest.dropFirst()
            }
        }
        return result + rest
    }
}
