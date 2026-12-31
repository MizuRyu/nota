import NotaModel
import SwiftUI

enum ConflictDiffKind: Equatable, Sendable {
    case unchanged
    /// 原本にのみ存在する行
    case removed
    /// この複製にのみ存在する行
    case added
}

struct ConflictDiffLine: Equatable, Sendable, Identifiable {
    let id: Int
    let kind: ConflictDiffKind
    let text: String
}

enum ConflictDiff {
    static func lines(original: Body, copy: Body) -> [ConflictDiffLine] {
        let originalLines = diffLines(of: original)
        let copyLines = diffLines(of: copy)
        let difference = copyLines.difference(from: originalLines)
        var removedOffsets: Set<Int> = []
        for change in difference.removals {
            if case .remove(let offset, _, _) = change { removedOffsets.insert(offset) }
        }
        var insertedOffsets: Set<Int> = []
        for change in difference.insertions {
            if case .insert(let offset, _, _) = change { insertedOffsets.insert(offset) }
        }

        var result: [ConflictDiffLine] = []
        var i = 0
        var j = 0
        while i < originalLines.count || j < copyLines.count {
            while i < originalLines.count, removedOffsets.contains(i) {
                result.append(ConflictDiffLine(id: result.count, kind: .removed, text: originalLines[i]))
                i += 1
            }
            while j < copyLines.count, insertedOffsets.contains(j) {
                result.append(ConflictDiffLine(id: result.count, kind: .added, text: copyLines[j]))
                j += 1
            }
            if i < originalLines.count, j < copyLines.count {
                result.append(ConflictDiffLine(id: result.count, kind: .unchanged, text: copyLines[j]))
                i += 1
                j += 1
            }
        }
        return result
    }

    private static func diffLines(of body: Body) -> [String] {
        let text = body.runs.map { run -> String in
            switch run {
            case .text(let value): value
            case .link(let label, let url):
                label == url.absoluteString ? label : "\(label) (\(url.absoluteString))"
            case .image(let id): "[画像: \(id.description.prefix(8))]"
            }
        }.joined()
        if text.isEmpty { return [] }
        return text.split(separator: "\n", omittingEmptySubsequences: false).map {
            $0.hasSuffix("\r") ? String($0.dropLast()) : String($0)
        }
    }
}

/// 衝突の複製を開いたときに編集画面の上部へ表示する解消バナー
struct ConflictBanner: View {
    let library: Library
    let note: Note
    let session: EditSession
    @State private var showingDiff = false

    private var original: Note? {
        guard let originalID = note.conflict?.originalID else { return nil }
        return library.notes.first(where: { $0.id == originalID })
    }

    private var currentBody: Body {
        session.shown ?? note.body
    }

    private var isIdenticalToOriginal: Bool {
        guard let original else { return false }
        return currentBody == original.body
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(message)
                .fontWeight(.semibold)
                .foregroundStyle(.primary)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { actions }
                VStack(alignment: .leading, spacing: 6) { actions }
            }
        }
        .font(.footnote)
        .frame(maxWidth: 660, alignment: .leading)
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(.quaternary, in: RoundedRectangle(cornerRadius: 10))
        .overlay(alignment: .leading) {
            Capsule()
                .fill(Color.orange) // ui-lint-allow:[raw-color] 衝突の複製を示すアクセント色
                .frame(width: 3)
                .padding(.vertical, 7)
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 4)
        .sheet(isPresented: $showingDiff) {
            if let original {
                ConflictDiffSheet(library: library, original: original, copy: note, copyBody: currentBody)
            }
        }
    }

    private var message: String {
        if isIdenticalToOriginal {
            return "衝突の複製：原本と本文は同じです"
        }
        if original != nil {
            return "衝突の複製：原本と本文に差分があります"
        }
        return "衝突の複製：原本が見つかりません"
    }

    @ViewBuilder
    private var actions: some View {
        if isIdenticalToOriginal, let original {
            Button("原本を開く") {
                library.selection = original.id
            }
            .buttonStyle(.bordered)
            .controlSize(.small)

            Button("この複製を削除", role: .destructive) {
                library.deleteConflictCopy(note.id, openOriginal: original.id)
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
        } else {
            if original != nil {
                Button("原本と比べる") {
                    showingDiff = true
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }

            Button("この複製を削除", role: .destructive) {
                library.deleteConflictCopy(note.id, openOriginal: original?.id)
            }
            .buttonStyle(.bordered)
            .controlSize(.small)

            Button("独立したメモとして残す") {
                library.clearConflict(for: note.id)
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
        }
    }
}

private struct ConflictDiffSheet: View {
    let library: Library
    let original: Note
    let copy: Note
    let copyBody: Body
    @Environment(\.dismiss) private var dismiss

    private var diffLines: [ConflictDiffLine] {
        ConflictDiff.lines(original: original.body, copy: copyBody)
    }

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 12) {
                    Text("- 原本のみ")
                        .foregroundStyle(.red) // ui-lint-allow:[raw-color] 差分の削除行を示す色
                    Text("+ この複製のみ")
                        .foregroundStyle(.green) // ui-lint-allow:[raw-color] 差分の追加行を示す色
                    Spacer()
                    Button("原本を開く") {
                        dismiss()
                        library.selection = original.id
                    }
                    .buttonStyle(.borderless)
                }
                .font(.caption)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                Divider()
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 2) {
                        ForEach(diffLines) { line in
                            HStack(alignment: .firstTextBaseline, spacing: 8) {
                                Text(prefix(for: line.kind))
                                    .foregroundStyle(markerColor(for: line.kind))
                                    .frame(width: 12, alignment: .center)
                                Text(verbatim: line.text.isEmpty ? " " : line.text)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            }
                            .font(.system(.footnote, design: .monospaced))
                            .padding(.horizontal, 12)
                            .padding(.vertical, 2)
                            .background(rowBackground(for: line.kind))
                        }
                    }
                    .textSelection(.enabled)
                    .padding(.vertical, 8)
                }
                Divider()
                HStack(spacing: 8) {
                    Button("この複製を削除", role: .destructive) {
                        dismiss()
                        library.deleteConflictCopy(copy.id, openOriginal: original.id)
                    }
                    .buttonStyle(.bordered)
                    Button("独立したメモとして残す") {
                        dismiss()
                        library.clearConflict(for: copy.id)
                    }
                    .buttonStyle(.bordered)
                    Spacer()
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
            }
            .navigationTitle("原本との差分")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("閉じる") { dismiss() }
                }
            }
        }
        #if os(macOS)
        .frame(minWidth: 520, minHeight: 360)
        #endif
    }

    private func prefix(for kind: ConflictDiffKind) -> String {
        switch kind {
        case .unchanged: " "
        case .removed: "-"
        case .added: "+"
        }
    }

    private func markerColor(for kind: ConflictDiffKind) -> Color {
        switch kind {
        case .unchanged: .secondary
        case .removed: .red // ui-lint-allow:[raw-color] 差分の削除行記号を示す色
        case .added: .green // ui-lint-allow:[raw-color] 差分の追加行記号を示す色
        }
    }

    private func rowBackground(for kind: ConflictDiffKind) -> Color {
        switch kind {
        case .unchanged: .clear
        case .removed: Color.red.opacity(0.10) // ui-lint-allow:[raw-color] 差分の削除行の背景色
        case .added: Color.green.opacity(0.10) // ui-lint-allow:[raw-color] 差分の追加行の背景色
        }
    }
}
