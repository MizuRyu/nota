import Foundation
import Testing

struct LinkTextTests {
    private func post(_ string: String) -> XPost? { URL(string: string).flatMap(XPost.init) }

    @Test func parsesXAndTwitterStatusURLs() {
        for string in [
            "https://x.com/alice/status/123", "https://twitter.com/alice/status/123",
            "https://www.x.com/alice/status/123", "https://mobile.twitter.com/alice/status/123",
            "https://x.com/alice/status/123?s=20&t=abc", "https://x.com/alice/status/123#top",
        ] {
            #expect(post(string) == XPost(user: "alice", id: "123"), "\(string)")
        }
        #expect(post("https://x.com/alice/status/123")?.defaultTitle == "@alice のポスト")
    }

    @Test func rejectsOtherURLs() {
        for string in [
            "https://x.com/alice", "https://x.com/alice/likes", "https://x.com/i/status/123",
            "https://x.com/i/web/status/123", "https://example.com/alice/status/123",
            "https://x.com/alice/status/abc", "https://notx.com/alice/status/1",
        ] {
            #expect(post(string) == nil, "\(string)")
        }
    }

    private let original = URL(string: "https://x.com/alice/status/123?s=20")!
    private let alice = XPost(user: "alice", id: "123")

    private func title(html: String) async -> String? {
        let json = try! JSONSerialization.data(withJSONObject: ["html": html])
        return await LinkText.oEmbedTitle(for: alice, original: original) { _ in json }
    }

    private func quote(_ inner: String) -> String {
        "<blockquote class=\"twitter-tweet\"><p lang=\"ja\" dir=\"ltr\">\(inner)</p>&mdash; Alice (@alice) <a href=\"x\">date</a></blockquote>"
    }

    @Test func requestsTheOEmbedEndpoint() async {
        var requested: URL?
        _ = await LinkText.oEmbedTitle(for: alice, original: original) { url in
            requested = url
            throw URLError(.timedOut)
        }
        let components = requested.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false) }
        #expect(components?.host == "publish.twitter.com")
        #expect(components?.path == "/oembed")
        #expect(components?.queryItems?.first { $0.name == "url" }?.value == original.absoluteString)
        #expect(components?.queryItems?.first { $0.name == "omit_script" }?.value == "1")
    }

    @Test func titleIsUserAndExcerpt() async {
        #expect(await title(html: quote("こんにちは &amp; <a href=\"x\">世界</a>")) == "@alice: こんにちは & 世界")
    }

    @Test func dropsTrailingLinks() async {
        let html = quote("本文です <a href=\"https://t.co/abc\">https://t.co/abc</a> <a href=\"x\">pic.twitter.com/xyz</a>")
        #expect(await title(html: html) == "@alice: 本文です")
    }

    @Test func newlinesAndRunsOfSpacesBecomeOneSpace() async {
        #expect(await title(html: quote("a<br>b\n\n c   d")) == "@alice: a b c d")
    }

    @Test func longTextIsCutWithEllipsis() async {
        let long = String(repeating: "あ", count: 40)
        #expect(await title(html: quote(long)) == "@alice: \(String(repeating: "あ", count: 25))…")
        let exact = String(repeating: "あ", count: 25)
        #expect(await title(html: quote(exact)) == "@alice: \(exact)")
    }

    @Test func emptyBodyFailureAndGarbageGiveNil() async {
        #expect(await title(html: quote("<a href=\"x\">pic.twitter.com/xyz</a>")) == nil)
        #expect(await title(html: "<div>no quote</div>") == nil)
        #expect(await LinkText.oEmbedTitle(for: alice, original: original) { _ in throw URLError(.timedOut) } == nil)
        #expect(await LinkText.oEmbedTitle(for: alice, original: original) { _ in Data("nope".utf8) } == nil)
    }

    @Test func parsesMarkdownLinks() throws {
        let parsed = try #require(LinkText.markdownLink("[店の名前](https://example.com/a?b=1)"))
        #expect(parsed.text == "店の名前")
        #expect(parsed.url == URL(string: "https://example.com/a?b=1"))
        #expect(LinkText.markdownLink("[a](http://example.com)")?.text == "a")
    }

    @Test func rejectsInvalidMarkdownLinks() {
        for string in [
            "[](https://example.com)", "[ ](https://example.com)", "[a](ftp://example.com)",
            "[a](javascript:alert(1))", "[a](not a url)", "[a]", "a [b](https://example.com)",
            "[a](https://example.com) b", "[a](https://example.com", "https://example.com",
        ] {
            #expect(LinkText.markdownLink(string) == nil, "\(string)")
        }
    }
}
