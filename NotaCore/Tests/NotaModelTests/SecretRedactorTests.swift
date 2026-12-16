import Foundation
import NotaModel
import Testing

/// 試験用の秘密は作り物。secret scanning に掛からないよう、完成形をソースに置かず実行時に連結する
struct SecretRedactorTests {
    let github = "gh" + "p_" + String(repeating: "aB3dE6", count: 6)
    let aws = "AK" + "IA" + "ABCDEFGH12345678"
    let slack = "xo" + "xb-" + "1234567890-abcdefghij"
    let stripe = "sk" + "_live_" + "abcdefgh12345678ABCD"
    let anthropic = "sk" + "-ant-" + "api03-abcdefghijklmnopqrstuv"
    let google = "AI" + "za" + String(repeating: "Ab3-_", count: 7)
    let pem = "-----BEGIN " + "RSA PRIVATE KEY-----\nMIIabc\ndef\n-----END " + "RSA PRIVATE KEY-----"
    let card = "4111 1111 1111 " + "1111"

    @Test("既知形式が伏せられる")
    func knownFormats() {
        for secret in [github, aws, slack, stripe, anthropic, google, pem] {
            let result = SecretRedactor.redact("before \(secret) after")
            #expect(result.text == "before ⟦secret:1⟧ after")
            #expect(result.secrets == [secret])
        }
    }

    @Test("見出し語の直後の高エントロピー文字列が伏せられる")
    func keywords() {
        let value = "k8Zq" + "93xLm2Pw"
        for text in ["password: \(value)", "API_KEY=\(value)", "token \(value)", "client_secret = \(value)"] {
            let result = SecretRedactor.redact(text)
            #expect(result.secrets == [value], "\(text)")
            #expect(!result.text.contains(value))
        }
    }

    @Test("Luhn に合うカード番号が伏せられ、合わない数字は残る")
    func cards() {
        #expect(SecretRedactor.redact("card \(card)").secrets == [card])
        #expect(SecretRedactor.redact("n 4111 1111 1111 1112").secrets.isEmpty)
    }

    @Test("伏せない対象")
    func notRedacted() {
        let samples = [
            "nota://notes/3F2504E0-4F89-41D3-9A0C-0305E82C3301",
            "id 3f2504e0-4f89-41d3-9a0c-0305e82c3301",
            "commit 9fceb02d0ae598e95dc970b74767f19372d61af8",
            "https://example.com/path/to/page?x=1",
            "The password should be changed regularly. token is required.",
            "パスワードを変更してください。今日は晴れです。",
        ]
        for sample in samples {
            let result = SecretRedactor.redact(sample)
            #expect(result.text == sample, "\(sample)")
            #expect(result.secrets.isEmpty)
        }
    }

    @Test("決定的で、redact→restore で元に戻る")
    func roundTrip() {
        let value = "k8Zq" + "93xLm2Pw"
        let text = "a \(github)\npassword: \(value)\n\(card) \(github)\n\(pem)"
        let first = SecretRedactor.redact(text)
        #expect(first.secrets.count == 5)
        #expect(first.text.contains("⟦secret:1⟧") && first.text.contains("⟦secret:5⟧"))
        let second = SecretRedactor.redact(text)
        #expect(second.text == first.text && second.secrets == first.secrets)
        let restored = SecretRedactor.restore(first.text, secrets: first.secrets)
        #expect(restored.text == text)
        #expect(restored.missing.isEmpty)
    }

    @Test("存在しない番号は missing に出て、伏せ字は残る")
    func missing() {
        let result = SecretRedactor.restore("x ⟦secret:1⟧ ⟦secret:3⟧ ⟦secret:0⟧", secrets: ["A"])
        #expect(result.text == "x A ⟦secret:3⟧ ⟦secret:0⟧")
        #expect(result.missing == [3, 0])
        #expect(SecretRedactor.containsPlaceholder(result.text))
        #expect(!SecretRedactor.containsPlaceholder("plain"))
    }

    @Test("伏せ字化後の本文から題名を作れる")
    func title() {
        let redacted = SecretRedactor.redact("\n  \(github)\nbody").text
        #expect(Body.title(ofText: redacted) == "⟦secret:1⟧")
        #expect(Body([.text("  hi\nx")]).title == "hi")
    }
}
