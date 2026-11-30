import NotaModel
import SwiftUI

struct FolderMenu: View {
    @Bindable var library: Library

    var body: some View {
        Menu {
            Picker("フォルダ", selection: $library.folderFilter) {
                Text("すべて").tag(FolderFilter.all)
                Text("メモ").tag(FolderFilter.folder(nil))
                ForEach(library.folders, id: \.self) { Text($0).tag(FolderFilter.folder($0)) }
            }
        } label: {
            Label(library.folderFilter.title, systemImage: "folder")
        }
    }
}

struct NoteSections: View {
    let library: Library
    let sections: [NoteSection]
    let dateFormat: DateDisplayFormat
    @State private var expanded = true
    @State private var moving: Note?

    var body: some View {
        ForEach(sections) { section in
            Section {
                if section.id != "pinned" || expanded {
                    ForEach(section.notes) { note in
                        row(note)
                            .contextMenu {
                                pin(note)
                                move(note)
                                AutomationLabelMenu(library: library, id: note.id, flag: note.agentFlag)
                                delete(note)
                            }
                            .swipeActions(edge: .leading, allowsFullSwipe: false) {
                                pin(note)
                                move(note)
                                AutomationLabelMenu(library: library, id: note.id, flag: note.agentFlag)
                            }
                            .swipeActions { delete(note) }
                    }
                }
            } header: {
                if section.id == "pinned" {
                    Button { expanded.toggle() } label: {
                        Label(section.title, systemImage: expanded ? "chevron.down" : "chevron.right")
                    }
                    .buttonStyle(.plain)
                    .accessibilityValue(expanded ? "展開中" : "折りたたみ中")
                } else {
                    Text(section.title)
                }
            }
        }
        .sheet(item: $moving) { note in MoveFolder(library: library, note: note) }
    }

    @ViewBuilder private func row(_ note: Note) -> some View {
        #if os(iOS)
        let row = NoteRow(note: note, dateFormat: dateFormat, showsFolder: library.folderFilter == .all)
        NavigationLink(value: note.id) { row }
        #else
        let row = NoteRow(note: note, dateFormat: dateFormat, showsFolder: false)
        row.tag(note.id)
        #endif
    }

    private func pin(_ note: Note) -> some View {
        Button(note.isPinned ? "ピン留め解除" : "ピン留め", systemImage: note.isPinned ? "pin.slash" : "pin") {
            library.updateMetadata(for: note.id, isPinned: !note.isPinned)
        }
    }

    private func move(_ note: Note) -> some View {
        Button("フォルダへ移動", systemImage: "folder") { moving = note }
    }

    private func delete(_ note: Note) -> some View {
        Button("削除", systemImage: "trash", role: .destructive) { library.delete(note.id) }
    }
}

struct AutomationLabelMenu: View {
    @Environment(AppSettings.self) private var settings
    let library: Library
    let id: NoteID
    let flag: String?
    var iconOnly: Bool = false

    var body: some View {
        let current = settings.label(for: flag)
        Menu {
            Picker("ラベル", selection: Binding(get: { flag }, set: { library.updateMetadata(for: id, agentFlag: .some($0)) })) {
                Text("ラベルなし").tag(String?.none)
                if let current, !settings.automationLabels.contains(current) {
                    Label(current.name, systemImage: current.symbol).tag(Optional(current.id))
                }
                ForEach(settings.automationLabels) { label in
                    Label(label.name, systemImage: label.symbol).foregroundStyle(label.color).tag(Optional(label.id))
                }
            }
            .pickerStyle(.inline)
        } label: {
            if iconOnly {
                Image(systemName: current?.symbol ?? "tag")
                    .foregroundStyle(current?.color ?? .primary)
                    .accessibilityLabel(current?.name ?? "ラベル")
            } else {
                HStack(spacing: 4) {
                    Image(systemName: current?.symbol ?? "tag")
                    Text(current?.name ?? "ラベル").lineLimit(1)
                }
            }
        }
        .help(current?.name ?? "ラベル")
        .tint(current?.color)
    }
}

private struct MoveFolder: View {
    let library: Library
    let note: Note
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""

    var body: some View {
        VStack(alignment: .leading) {
            Text("フォルダへ移動").font(.headline)
            List {
                Button("メモ") { move(to: nil) }
                ForEach(library.folders, id: \.self) { folder in
                    Button(folder) { move(to: folder) }
                }
            }
            TextField("新しいフォルダ名", text: $name).textFieldStyle(.roundedBorder)
            HStack {
                Button("キャンセル") { dismiss() }
                Spacer()
                Button("作成して移動") { move(to: trimmed) }
                    .disabled(trimmed.isEmpty || trimmed == "メモ")
            }
        }
        .padding()
        .frame(minWidth: 260, minHeight: 260)
    }

    private var trimmed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    private func move(to name: String?) {
        library.updateMetadata(for: note.id, folder: .some(name))
        dismiss()
    }
}
