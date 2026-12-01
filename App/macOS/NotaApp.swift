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
    @AppStorage("nota.sidebarWidth") private var sidebarWidth: Double = 260
    @State private var showsSidebar = true
    @State private var dragStartWidth: Double?
    @FocusState private var searching: Bool
    @State private var searchRequest = 0
    @State private var quickCommandRequest = 0

    var body: some View {
        let sections = groupNotes(library.notes, folder: library.folderFilter)
        HStack(spacing: 0) {
            if showsSidebar {
                List {
                    NoteSections(library: library, sections: sections, dateFormat: settings.dateFormat)
                }
                .listStyle(.sidebar)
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
                .frame(width: min(max(sidebarWidth, 180), 520))

                // 判定幅 12pt の掴みやすいリサイズハンドル
                SidebarResizeHandle(
                    width: $sidebarWidth,
                    dragStartWidth: $dragStartWidth,
                    minWidth: 180,
                    maxWidth: 520
                )
            }

            Group {
                if let id = library.selection {
                    NoteEditor(library: library, id: id, quickCommandRequest: quickCommandRequest).id(id)
                } else {
                    Text("メモを選択してください")
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .toolbarBackground(Color(nsColor: .windowBackgroundColor), for: .windowToolbar)
        .toolbarBackground(.visible, for: .windowToolbar)
        .toolbar {
            ToolbarItem(placement: .navigation) {
                Button("サイドバー", systemImage: "sidebar.left") {
                    withAnimation(.easeInOut(duration: 0.16)) { showsSidebar.toggle() }
                }
            }
            ToolbarItem(placement: .navigation) {
                FolderMenu(library: library)
            }
        }
        .focusedSceneValue(\.sidebarActions, SidebarActions.Value(toggle: {
            withAnimation(.easeInOut(duration: 0.16)) { showsSidebar.toggle() }
        }, search: {
            showsSidebar = true
            searchRequest += 1
        }, openQuickCommand: {
            quickCommandRequest += 1
        }, library: library))
        .failureAlert(library)
    }
}

private struct SidebarResizeHandle: View {
    @Binding var width: Double
    @Binding var dragStartWidth: Double?
    let minWidth: Double
    let maxWidth: Double
    @State private var hovering = false

    var body: some View {
        ZStack {
            Color(nsColor: .textBackgroundColor)
            Rectangle()
                .fill(hovering || dragStartWidth != nil ? Color.notaAmber.opacity(0.75) : Color.primary.opacity(0.14))
                .frame(width: hovering || dragStartWidth != nil ? 2 : 1)
            ResizeDragNSView(
                isHovering: $hovering,
                onDragStart: { dragStartWidth = width },
                onDragDelta: { deltaX in
                    let base = dragStartWidth ?? width
                    width = min(max(base + deltaX, minWidth), maxWidth)
                },
                onDragEnd: { dragStartWidth = nil }
            )
        }
        // 左右の AppKit NSView（List / NSTextView）と重ならない独立幅にしてイベント横取りを防ぐ
        .frame(width: 8)
    }
}

/// AppKit の NSTrackingArea・cursorRect・mouseDragged で確実にホバー検知とドラッグリサイズを行う。
/// SwiftUI の負パディングや onHover + NSCursor.push/pop は兄弟 NSView にイベントを奪われやすいため使わない。
private struct ResizeDragNSView: NSViewRepresentable {
    @Binding var isHovering: Bool
    let onDragStart: () -> Void
    let onDragDelta: (Double) -> Void
    let onDragEnd: () -> Void

    func makeNSView(context: Context) -> HandleNSView {
        let view = HandleNSView()
        syncCallbacks(view)
        return view
    }

    func updateNSView(_ nsView: HandleNSView, context: Context) {
        syncCallbacks(nsView)
    }

    private func syncCallbacks(_ view: HandleNSView) {
        view.onHoverChange = { inside in
            DispatchQueue.main.async { isHovering = inside }
        }
        view.onDragStart = onDragStart
        view.onDragDelta = onDragDelta
        view.onDragEnd = onDragEnd
    }

    final class HandleNSView: NSView {
        var onHoverChange: ((Bool) -> Void)?
        var onDragStart: (() -> Void)?
        var onDragDelta: ((Double) -> Void)?
        var onDragEnd: (() -> Void)?
        private var trackingArea: NSTrackingArea?
        private var dragStartScreenX: CGFloat?

        override func updateTrackingAreas() {
            super.updateTrackingAreas()
            if let trackingArea { removeTrackingArea(trackingArea) }
            let area = NSTrackingArea(
                rect: bounds,
                options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect],
                owner: self,
                userInfo: nil
            )
            addTrackingArea(area)
            trackingArea = area
        }

        override func resetCursorRects() {
            addCursorRect(bounds, cursor: .resizeLeftRight)
        }

        override func mouseEntered(with event: NSEvent) {
            onHoverChange?(true)
        }

        override func mouseExited(with event: NSEvent) {
            if dragStartScreenX == nil {
                onHoverChange?(false)
            }
        }

        override func mouseDown(with event: NSEvent) {
            dragStartScreenX = NSEvent.mouseLocation.x
            onDragStart?()
        }

        override func mouseDragged(with event: NSEvent) {
            guard let startX = dragStartScreenX else { return }
            let delta = Double(NSEvent.mouseLocation.x - startX)
            onDragDelta?(delta)
        }

        override func mouseUp(with event: NSEvent) {
            dragStartScreenX = nil
            onDragEnd?()
            let local = convert(event.locationInWindow, from: nil)
            onHoverChange?(bounds.contains(local))
        }
    }
}
