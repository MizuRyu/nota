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
                    .onOpenURL { url in
                        if let id = NoteLink.noteID(from: url) { library.selection = id }
                    }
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
    @State private var pinnedExpanded = true
    @FocusState private var searching: Bool

    var body: some View {
        let sections = library.sections
        let totalCount = sections.reduce(0) { $0 + $1.notes.count }
        NavigationStack(path: path) {
            List {
                Section {
                    EmptyView()
                } header: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(library.folderFilter.title)
                            .font(.largeTitle.bold())
                            .foregroundStyle(.primary)
                        Text("\(totalCount)件のメモ")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    .textCase(nil)
                    .padding(.top, 4)
                    .padding(.bottom, 4)
                    .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
                }
                NoteSections(library: library, sections: sections, dateFormat: settings.dateFormat,
                             pinnedExpanded: $pinnedExpanded)
            }
            .listStyle(.insetGrouped)
            .listSectionSpacing(.compact)
            .accountMismatchNotice(library)
            .navigationBarTitleDisplayMode(.inline)
            .navigationDestination(for: Destination.self) { destination in
                switch destination {
                case .todos:
                    TodoList(library: library).navigationTitle("ToDo").navigationBarTitleDisplayMode(.inline)
                case .note(let id):
                    NoteEditor(library: library, id: id).navigationBarTitleDisplayMode(.inline)
                }
            }
            .safeAreaInset(edge: .bottom) {
                HStack(spacing: 12) {
                    HStack(spacing: 8) {
                        Image(systemName: "magnifyingglass")
                            .foregroundStyle(.secondary)
                        TextField("検索", text: $library.query)
                            .focused($searching)
                            .textInputAutocapitalization(.never)
                            .submitLabel(.search)
                        if !library.query.isEmpty {
                            Button {
                                library.query = ""
                            } label: {
                                Image(systemName: "xmark.circle.fill")
                                    .foregroundStyle(.secondary)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(.ultraThinMaterial, in: Capsule())
                    .overlay(Capsule().strokeBorder(.primary.opacity(0.08), lineWidth: 0.5))

                    Button {
                        Task { await library.attempt(library.newNote) }
                    } label: {
                        Image(systemName: "square.and.pencil")
                            .font(.title3)
                            .frame(width: 44, height: 44)
                            .background(.ultraThinMaterial, in: Circle())
                            .overlay(Circle().strokeBorder(.primary.opacity(0.08), lineWidth: 0.5))
                    }
                    .accessibilityLabel("新規メモ")
                }
                .padding(.horizontal, 16)
                .padding(.top, 6)
                .padding(.bottom, 8)
            }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { FolderMenu(library: library) }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("設定", systemImage: "ellipsis.circle") {
                        showingSettings = true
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

    private enum Destination: Hashable {
        case todos, note(NoteID)
    }

    private var path: Binding<[Destination]> {
        Binding(get: {
            var path: [Destination] = library.showsTodos ? [.todos] : []
            if let id = library.selection { path.append(.note(id)) }
            return path
        }, set: { path in
            library.showsTodos = path.first == .todos
            if case .note(let id) = path.last { library.selection = id }
            else { library.selection = nil }
        })
    }
}
