import AppKit
import NotaModel
import os
import SwiftUI

@main
struct NotaApp: App {
    @Environment(\.openWindow) private var openWindow
    @NSApplicationDelegateAdaptor private var delegate: AppDelegate
    private var settings: AppSettings { delegate.settings }

    var body: some Scene {
        Window("Nota", id: "main") {
            switch delegate.launch {
            case .success(let session):
                LibraryView(library: session.library, settings: settings)
                    .environment(settings)
                    .tint(.notaAmber)
                    .onOpenURL { url in
                        if let id = NoteLink.noteID(from: url) { session.library.selection = id }
                    }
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
    private static let log = Logger(subsystem: "nota", category: "mcp")
    // why: IPC の要求が、画面と同じ「MCP 書き込みを許可」の現在値を実行の直前に照合するため、設定を委譲先が所有する
    let settings = AppSettings()
    private var mcpServer: MCPServer?
    let launch = Result { () throws -> (library: Library, exporter: Exporter, importer: AppleNotesImporter) in
        let library = try Library.open()
        library.seedViewerSampleIfNeeded()
        let exporter = Exporter(store: library.store, root: Exporter.root)
        let importer = AppleNotesImporter(library: library)
        library.didWrite = { exporter.schedule() }
        NewNoteIntent.library = library
        return (library, exporter, importer)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard let session = try? launch.get() else { return }
        let library = session.library
        // 起動時に最新のエクスポート形式へ同期する。内容が変わらないファイルは更新されない
        session.exporter.schedule()
        let settings = settings
        do {
            mcpServer = try MCPServer(path: MCPServer.path) { request in
                await MCPRequest.respond(to: request, library: library) { settings.mcpAllowWrite }
            }
        } catch {
            Self.log.error("MCP のソケットを開始できない: \(String(describing: error), privacy: .public)")
        }
    }

    func applicationWillResignActive(_ notification: Notification) {
        (try? launch.get())?.library.deactivate()
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        mcpServer?.stop()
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
            Button("ToDo に戻る") { actions?.library.showTodos() }
                .optionalKeyboardShortcut(settings.binding(for: .backToTodos))
                .disabled(actions?.library.showsTodos != true || actions?.library.selection == nil)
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
