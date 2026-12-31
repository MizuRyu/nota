import NotaModel
import SwiftUI
#if os(macOS)
import AppKit
#else
import UIKit
#endif

enum NoteReference {
    /// エージェントや会話へ貼り付けた際に、Nota のメモであることを明示しつつ一意に特定できる参照文を生成する
    static func copyText(for note: Note) -> String {
        let title = note.body.title.trimmingCharacters(in: .whitespacesAndNewlines)
        let displayTitle = title.isEmpty ? "新規メモ" : title
        let id = note.id.description
        return "Nota のメモ「\(displayTitle)」(id: \(id), uri: nota://notes/\(id))"
    }

    @MainActor
    static func copyToPasteboard(_ note: Note) {
        let text = copyText(for: note)
        #if os(macOS)
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        #else
        UIPasteboard.general.string = text
        #endif
    }
}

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
    @Binding var pinnedExpanded: Bool
    var onSelect: () -> Void = {}
    @State private var moving: Note?

    var body: some View {
        Button {
            library.showTodos()
            #if os(macOS)
            library.isEditorFocused = false
            NSApp.keyWindow?.makeFirstResponder(nil)
            #endif
            onSelect()
        } label: {
            HStack {
                Image(systemName: "checklist").foregroundStyle(Color.notaAmber)
                Text("ToDo").font(.headline)
                Spacer()
                Text("\(library.openTodos.count)").monospacedDigit().foregroundStyle(.secondary)
            }
            #if os(macOS)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(Color.notaAmber.opacity(library.showsTodos ? 0.2 : 0), in: RoundedRectangle(cornerRadius: 8))
            #endif
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        #if os(macOS)
        .listRowInsets(EdgeInsets(top: 1, leading: 8, bottom: 1, trailing: 8))
        #endif
        ForEach(sections) { section in
            Section {
                if section.id != "pinned" || pinnedExpanded {
                    ForEach(section.notes) { note in
                        row(note)
                            .id(note.id)
                            .draggable(NoteReference.copyText(for: note))
                            .contextMenu {
                                copyReference(note)
                                Divider()
                                pin(note)
                                move(note)
                                AutomationLabelMenu(library: library, id: note.id, flag: note.agentFlag)
                                AgentStatusMenu(library: library, id: note.id, status: note.agentStatus)
                                Divider()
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
                    Button { pinnedExpanded.toggle() } label: {
                        HStack {
                            Text(section.title)
                                #if os(iOS)
                                .font(.title3.bold())
                                #else
                                .font(.headline)
                                #endif
                                .foregroundStyle(.primary)
                                #if NOTA_UI_TESTS
                                .background(LayoutProbe(.title))
                                #endif
                            Spacer()
                            Image(systemName: pinnedExpanded ? "chevron.down" : "chevron.right")
                                .font(.subheadline.weight(.semibold))
                                #if NOTA_UI_TESTS
                                .background(LayoutProbe(.chevron))
                                #endif
                                #if os(iOS)
                                .foregroundStyle(Color.notaAmber)
                                #else
                                .foregroundStyle(.secondary)
                                #endif
                        }
                        #if os(macOS)
                        .padding(.trailing, 10)
                        #endif
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    #if NOTA_UI_TESTS
                    .background(LayoutProbe(.button))
                    #endif
                    .textCase(nil)
                    .accessibilityValue(pinnedExpanded ? "展開中" : "折りたたみ中")
                } else {
                    Text(section.title)
                        #if os(iOS)
                        .font(.title3.bold())
                        #else
                        .font(.headline)
                        #endif
                        .foregroundStyle(.primary)
                        .textCase(nil)
                }
            }
        }
        .sheet(item: $moving) { note in MoveFolder(library: library, note: note) }
    }

    @ViewBuilder private func row(_ note: Note) -> some View {
        #if os(iOS)
        Button {
            library.selection = note.id
        } label: {
            NoteRow(note: note, dateFormat: dateFormat, showsFolder: library.folderFilter == .all,
                    origin: ParentLink.originLabel(for: note, targets: library.linkTargets))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        #else
        let selected = library.selection == note.id
        VStack(spacing: 0) {
            NoteRow(
                note: note,
                dateFormat: dateFormat,
                showsFolder: false,
                isSelected: selected,
                isEditorFocused: library.isEditorFocused,
                origin: ParentLink.originLabel(for: note, targets: library.linkTargets)
            )
            if !selected {
                Divider()
                    .opacity(0.35)
                    .padding(.leading, 14)
            }
        }
        .contentShape(Rectangle())
        // Button は押下中のマウスを追跡し、一覧の行ドラッグが始まらなくなるため、クリックの認識で選択する
        .onTapGesture {
            library.selection = note.id
            library.isEditorFocused = false
            NSApp.keyWindow?.makeFirstResponder(nil)
            onSelect()
        }
        .accessibilityAddTraits(.isButton)
        .listRowBackground(Color.clear)
        .listRowSeparator(.hidden)
        .listRowInsets(EdgeInsets(top: 1, leading: 8, bottom: 1, trailing: 8))
        #endif
    }

    private func copyReference(_ note: Note) -> some View {
        Button("メモの参照をコピー", systemImage: "doc.on.doc") {
            NoteReference.copyToPasteboard(note)
        }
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
                    Label { Text(label.name) } icon: { Image.menuSymbol(label.symbol, color: label.color) }.tag(Optional(label.id))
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

/// 対応状況を人が設定・変更・解除するメニュー。sessionLink には触れない
struct AgentStatusMenu: View {
    let library: Library
    let id: NoteID
    let status: AgentStatus?
    var iconOnly: Bool = false

    var body: some View {
        Menu {
            Picker("対応状況", selection: Binding(get: { status }, set: { library.updateMetadata(for: id, agentStatus: .some($0)) })) {
                Text("なし").tag(AgentStatus?.none)
                ForEach(AgentStatus.allCases, id: \.self) { item in
                    Label { Text(item.menuTitle) } icon: { Image.menuSymbol("circle.fill", color: item.color) }.tag(Optional(item))
                }
            }
            .pickerStyle(.inline)
        } label: {
            if iconOnly {
                Image(systemName: status == nil ? "flag" : "flag.fill")
                    .foregroundStyle(status?.color ?? .secondary)
                    .accessibilityLabel(status?.menuTitle ?? "対応状況")
            } else {
                Label(status?.menuTitle ?? "対応状況", systemImage: status == nil ? "flag" : "flag.fill")
            }
        }
        .help(status?.menuTitle ?? "対応状況")
        .tint(status?.color)
    }
}

/// メニューは SF Symbol を単色の型として描き、項目ごとの foregroundStyle を無視して全項目をメニューの tint で塗る。
/// 色を焼き込んだ画像にして、項目ごとの色を残す
extension Image {
    static func menuSymbol(_ name: String, color: Color) -> Image {
        #if os(macOS)
        let symbol = NSImage(systemSymbolName: name, accessibilityDescription: nil)?
            .withSymbolConfiguration(.init(paletteColors: [NSColor(color)]))
        return symbol.map(Image.init(nsImage:)) ?? Image(systemName: name)
        #else
        let symbol = UIImage(systemName: name)?.withTintColor(UIColor(color), renderingMode: .alwaysOriginal)
        return symbol.map(Image.init(uiImage:)) ?? Image(systemName: name)
        #endif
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
                    .disabled(trimmed.isEmpty || trimmed == "メモ" || trimmed == Note.todoFolder)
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
