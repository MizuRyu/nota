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

    @Test func sessionLinkOpensOnlyWebURLs() {
        #expect(sessionURL("https://example.com/s/1") != nil)
        #expect(sessionURL("file:///etc/passwd") == nil)
        #expect(sessionURL("not a url") == nil)
        #expect(sessionURL(nil) == nil)
    }
}
