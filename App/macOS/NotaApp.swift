import AppKit
import NotaModel
import SwiftUI

@main
struct NotaApp: App {
    @Environment(\.openWindow) private var openWindow
    @NSApplicationDelegateAdaptor private var delegate: AppDelegate
    @State private var settings = AppSettings()

    var body: some Scene {
        Window("Nota", id: "main") {
            switch delegate.launch {
            case .success(let session):
                LibraryView(library: session.library, settings: settings)
                    .environment(settings)
                    .tint(.notaAmber)
            case .failure(let error):
                Text("保存の層を開けません\n\(String(describing: error))").padding()
            }
        }
        .defaultSize(width: 900, height: 600)
        .commands {
            let session = try? delegate.launch.get()
            LibraryCommands(settings: settings)
            CommandGroup(replacing: .newItem) {
                Button("新規メモ") {
                    guard let library = session?.library else { return }
                    openWindow(id: "main")
                    Task { await library.attempt(library.newNote) }
                }
                    .optionalKeyboardShortcut(settings.binding(for: .newNote))
                    .disabled(session == nil)
            }
            CommandGroup(after: .newItem) {
                Button("書式サンプルメモを作成") {
                    guard let library = session?.library else { return }
                    openWindow(id: "main")
                    Task { await library.attempt(library.newSampleNote) }
                }
                .disabled(session == nil)
                Divider()
                if let importer = session?.importer {
                    ImportCommand(importer: importer)
                } else {
                    Button("Apple メモから取り込む") {}.disabled(true)
                }
                Divider()
                Button("書き出し") { Task { await session?.exporter.run() } }
                    .disabled(session == nil)
                if let exporter = session?.exporter {
                    ExportStatus(exporter: exporter)
                }
            }
        }
        Settings {
            let session = try? delegate.launch.get()
            SettingsView(
                settings: settings,
                importer: session?.importer,
                exportStatus: session?.exporter.lastResult,
                onExportNow: session.map { s in { await s.exporter.run() } }
            )
            .tint(.notaAmber)
        }
    }
}

private struct ExportStatus: View {
    let exporter: Exporter

    var body: some View {
        Text(exporter.lastResult)
    }
}

private struct ImportCommand: View {
    let importer: AppleNotesImporter

    var body: some View {
        Button("Apple メモから取り込む") { Task { await importer.run() } }
            .disabled(importer.isRunning)
        Text(importer.isRunning ? "取り込み中…" : importer.lastResult)
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    let launch = Result { () throws -> (library: Library, exporter: Exporter, importer: AppleNotesImporter) in
        let library = try Library.open()
        library.seedViewerSampleIfNeeded()
        let exporter = Exporter(store: library.store, root: Exporter.root)
        let importer = AppleNotesImporter(library: library)
        library.didWrite = { exporter.schedule() }
        NewNoteIntent.library = library
        return (library, exporter, importer)
    }

    func applicationWillResignActive(_ notification: Notification) {
        (try? launch.get())?.library.deactivate()
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard let session = try? launch.get() else { return .terminateNow }
        session.library.deactivate()
        Task {
            await session.importer.finish()
            await session.library.written()
            await session.exporter.finish()
            sender.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }
}

private struct SidebarActions: FocusedValueKey {
    struct Value {
        var toggle: () -> Void
        var search: () -> Void
        var openQuickCommand: () -> Void
        var library: Library
    }
}

private extension FocusedValues {
    var sidebarActions: SidebarActions.Value? {
        get { self[SidebarActions.self] }
        set { self[SidebarActions.self] = newValue }
    }
}

private extension View {
    @ViewBuilder
    func optionalKeyboardShortcut(_ binding: ShortcutBinding?) -> some View {
        if let binding, let key = binding.swiftUIKey {
            keyboardShortcut(key, modifiers: binding.swiftUIModifiers)
        } else {
            self
        }
    }
}

private struct LibraryCommands: Commands {
    let settings: AppSettings
    @FocusedValue(\.sidebarActions) private var actions

    var body: some Commands {
        CommandGroup(after: .sidebar) {
            Button("サイドバーの表示／非表示") { actions?.toggle() }
                .optionalKeyboardShortcut(settings.binding(for: .toggleSidebar))
                .disabled(actions == nil)
        }
        CommandGroup(after: .textEditing) {
            Button("メモを検索") { actions?.search() }
                .optionalKeyboardShortcut(settings.binding(for: .searchNotes))
                .disabled(actions == nil)
            Button("クイックコマンドを開く") { actions?.openQuickCommand() }
                .optionalKeyboardShortcut(settings.binding(for: .quickCommand))
                .disabled(actions?.library.selection == nil)
        }
        CommandMenu("メモ") {
            let library = actions?.library
            Button("メモの参照をコピー") {
                guard let library, let id = library.selection,
                      let note = library.notes.first(where: { $0.id == id }) else { return }
                NoteReference.copyToPasteboard(note)
            }
            .disabled(library?.selection == nil)
            Button("ピン留めを切り替える") {
                guard let library, let id = library.selection else { return }
                Task { if let note = await library.note(id) { library.updateMetadata(for: id, isPinned: !note.isPinned) } }
            }
            .optionalKeyboardShortcut(settings.binding(for: .togglePin))
            .disabled(library?.selection == nil)

            Divider()

            ForEach(Array(settings.automationLabels.enumerated()), id: \.offset) { slot, label in
                let shortcutAction: AppShortcutAction = slot == 0 ? .label1 : (slot == 1 ? .label2 : .label3)
                Button("ラベル「\(label.name)」を切替") {
                    guard let library, let id = library.selection else { return }
                    let current = library.notes.first { $0.id == id }?.agentFlag
                    library.updateMetadata(for: id, agentFlag: .some(current == label.id ? nil : label.id))
                }
                .optionalKeyboardShortcut(settings.binding(for: shortcutAction))
                .disabled(library?.selection == nil)
            }
            Button("ラベルを解除") {
                guard let library, let id = library.selection else { return }
                library.updateMetadata(for: id, agentFlag: .some(nil))
            }
            .optionalKeyboardShortcut(settings.binding(for: .clearLabel))
            .disabled(library?.selection == nil)
        }
    }
}

private struct LibraryView: View {
    @Bindable var library: Library
    var settings: AppSettings
    @State private var visibility = NavigationSplitViewVisibility.all
    @FocusState private var searching: Bool
    @State private var searchRequest = 0
    @State private var quickCommandRequest = 0

    var body: some View {
        let sections = groupNotes(library.notes, folder: library.folderFilter)
        NavigationSplitView(columnVisibility: $visibility) {
            List {
                NoteSections(library: library, sections: sections, dateFormat: settings.dateFormat)
            }
            .listStyle(.sidebar)
            .toolbar { FolderMenu(library: library) }
            .onDeleteCommand {
                if let id = library.selection { library.delete(id) }
            }
            .safeAreaInset(edge: .top) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(library.folderFilter.title).font(.title2.bold())
                    Text("\(sections.reduce(0) { $0 + $1.notes.count })件のメモ").font(.caption).foregroundStyle(.secondary)
                    HStack(spacing: 6) {
                        Image(systemName: "magnifyingglass").foregroundStyle(.secondary).accessibilityHidden(true)
                        TextField("検索", text: $library.query).textFieldStyle(.plain)
                            .focused($searching)
                            .onChange(of: searchRequest) { searching = true }
                            .onAppear { if searchRequest != 0 { searching = true } }
                    }
                    .padding(6).background(.quaternary, in: RoundedRectangle(cornerRadius: 6))
                }.padding(12)
            }
            .accountMismatchNotice(library)
            .navigationSplitViewColumnWidth(min: 180, ideal: 260, max: 520)
        } detail: {
            if let id = library.selection {
                NoteEditor(library: library, id: id, quickCommandRequest: quickCommandRequest).id(id)
            } else {
                Text("メモを選択してください").foregroundStyle(.secondary)
            }
        }
        .focusedSceneValue(\.sidebarActions, SidebarActions.Value(toggle: {
            visibility = visibility == .detailOnly ? .all : .detailOnly
        }, search: {
            visibility = .all
            searchRequest += 1
        }, openQuickCommand: {
            quickCommandRequest += 1
        }, library: library))
        .failureAlert(library)
    }
}
