import NotaModel
import SwiftUI

struct AgentActivityPanel: View {
    let status: AgentStatus?
    let sessionLink: String?
    let agentLog: String?
    @State private var isExpanded = false

    var body: some View {
        let lines = (agentLog ?? "").split(whereSeparator: \.isNewline)
            .filter { !$0.allSatisfy(\.isWhitespace) }
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                if let preview = lines.last {
                    Button {
                        isExpanded.toggle()
                    } label: {
                        HStack(spacing: 8) {
                            title
                            Text(verbatim: String(preview))
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                                .frame(maxWidth: .infinity, alignment: .leading)
                            Image(systemName: isExpanded ? "chevron.up" : "chevron.down")
                                .foregroundStyle(.secondary)
                        }
                        .frame(minHeight: 32)
                        .contentShape(Rectangle())
                    }
                    .accessibilityValue(isExpanded ? "展開中" : "折りたたみ中")
                } else {
                    title
                    Spacer()
                }
                if let url = sessionURL(sessionLink) {
                    Link(destination: url) {
                        Image(systemName: "arrow.up.right.square")
                            .font(.body)
                            .frame(width: 32, height: 32)
                            .contentShape(Rectangle())
                    }
                    .accessibilityLabel("セッションを開く")
                    .help("セッションを開く")
                }
            }
            .frame(minHeight: 32)
            .buttonStyle(.plain)
            .padding(.horizontal, 10)
            .padding(.vertical, 3)
            .background(.quaternary, in: RoundedRectangle(cornerRadius: 10))
            .overlay(alignment: .leading) {
                Capsule().fill(status?.color ?? .secondary).frame(width: 3).padding(.vertical, 7)
            }
            if isExpanded, !lines.isEmpty {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 6) {
                        ForEach(lines.indices, id: \.self) { index in
                            logRow(lines[index])
                        }
                    }
                    .textSelection(.enabled)
                    .padding(.horizontal, 10)
                }
                .frame(maxHeight: 180)
            }
        }
        .font(.footnote)
        .frame(maxWidth: 660)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
    }

    private var title: some View {
        Text(status?.menuTitle ?? "作業ログ").fontWeight(.semibold).fixedSize()
    }

    private func logRow(_ line: Substring) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            if line.hasPrefix("- 済：") || line.hasPrefix("✓") || line.hasPrefix("OK") {
                Image(systemName: "checkmark.circle").foregroundStyle(AgentStatus.done.color)
            } else if line.hasPrefix("- 待ち：") {
                Image(systemName: "clock").foregroundStyle(AgentStatus.working.color)
            } else if line.hasPrefix("NG") {
                Image(systemName: "exclamationmark.triangle")
            }
            Text(verbatim: String(line))
        }
        .foregroundStyle(line.hasPrefix("NG") ? AgentStatus.needsAnswer.color : Color.primary)
    }
}
