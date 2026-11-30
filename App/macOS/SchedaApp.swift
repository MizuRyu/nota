import AppKit
import SchedaModel
import SwiftUI

@main
struct SchedaApp: App {
    @NSApplicationDelegateAdaptor private var delegate: AppDelegate
    @State private var settings = AppSettings()

    var body: some Scene {
        Window("Nota", id: "main") {
            switch delegate.launch {
            case .success(let session):
                LibraryView(library: session.library, settings: settings)
                    .tint(.orange)
            case .failure(let error):
                Text("保存の層を開けません\n\(String(describing: error))").padding()
            }
        }
        .defaultSize(width: 900, height: 600)
        .commands {
            let session = try? delegate.launch.get()
            CommandGroup(replacing: .newItem) {
                Button("新規メモ") {
                    guard let library = session?.library else { return }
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
            SettingsView(settings: settings)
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
        Text(importer.lastResult)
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
        (try? launch.get())?.library.flush()
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard let session = try? launch.get() else { return .terminateNow }
        session.library.flush()
        Task {
            await session.importer.finish()
            await session.library.written()
            await session.exporter.finish()
            sender.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }
}

private struct LibraryView: View {
    @Bindable var library: Library
    var settings: AppSettings

    var body: some View {
        let sections = groupNotes(library.notes)
        NavigationSplitView {
            List(selection: $library.selection) {
                ForEach(sections) { section in
                    Section(section.title) {
                        ForEach(section.notes) { note in
                            NoteRow(note: note, dateFormat: settings.dateFormat).tag(note.id)
                        }
                    }
                }
            }
            .contextMenu(forSelectionType: NoteID.self) { ids in
                Button("削除") { ids.forEach(library.delete) }
            }
            .onDeleteCommand {
                if let id = library.selection { library.delete(id) }
            }
            .safeAreaInset(edge: .bottom) {
                Text("\(library.notes.count)件のメモ")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
                    .background(.bar)
            }
            .accountMismatchNotice(library)
            .searchable(text: $library.query, placement: .sidebar, prompt: "検索")
            .navigationSplitViewColumnWidth(min: 220, ideal: 280)
        } detail: {
            if let id = library.selection {
                NoteEditor(library: library, id: id).id(id)
            } else {
                Text("メモを選択してください").foregroundStyle(.secondary)
            }
        }
        .failureAlert(library)
    }
}
