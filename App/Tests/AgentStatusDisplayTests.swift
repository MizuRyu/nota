import NotaModel
import SwiftUI
import Testing

struct AgentStatusDisplayTests {
    @Test func doneShowsOnlyCheckmark() {
        #expect(AgentStatus.investigating.displayText == "調査中")
        #expect(AgentStatus.working.displayText == "対応中")
        #expect(AgentStatus.needsAnswer.displayText == "要回答")
        #expect(AgentStatus.done.displayText == "✓")
    }

    @Test func eachStatusHasItsOwnColor() {
        #expect(Set(AgentStatus.allCases.map(\.color)).count == AgentStatus.allCases.count)
    }

    @Test func sessionLinkOpensExternalURLsWithAHost() {
        for link in ["https://example.com/s/1", "http://localhost", "t3code://threads/1", "orca://session/abc"] {
            #expect(sessionURL(link)?.absoluteString == link)
        }
        for link in ["file:///etc/passwd", "FILE://host/path", "JavaScript://host/1", "data://host/1",
                     "about://host/1", "blob://host/1", "NoTa://notes/1", "https:///path", "orca:123",
                     "t3code:///threads/1", "//example.com", "not a url", ""] {
            #expect(sessionURL(link) == nil)
        }
        #expect(sessionURL(nil) == nil)
    }
}
