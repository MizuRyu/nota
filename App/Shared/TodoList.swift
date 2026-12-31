import NotaModel
import SwiftUI

struct TodoList: View {
    let library: Library
    @State private var title = ""
    @State private var saving = false
    @State private var showsDone = false

    var body: some View {
        let open = library.openTodos
        let done = library.todos.filter { $0.agentStatus == .done }
        VStack(alignment: .leading, spacing: 0) {
            #if os(macOS)
            HStack(alignment: .firstTextBaseline) {
                Text("ToDo").font(.title.bold())
                Text("残り \(open.count) 件").foregroundStyle(.secondary)
            }
            .padding([.top, .horizontal], 20)
            #endif
            HStack {
                TextField("新しい ToDo", text: $title)
                    .textFieldStyle(.plain)
                    .onSubmit(add)
                Button("追加", systemImage: "plus.circle.fill", action: add)
                    .labelStyle(.iconOnly)
                    .buttonStyle(.plain)
                    .font(.title2)
                    .foregroundStyle(Color.notaAmber)
                    .disabled(saving || title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .padding(10)
            .background(.quaternary, in: RoundedRectangle(cornerRadius: 8))
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            List {
                if open.isEmpty {
                    Text("すべて完了しました")
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical)
                }
                ForEach(open) { row($0) }
                if !done.isEmpty {
                    Button {
                        showsDone.toggle()
                    } label: {
                        Label(showsDone ? "完了済み \(done.count) 件を隠す" : "完了済み \(done.count) 件を表示",
                              systemImage: showsDone ? "chevron.down" : "chevron.right")
                            .foregroundStyle(.secondary)
                    }
                    .buttonStyle(.plain)
                    if showsDone {
                        ForEach(done) { row($0) }
                    }
                }
            }
            .listStyle(.plain)
        }
        .background(.background)
    }

    private func add() {
        guard !saving else { return }
        let submitted = title
        saving = true
        Task {
            defer { saving = false }
            if await library.attempt({ try await library.addTodo(submitted) }) != nil, title == submitted {
                title = ""
            }
        }
    }

    private func row(_ note: Note) -> some View {
        let done = note.agentStatus == .done
        let title = Note.todoFields(in: note.body.plainText).title
        let label = title.isEmpty ? "無題" : String(title)
        return HStack(spacing: 8) {
            Button {
                library.setTodoDone(!done, for: note.id)
            } label: {
                Image(systemName: done ? "checkmark.circle.fill" : "circle")
                    .font(.title2)
                    .foregroundStyle(done ? Color.notaAmber : .secondary)
                    .frame(minWidth: 32, minHeight: 32)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel(done ? "\(label)を未完了に戻す" : "\(label)を完了にする")
            Button {
                library.selection = note.id
            } label: {
                HStack {
                    if note.conflict != nil {
                        Text("衝突の複製")
                            .font(.caption)
                            .foregroundStyle(.orange) // ui-lint-allow:[raw-color] 衝突を示す警告色
                    }
                    Text(label).lineLimit(1).strikethrough(done)
                    Spacer()
                    Text(note.createdAt, style: .date)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .fixedSize()
                }
                .frame(minHeight: 32)
                .contentShape(Rectangle())
            }
        }
        .buttonStyle(.plain)
    }
}
