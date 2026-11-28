import AppIntents

/// ショートカットと Siri から、新規メモの編集画面を前面に開く
struct NewNoteIntent: AppIntent {
    static let title: LocalizedStringResource = "新規メモ"
    static let openAppWhenRun = true

    // why: @Dependency は登録されていない値の参照でアプリを終了させる。保存の層を開けなかった起動には Library が無い
    @MainActor static var library: Library?

    @MainActor
    func perform() async throws -> some IntentResult {
        guard let library = Self.library else { throw LibraryUnavailable() }
        library.newNote()
        return .result()
    }
}

/// ショートカットは、perform が投げた CustomLocalizedStringResourceConvertible のエラーの文字列を失敗として表示する
struct LibraryUnavailable: Error, CustomLocalizedStringResourceConvertible {
    var localizedStringResource: LocalizedStringResource { "保存の層を開けないため、新規メモを作成できません" }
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
