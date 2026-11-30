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
                    .keyboardShortcut("n")
                    .disabled(session == nil)
            }
            CommandGroup(after: .newItem) {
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
            SettingsView(settings: settings, importer: (try? delegate.launch.get())?.importer)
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
        var library: Library
    }
}

private extension FocusedValues {
    var sidebarActions: SidebarActions.Value? {
        get { self[SidebarActions.self] }
        set { self[SidebarActions.self] = newValue }
    }
}

private struct LibraryCommands: Commands {
    let settings: AppSettings
    @FocusedValue(\.sidebarActions) private var actions

    var body: some Commands {
        CommandGroup(after: .sidebar) {
            Button("サイドバーの表示／非表示") { actions?.toggle() }
                .keyboardShortcut("b").disabled(actions == nil)
        }
        CommandGroup(after: .textEditing) {
            Button("メモを検索") { actions?.search() }.keyboardShortcut("f").disabled(actions == nil)
        }
        CommandMenu("メモ") {
            let library = actions?.library
            Button("ピン留めを切り替える") {
                guard let library, let id = library.selection else { return }
                Task { if let note = await library.note(id) { library.updateMetadata(for: id, isPinned: !note.isPinned) } }
            }.keyboardShortcut("p", modifiers: [.command, .shift]).disabled(library?.selection == nil)
            if let library, let id = library.selection {
                AutomationLabelMenu(library: library, id: id, flag: library.notes.first { $0.id == id }?.agentFlag)
                    .environment(settings)
                    .keyboardShortcut("m", modifiers: [.command, .shift])
            }
        }
    }
}

private struct LibraryView: View {
    @Bindable var library: Library
    var settings: AppSettings
    @State private var visibility = NavigationSplitViewVisibility.all
    @FocusState private var searching: Bool
    @State private var searchRequest = 0

    var body: some View {
        let sections = groupNotes(library.notes, folder: library.folderFilter)
        NavigationSplitView(columnVisibility: $visibility) {
            List(selection: $library.selection) {
                NoteSections(library: library, sections: sections, dateFormat: settings.dateFormat)
            }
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
            .navigationSplitViewColumnWidth(min: 220, ideal: 280)
        } detail: {
            if let id = library.selection {
                NoteEditor(library: library, id: id).id(id)
            } else {
                Text("メモを選択してください").foregroundStyle(.secondary)
            }
        }
        .focusedSceneValue(\.sidebarActions, SidebarActions.Value(toggle: {
            visibility = visibility == .detailOnly ? .all : .detailOnly
        }, search: {
            visibility = .all
            searchRequest += 1
        }, library: library))
        .failureAlert(library)
    }
}
