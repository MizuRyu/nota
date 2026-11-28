import SchedaModel
import SwiftUI

@main
struct SchedaApp: App {
    @State private var launch: Result<Library, any Error>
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
                LibraryView(library: library)
            case .failure(let error):
                Text("保存の層を開けません\n\(String(describing: error))").padding()
            }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase != .active, case .success(let library) = launch { library.flush() }
        }
    }
}

private struct LibraryView: View {
    @Bindable var library: Library

    var body: some View {
        NavigationStack(path: path) {
            List {
                ForEach(library.notes) { note in
                    NavigationLink(value: note.id) { NoteRow(note: note) }
                }
                .onDelete { offsets in
                    let ids = offsets.map { library.notes[$0].id }
                    ids.forEach(library.delete)
                }
            }
            .accountMismatchNotice(library)
            .navigationTitle("メモ")
            .searchable(text: $library.query, placement: .navigationBarDrawer(displayMode: .always), prompt: "検索")
            .navigationDestination(for: NoteID.self) { id in
                NoteEditor(library: library, id: id)
                    .navigationBarTitleDisplayMode(.inline)
            }
            .toolbar {
                ToolbarItemGroup(placement: .bottomBar) {
                    Spacer()
                    Button("新規メモ", systemImage: "square.and.pencil") {
                        Task { await library.attempt(library.newNote) }
                    }
                }
            }
        }
        .failureAlert(library)
    }

    // why: 編集画面への遷移は選択中のメモの ID だけで決まるので、遷移の経路を Library の selection から作る
    private var path: Binding<[NoteID]> {
        Binding(get: { library.selection.map { [$0] } ?? [] }, set: { library.selection = $0.last })
    }
}
