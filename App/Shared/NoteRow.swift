import NotaModel
import SwiftUI

struct NoteRow: View {
    let note: Note
    let dateFormat: DateDisplayFormat
    let showsFolder: Bool
    var isSelected: Bool = false
    var isEditorFocused: Bool = false
    /// 切り出し元がある行の「<親のタイトル>から」。親を持たないときは nil
    var origin: String?
    @Environment(AppSettings.self) private var settings

    private var isActiveYellowSelection: Bool {
        #if os(macOS)
        isSelected && !isEditorFocused
        #else
        false
        #endif
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 4) {
                if note.conflict != nil {
                    Text("衝突の複製").foregroundStyle(isActiveYellowSelection ? .white : .orange) // ui-lint-allow:[raw-color] 衝突を示す警告色と選択背景に重ねる文字色
                }
                Text(note.body.title.isEmpty ? "新規メモ" : note.body.title)
                    .foregroundStyle(isActiveYellowSelection ? .white : .primary) // ui-lint-allow:[raw-color] アンバーの選択背景に重ねる文字色
                    #if NOTA_UI_TESTS
                    .background(LayoutProbe(.noteTitle))
                    #endif
                if let label = settings.label(for: note.agentFlag) {
                    HStack(spacing: 3) {
                        Image(systemName: label.symbol)
                            .font(.system(size: 10, weight: .semibold))
                        Text(label.name)
                            .font(.caption2.weight(.medium))
                    }
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .foregroundStyle(isActiveYellowSelection ? .white : label.color) // ui-lint-allow:[raw-color] アンバーの選択背景に重ねる文字色
                    .background((isActiveYellowSelection ? Color.white.opacity(0.2) : label.color.opacity(0.16)), in: Capsule()) // ui-lint-allow:[raw-color] 選択行にあるラベルの半透明の背景色
                    .fixedSize()
                    #if NOTA_UI_TESTS
                    .background(LayoutProbe(.noteLabel(label.id)))
                    #endif
                }
            }
            .font(.headline)
            .lineLimit(1)
            HStack(spacing: 8) {
                Text(dateFormat.format(note.modifiedAt))
                    .foregroundStyle(isActiveYellowSelection ? .white : .primary) // ui-lint-allow:[raw-color] アンバーの選択背景に重ねる文字色
                    .layoutPriority(1)
                // why: 状態はラベル(label1〜3)とは別物なので、カプセルにせず文字色だけで区別する
                if let status = note.agentStatus {
                    let label = Text(status.displayText)
                        .foregroundStyle(isActiveYellowSelection ? .white : status.color) // ui-lint-allow:[raw-color] アンバーの選択背景に重ねる文字色
                    (secondLine.isEmpty ? label : Text("\(label) ·"))
                        .foregroundStyle(isActiveYellowSelection ? .white : .primary) // ui-lint-allow:[raw-color] アンバーの選択背景に重ねる文字色
                        .fixedSize()
                        .layoutPriority(1)
                }
                Text(secondLine)
                    .foregroundStyle(isActiveYellowSelection ? Color.white.opacity(0.82) : .secondary) // ui-lint-allow:[raw-color] アンバーの選択背景に重ねる副題色
            }
            .font(.subheadline)
            .lineLimit(1)
            if let origin {
                HStack(spacing: 4) {
                    Image(systemName: "arrow.turn.down.right")
                        .font(.caption2)
                    Text(origin)
                        .font(.caption)
                }
                .foregroundStyle(isActiveYellowSelection ? Color.white.opacity(0.82) : .secondary) // ui-lint-allow:[raw-color] アンバーの選択背景に重ねる副題色
                .lineLimit(1)
            }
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
        .padding(.vertical, 11)
        .padding(.horizontal, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(macRowBackground, in: RoundedRectangle(cornerRadius: 8))
        #else
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity, alignment: .leading)
        #endif
    }

    #if os(macOS)
    private var macRowBackground: Color {
        if isSelected {
            return isEditorFocused
                ? Color.primary.opacity(0.16)
                : Color(red: 0.62, green: 0.49, blue: 0.14) // ui-lint-allow:[raw-color] 一覧にフォーカスがある選択行の背景色
        }
        return .clear
    }
    #endif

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
