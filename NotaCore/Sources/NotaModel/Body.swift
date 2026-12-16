import Foundation

public enum Run: Equatable, Sendable {
    case text(String)
    case image(AttachmentID)
    case link(text: String, url: URL)
}

public enum BodyError: Error, Equatable {
    case unsupportedFormat(Int)
    case malformed
}

public struct Body: Equatable, Sendable {
    public static let formatVersion = 1
    public static let maxEncodedBytes = 800_000
    public static let empty = Body([])

    public let runs: [Run]

    public init(_ runs: [Run]) {
        var normalized: [Run] = []
        for run in runs {
            switch run {
            case .text(""):
                continue
            case .text(let text):
                if case .text(let previous) = normalized.last {
                    normalized[normalized.count - 1] = .text(previous + text)
                } else {
                    normalized.append(run)
                }
            case .link("", let url):
                normalized.append(.link(text: url.absoluteString, url: url))
            case .image, .link:
                normalized.append(run)
            }
        }
        self.runs = normalized
    }

    public init(json: Data, formatVersion: Int) throws(BodyError) {
        switch formatVersion {
        case 1:
            guard let objects = (try? JSONSerialization.jsonObject(with: json)) as? [Any] else {
                throw .malformed
            }
            var runs: [Run] = []
            for object in objects {
                runs.append(try Self.run(from: object))
            }
            self.init(runs)
        case let version where version > Self.formatVersion:
            throw .unsupportedFormat(version)
        default:
            throw .malformed
        }
    }

    public func json() -> Data {
        let objects: [[String: String]] = runs.map { run in
            switch run {
            case .text(let text): ["text": text]
            case .image(let id): ["image": id.description]
            case .link(let text, let url): ["link": url.absoluteString, "text": text]
            }
        }
        // 文字列だけの辞書の配列は、JSON に必ず直列化できる
        return try! JSONSerialization.data(withJSONObject: objects, options: [.sortedKeys, .withoutEscapingSlashes])
    }

    public var title: String { Self.title(ofText: displayText) }

    /// 画面に表示される文字（`displayText`）を伏せ字化した本文などから題名を作るための入口
    public var plainText: String { displayText }

    /// 本文の先頭の空でない行。伏せ字化後の本文からも同じ規則で題名を作れる
    public static func title(ofText text: String) -> String {
        text.split(whereSeparator: \.isNewline)
            .lazy
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .first { !$0.isEmpty } ?? ""
    }

    public var searchText: String {
        let urls = runs.compactMap { run -> String? in
            if case .link(_, let url) = run { url.absoluteString } else { nil }
        }
        return ([displayText] + urls).joined(separator: "\n")
    }

    public var attachmentIDs: [AttachmentID] {
        var seen: Set<AttachmentID> = []
        return runs.compactMap { run in
            if case .image(let id) = run, seen.insert(id).inserted { id } else { nil }
        }
    }

    /// 画面に表示される文字の並び。画像は文字を持たない
    private var displayText: String {
        runs.map { run in
            switch run {
            case .text(let text), .link(let text, _): text
            case .image: ""
            }
        }.joined()
    }

    private static func run(from object: Any) throws(BodyError) -> Run {
        guard let fields = object as? [String: String] else { throw .malformed }
        let keys = Set(fields.keys)
        if keys == ["text"], let text = fields["text"] {
            return .text(text)
        }
        if keys == ["image"], let id = fields["image"].flatMap(AttachmentID.init) {
            return .image(id)
        }
        if keys == ["link", "text"], let text = fields["text"], let url = fields["link"].flatMap(URL.init(string:)) {
            return .link(text: text, url: url)
        }
        throw .malformed
    }
}
