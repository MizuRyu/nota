import NotaModel
import SwiftUI

struct NoteRow: View {
    let note: Note
    let dateFormat: DateDisplayFormat
    let showsFolder: Bool
    @Environment(AppSettings.self) private var settings

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 4) {
                if note.conflict != nil {
                    Text("衝突の複製").foregroundStyle(.orange)
                }
                Text(note.body.title.isEmpty ? "新規メモ" : note.body.title)
                if let label = settings.label(for: note.agentFlag) {
                    Label(label.name, systemImage: label.symbol).font(.caption2).padding(.horizontal, 4)
                        .foregroundStyle(label.color)
                        .background(label.color.opacity(0.15), in: Capsule())
                }
            }
            .font(.headline)
            .lineLimit(1)
            HStack(spacing: 8) {
                Text(dateFormat.format(note.modifiedAt))
                    .layoutPriority(1)
                Text(secondLine)
            }
            .font(.subheadline)
            .foregroundStyle(.secondary)
            .lineLimit(1)
            if showsFolder {
                HStack(spacing: 4) {
                    Image(systemName: "folder")
                        .font(.caption2)
                    Text(note.folder ?? "メモ")
                        .font(.caption)
                }
                .foregroundStyle(.secondary)
                .lineLimit(1)
            }
        }
        #if os(macOS)
        .padding(.vertical, 2).padding(.horizontal, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.primary.opacity(0.045), in: RoundedRectangle(cornerRadius: 9))
        #else
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity, alignment: .leading)
        #endif
    }

    // why: 題名の `Body.title` と同じく空白だけの行を飛ばし、題名の次の行を副題にする
    private var secondLine: String {
        let text = note.body.runs.map { run in
            switch run {
            case .text(let text), .link(let text, _): text
            case .image: ""
            }
        }.joined()
        let lines = text.split(whereSeparator: \.isNewline)
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
        return lines.dropFirst().first ?? ""
    }
}

extension View {
    func failureAlert(_ library: Library) -> some View {
        alert("操作に失敗しました", isPresented: Binding(
            get: { library.failure != nil },
            set: { if !$0 { library.failure = nil } }
        )) {} message: {
            Text(library.failure ?? "")
        }
    }

    func accountMismatchNotice(_ library: Library) -> some View {
        safeAreaInset(edge: .top) {
            if library.accountMismatch {
                Text("iCloud のアカウントが最初に同期したアカウントと異なるため、同期を停止しています")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .padding(8)
            }
        }
    }
}
