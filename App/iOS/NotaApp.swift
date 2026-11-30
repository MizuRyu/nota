import NotaModel
import SwiftUI

@main
struct NotaApp: App {
    @State private var launch: Result<Library, any Error>
    @State private var settings = AppSettings()
    @Environment(\.scenePhase) private var scenePhase

    // why: ショートカットがアプリを起動した場合、NewNoteIntent の実行より先に Library を設定する
    init() {
        let launch = Result { try Library.open() }
        if case .success(let library) = launch { NewNoteIntent.library = library }
        _launch = State(initialValue: launch)
    }

    var body: some Scene {
        WindowGroup {
            switch launch {
            case .success(let library):
                LibraryView(library: library, settings: settings)
                    .environment(settings)
                    .tint(.notaAmber)
            case .failure(let error):
                Text("保存の層を開けません\n\(String(describing: error))").padding()
            }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase != .active, case .success(let library) = launch { library.deactivate() }
        }
    }
}

private struct LibraryView: View {
    @Bindable var library: Library
    var settings: AppSettings
    @State private var showingSettings = false

    var body: some View {
        let sections = groupNotes(library.notes, folder: library.folderFilter)
        NavigationStack(path: path) {
            List {
                NoteSections(library: library, sections: sections, dateFormat: settings.dateFormat)
            }
            .listStyle(.insetGrouped)
            .accountMismatchNotice(library)
            .navigationTitle(library.folderFilter.title)
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $library.query, placement: .navigationBarDrawer(displayMode: .always), prompt: "検索")
            .navigationDestination(for: NoteID.self) { id in
                NoteEditor(library: library, id: id)
                    .navigationBarTitleDisplayMode(.inline)
            }
            .toolbar {
                ToolbarItem(placement: .principal) {
                    VStack(spacing: 0) {
                        Text(library.folderFilter.title).font(.headline)
                        Text("\(sections.reduce(0) { $0 + $1.notes.count })件のメモ").font(.caption2).foregroundStyle(.secondary)
                    }
                }
                ToolbarItem(placement: .topBarLeading) { FolderMenu(library: library) }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("設定", systemImage: "ellipsis.circle") {
                        showingSettings = true
                    }
                }
                ToolbarItemGroup(placement: .bottomBar) {
                    Spacer()
                    Button("新規メモ", systemImage: "square.and.pencil") {
                        Task { await library.attempt(library.newNote) }
                    }
                }
            }
            .sheet(isPresented: $showingSettings) {
                NavigationStack {
                    SettingsView(settings: settings)
                        .toolbar {
                            ToolbarItem(placement: .confirmationAction) {
                                Button("完了") { showingSettings = false }
                            }
                        }
                }
                .presentationDetents([.medium, .large])
            }
        }
        .failureAlert(library)
    }

    // why: 編集画面への遷移は選択中のメモの ID だけで決まるので、遷移の経路を Library の selection から作る
    private var path: Binding<[NoteID]> {
        Binding(get: { library.selection.map { [$0] } ?? [] }, set: { library.selection = $0.last })
    }
}
