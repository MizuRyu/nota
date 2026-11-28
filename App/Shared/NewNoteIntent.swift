import AppIntents

/// ショートカットと Siri から、新規メモの編集画面を前面に開く
struct NewNoteIntent: AppIntent {
    static let title: LocalizedStringResource = "新規メモ"
    static let openAppWhenRun = true

    @Dependency var library: Library

    @MainActor
    func perform() async throws -> some IntentResult {
        library.newNote()
        return .result()
    }
}

struct SchedaShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: NewNoteIntent(),
            phrases: ["\(.applicationName)で新規メモ", "\(.applicationName)にメモを書く"],
            shortTitle: "新規メモ",
            systemImageName: "square.and.pencil")
    }
}
