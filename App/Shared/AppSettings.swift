import Foundation
import Observation
import SwiftUI
#if os(macOS)
import AppKit
#endif

enum DateDisplayFormat: String, CaseIterable, Identifiable, Sendable {
    case relative
    case ymdSlash
    case iso
    case ymdTime

    var id: String { rawValue }

    var label: String {
        switch self {
        case .relative: "標準（今日・曜日・年月日）"
        case .ymdSlash: "年月日（2026/11/30）"
        case .iso: "ISO（2026-11-30）"
        case .ymdTime: "日時（2026/11/30 16:15）"
        }
    }

    func format(_ date: Date, now: Date = .now, calendar: Calendar = .current, locale: Locale = .current) -> String {
        switch self {
        case .relative:
            if calendar.isDate(date, inSameDayAs: now) {
                return Self.formattedNumeric(date, format: "HH:mm", timeZone: calendar.timeZone)
            }
            let startOfToday = calendar.startOfDay(for: now)
            if let sevenDaysAgo = calendar.date(byAdding: .day, value: -6, to: startOfToday),
               date >= sevenDaysAgo, date < startOfToday {
                return Self.formattedLocalized(date, format: "EEEE", calendar: calendar, locale: locale)
            }
            return Self.formattedNumeric(date, format: "yyyy/MM/dd", timeZone: calendar.timeZone)
        case .ymdSlash:
            return Self.formattedNumeric(date, format: "yyyy/MM/dd", timeZone: calendar.timeZone)
        case .iso:
            return Self.formattedNumeric(date, format: "yyyy-MM-dd", timeZone: calendar.timeZone)
        case .ymdTime:
            return Self.formattedNumeric(date, format: "yyyy/MM/dd HH:mm", timeZone: calendar.timeZone)
        }
    }

    // 端末の和暦設定や 12 時間表記設定で数値書式が崩れないよう、グレゴリオ暦 + en_US_POSIX で固定する
    private static func formattedNumeric(_ date: Date, format: String, timeZone: TimeZone) -> String {
        var gregorian = Calendar(identifier: .gregorian)
        gregorian.timeZone = timeZone
        let formatter = DateFormatter()
        formatter.calendar = gregorian
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = timeZone
        formatter.dateFormat = format
        return formatter.string(from: date)
    }

    private static func formattedLocalized(_ date: Date, format: String, calendar: Calendar, locale: Locale) -> String {
        let formatter = DateFormatter()
        formatter.calendar = calendar
        formatter.locale = locale
        formatter.timeZone = calendar.timeZone
        formatter.dateFormat = format
        return formatter.string(from: date)
    }
}

enum NoteStartStyle: String, CaseIterable, Identifiable, Sendable {
    case title
    case body

    var id: String { rawValue }

    var label: String {
        switch self {
        case .title: "タイトル"
        case .body: "本文"
        }
    }
}

enum ActionRingSensitivity: String, CaseIterable, Identifiable, Sendable {
    case high
    case medium
    case low

    var id: String { rawValue }

    var label: String {
        switch self {
        case .high: "高い（短い動きで反応）"
        case .medium: "標準"
        case .low: "低い（しっかり動かして反応）"
        }
    }

    var activationDistance: CGFloat {
        switch self {
        case .high: 14
        case .medium: 22
        case .low: 34
        }
    }

    var tapThreshold: CGFloat {
        switch self {
        case .high: 8
        case .medium: 10
        case .low: 12
        }
    }

    var ringRadius: CGFloat {
        switch self {
        case .high: 68
        case .medium: 76
        case .low: 86
        }
    }
}

enum EditorLineSpacing: String, CaseIterable, Identifiable, Sendable {
    case compact
    case standard
    case relaxed

    var id: String { rawValue }

    var label: String {
        switch self {
        case .compact: "狭い"
        case .standard: "標準（Linear 風）"
        case .relaxed: "広い"
        }
    }

    var points: CGFloat {
        switch self {
        case .compact: 2
        case .standard: 6
        case .relaxed: 10
        }
    }
}

enum EditorLetterSpacing: String, CaseIterable, Identifiable, Sendable {
    case tight
    case normal
    case wide

    var id: String { rawValue }

    var label: String {
        switch self {
        case .tight: "詰める"
        case .normal: "標準"
        case .wide: "広い"
        }
    }

    var kern: CGFloat {
        switch self {
        case .tight: 0.0
        case .normal: 0.3
        case .wide: 0.7
        }
    }
}

enum QuickCommandAction: Codable, Hashable, Sendable {
    case insertText(String)
    case linePrefix(String)
    case toggleDone
    case setLabel(Int)
    case clearLabel
    case togglePin
    /// 選択範囲を新規メモへ切り出し、元の場所にリンクを残す
    case extractSelection

    var kindLabel: String {
        switch self {
        case .insertText: "テキスト挿入"
        case .linePrefix: "行頭書式"
        case .toggleDone: "完了タスク切替"
        case .setLabel: "ラベル付与"
        case .clearLabel: "ラベル解除"
        case .togglePin: "ピン留め切替"
        case .extractSelection: "選択を切り出し"
        }
    }
}

struct QuickCommand: Codable, Hashable, Identifiable, Sendable {
    var id: UUID
    var keyword: String
    var title: String
    var symbol: String
    var action: QuickCommandAction

    init(id: UUID = UUID(), keyword: String, title: String, symbol: String, action: QuickCommandAction) {
        self.id = id
        self.keyword = keyword
        self.title = title
        self.symbol = symbol
        self.action = action
    }

    static let defaults: [Self] = [
        Self(keyword: "h1", title: "見出し 1", symbol: "textformat.size.larger", action: .linePrefix("# ")),
        Self(keyword: "h2", title: "見出し 2", symbol: "textformat.size", action: .linePrefix("## ")),
        Self(keyword: "h3", title: "見出し 3", symbol: "textformat.size.smaller", action: .linePrefix("### ")),
        Self(keyword: "todo", title: "チェックリスト", symbol: "checklist", action: .linePrefix("- [ ] ")),
        Self(keyword: "done", title: "完了タスク", symbol: "checkmark.circle", action: .toggleDone),
        Self(keyword: "list", title: "箇条書き", symbol: "list.bullet", action: .linePrefix("- ")),
        Self(keyword: "num", title: "番号付きリスト", symbol: "list.number", action: .linePrefix("1. ")),
        Self(keyword: "quote", title: "引用", symbol: "text.quote", action: .linePrefix("> ")),
        Self(keyword: "code", title: "コードブロック", symbol: "chevron.left.forwardslash.chevron.right", action: .insertText("```\n\n```")),
        Self(keyword: "hr", title: "区切り線", symbol: "minus", action: .insertText("---\n")),
        Self(keyword: "extract", title: "新規メモへ切り出す", symbol: "arrow.up.right.square", action: .extractSelection),
        Self(keyword: "label1", title: "ラベル 1 を切替", symbol: "sparkles", action: .setLabel(0)),
        Self(keyword: "label2", title: "ラベル 2 を切替", symbol: "bolt.fill", action: .setLabel(1)),
        Self(keyword: "label3", title: "ラベル 3 を切替", symbol: "tag.fill", action: .setLabel(2)),
        Self(keyword: "unlabel", title: "ラベルを解除", symbol: "tag.slash", action: .clearLabel),
        Self(keyword: "pin", title: "ピン留め切替", symbol: "pin", action: .togglePin),
    ]

    func displayTitle(labels: [AutomationLabel]) -> String {
        if case .setLabel(let slot) = action, labels.indices.contains(slot) {
            return "ラベル: \(labels[slot].name)"
        }
        return title
    }

    func displaySymbol(labels: [AutomationLabel]) -> String {
        if case .setLabel(let slot) = action, labels.indices.contains(slot) {
            return labels[slot].symbol
        }
        return symbol
    }

    func matches(_ query: String, labels: [AutomationLabel]) -> Bool {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !q.isEmpty else { return true }
        return keyword.lowercased().contains(q)
            || title.lowercased().contains(q)
            || displayTitle(labels: labels).lowercased().contains(q)
    }

    static func valid(_ command: Self) -> Bool {
        let kw = command.keyword.trimmingCharacters(in: .whitespacesAndNewlines)
        let title = command.title.trimmingCharacters(in: .whitespacesAndNewlines)
        return !kw.isEmpty && !title.isEmpty && kw.rangeOfCharacter(from: .whitespacesAndNewlines) == nil
    }
}

enum AppShortcutAction: String, CaseIterable, Identifiable, Codable, Sendable {
    case newNote
    case searchNotes
    case toggleSidebar
    case togglePin
    case quickCommand
    case backToTodos
    case label1
    case label2
    case label3
    case clearLabel
    case bold
    case strikethrough
    case inlineCode
    case heading1
    case heading2
    case heading3
    case checklist
    case toggleDone
    case bulletList
    case orderedList
    case quote
    case extractSelection

    /// 本文の書式を変える操作。編集画面にフォーカスがある間だけ働き、メニューの同じキー（`⌘X` など）より優先する
    static let editing: [Self] = [.bold, .strikethrough, .inlineCode, .heading1, .heading2, .heading3, .checklist, .toggleDone,
                                  .bulletList, .orderedList, .quote, .extractSelection]
    static let general = allCases.filter { !editing.contains($0) }

    var id: String { rawValue }

    var title: String {
        switch self {
        case .newNote: "新規メモ"
        case .searchNotes: "メモを検索"
        case .toggleSidebar: "サイドバーの表示／非表示"
        case .togglePin: "ピン留め切替"
        case .quickCommand: "クイックコマンドを開く"
        case .backToTodos: "ToDo に戻る"
        case .label1: "ラベル 1 を切替"
        case .label2: "ラベル 2 を切替"
        case .label3: "ラベル 3 を切替"
        case .clearLabel: "ラベルを解除"
        case .bold: "太字"
        case .strikethrough: "取り消し線"
        case .inlineCode: "コード"
        case .heading1: "見出し 1"
        case .heading2: "見出し 2"
        case .heading3: "見出し 3"
        case .checklist: "チェックリスト"
        case .toggleDone: "完了タスク切替"
        case .bulletList: "箇条書き"
        case .orderedList: "番号付きリスト"
        case .quote: "引用"
        case .extractSelection: "選択範囲を新規メモへ切り出す"
        }
    }

    /// nil は、初期設定ではキーを割り当てない操作
    var defaultBinding: ShortcutBinding? {
        switch self {
        case .newNote: ShortcutBinding(key: "n", command: true)
        case .searchNotes: ShortcutBinding(key: "f", command: true)
        case .toggleSidebar: ShortcutBinding(key: "b", command: true)
        case .togglePin: ShortcutBinding(key: "p", command: true, shift: true)
        case .quickCommand: ShortcutBinding(key: "k", command: true)
        case .backToTodos: ShortcutBinding(key: "[", command: true)
        case .label1: ShortcutBinding(key: "1", command: true, option: true)
        case .label2: ShortcutBinding(key: "2", command: true, option: true)
        case .label3: ShortcutBinding(key: "3", command: true, option: true)
        case .clearLabel: ShortcutBinding(key: "0", command: true, option: true)
        case .bold: ShortcutBinding(key: "b", command: true, shift: true)
        case .strikethrough: ShortcutBinding(key: "x", command: true, shift: true)
        case .inlineCode: ShortcutBinding(key: "e", command: true)
        case .heading1: ShortcutBinding(key: "1", command: true, control: true)
        case .heading2: ShortcutBinding(key: "2", command: true, control: true)
        case .heading3: ShortcutBinding(key: "3", command: true, control: true)
        case .checklist: ShortcutBinding(key: "l", command: true, shift: true)
        case .toggleDone: ShortcutBinding(key: "u", command: true, shift: true)
        case .extractSelection: ShortcutBinding(key: "e", command: true, shift: true)
        case .bulletList, .orderedList, .quote: nil
        }
    }
}

struct ShortcutBinding: Codable, Hashable, Sendable {
    var key: String
    var command: Bool
    var shift: Bool
    var option: Bool
    var control: Bool

    init(key: String, command: Bool = false, shift: Bool = false, option: Bool = false, control: Bool = false) {
        self.key = key.lowercased()
        self.command = command
        self.shift = shift
        self.option = option
        self.control = control
    }

    var isValid: Bool {
        guard key.count == 1, (command || control || option),
              let scalar = key.unicodeScalars.first, key.unicodeScalars.count == 1 else { return false }
        // 制御文字・空白・macOS ファンクションキー（私用領域 0xE000...0xF8FF）を除外する
        if CharacterSet.controlCharacters.contains(scalar) || CharacterSet.whitespacesAndNewlines.contains(scalar) {
            return false
        }
        if (0xE000...0xF8FF).contains(scalar.value) {
            return false
        }
        return true
    }

    var displayString: String {
        var result = ""
        if control { result += "⌃" }
        if option { result += "⌥" }
        if shift { result += "⇧" }
        if command { result += "⌘" }
        result += key.uppercased()
        return result
    }

    #if os(macOS)
    /// `⇧⌘8` のように Shift で文字が変わるキーは、変わる前と後のどちらの文字で登録していても一致させる
    func matches(_ event: NSEvent) -> Bool {
        let flags = event.modifierFlags.intersection([.command, .shift, .option, .control])
        return flags.contains(.command) == command && flags.contains(.shift) == shift
            && flags.contains(.option) == option && flags.contains(.control) == control
            && [event.charactersIgnoringModifiers, event.characters(byApplyingModifiers: [])].contains { $0?.lowercased() == key }
    }
    #endif

    var swiftUIKey: KeyEquivalent? {
        guard let ch = key.first else { return nil }
        return KeyEquivalent(ch)
    }

    var swiftUIModifiers: EventModifiers {
        var modifiers: EventModifiers = []
        if command { modifiers.insert(.command) }
        if shift { modifiers.insert(.shift) }
        if option { modifiers.insert(.option) }
        if control { modifiers.insert(.control) }
        return modifiers
    }
}

struct AutomationLabel: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var symbol: String
    var colorName: String

    static let presets = [
        Self(id: "label1", name: "label1", symbol: "sparkles", colorName: "紫"),
        Self(id: "label2", name: "label2", symbol: "bolt.fill", colorName: "青"),
        Self(id: "label3", name: "label3", symbol: "tag.fill", colorName: "緑"),
    ]
    static let symbols = ["sparkles", "bolt.fill", "tag.fill", "tray.fill", "bookmark.fill", "star.fill"]
    static let colors: [String: Color] = ["紫": .purple, "青": .blue, "緑": .green, "橙": .orange, "赤": .red] // ui-lint-allow:[raw-color] ユーザーが名称で選択するラベル色の定義
    var color: Color { Self.colors[colorName] ?? .secondary }

    static func valid(_ labels: [Self]) -> Bool {
        labels.count == presets.count && Set(labels.map(\.id)).count == labels.count && labels.allSatisfy {
            !$0.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !$0.id.isEmpty &&
            $0.id == $0.id.trimmingCharacters(in: .whitespacesAndNewlines) && $0.id.utf8.count <= 255 &&
            $0.id.rangeOfCharacter(from: .controlCharacters) == nil
        }
    }

    static func decode(_ data: Data?) -> [Self]? {
        guard let data, let labels = try? JSONDecoder().decode([Self].self, from: data), valid(labels) else { return nil }
        return labels
    }
}

/// 日付書式などのアプリ設定。CloudKit 有効時は NSUbiquitousKeyValueStore で iPhone と Mac 間に同期し、
/// 無効なビルドではローカルの UserDefaults にのみ保存する
@MainActor @Observable
final class AppSettings {
    static let dateFormatKey = "nota.dateDisplayFormat"
    static let startStyleKey = "nota.startStyle"
    static let tabIndentSpacesKey = "nota.tabIndentSpaces"
    static let showActionRingKey = "nota.showActionRing"
    static let actionRingSensitivityKey = "nota.actionRingSensitivity"
    static let editorLineSpacingKey = "nota.editorLineSpacing"
    static let editorLetterSpacingKey = "nota.editorLetterSpacing"
    static let commandTriggerKey = "nota.commandTrigger"
    static let quickCommandsKey = "nota.quickCommands"
    static let shortcutsKey = "nota.shortcuts"
    static let editingShortcutsKey = "nota.editingShortcuts"
    static let mcpAllowWriteKey = "nota.mcpAllowWrite"
    static let mcpBinaryPathKey = "nota.mcpBinaryPath"

    private static let labelsKey = "nota.automationLabels"

    private(set) var automationLabels: [AutomationLabel] {
        didSet {
            guard oldValue != automationLabels, let data = try? JSONEncoder().encode(automationLabels) else { return }
            persist(data, forKey: Self.labelsKey, sync: true)
        }
    }

    func setLabel(_ label: AutomationLabel, at slot: Int) {
        var labels = automationLabels
        labels[slot] = label
        if AutomationLabel.valid(labels) { automationLabels = labels }
    }

    // 設定にない既存 ID も、書き換えずに表示・解除できる。
    func label(for flag: String?) -> AutomationLabel? {
        flag.map { id in automationLabels.first { $0.id == id }
            ?? AutomationLabel(id: id, name: id, symbol: "tag", colorName: "") }
    }

    var dateFormat: DateDisplayFormat {
        didSet {
            guard dateFormat != oldValue else { return }
            persist(dateFormat.rawValue, forKey: Self.dateFormatKey, sync: true)
        }
    }

    var startStyle: NoteStartStyle {
        didSet {
            guard startStyle != oldValue else { return }
            persist(startStyle.rawValue, forKey: Self.startStyleKey, sync: true)
        }
    }

    var tabIndentSpaces: Int {
        didSet {
            let clamped = (tabIndentSpaces == 4) ? 4 : 2
            if tabIndentSpaces != clamped {
                tabIndentSpaces = clamped
                return
            }
            guard tabIndentSpaces != oldValue else { return }
            persist(tabIndentSpaces, forKey: Self.tabIndentSpacesKey, sync: true)
        }
    }

    var showActionRing: Bool {
        didSet {
            guard showActionRing != oldValue else { return }
            persist(showActionRing, forKey: Self.showActionRingKey, sync: true)
        }
    }

    var actionRingSensitivity: ActionRingSensitivity {
        didSet {
            guard actionRingSensitivity != oldValue else { return }
            persist(actionRingSensitivity.rawValue, forKey: Self.actionRingSensitivityKey, sync: true)
        }
    }

    var editorLineSpacing: EditorLineSpacing {
        didSet {
            guard editorLineSpacing != oldValue else { return }
            persist(editorLineSpacing.rawValue, forKey: Self.editorLineSpacingKey, sync: true)
        }
    }

    var editorLetterSpacing: EditorLetterSpacing {
        didSet {
            guard editorLetterSpacing != oldValue else { return }
            persist(editorLetterSpacing.rawValue, forKey: Self.editorLetterSpacingKey, sync: true)
        }
    }

    var commandTrigger: String {
        didSet {
            let trimmed = commandTrigger.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.count != 1 {
                commandTrigger = oldValue
                return
            }
            if commandTrigger != trimmed {
                commandTrigger = trimmed
                return
            }
            guard commandTrigger != oldValue else { return }
            persist(commandTrigger, forKey: Self.commandTriggerKey, sync: true)
        }
    }

    private(set) var quickCommands: [QuickCommand] {
        didSet {
            guard oldValue != quickCommands, let data = try? JSONEncoder().encode(quickCommands) else { return }
            persist(data, forKey: Self.quickCommandsKey, sync: true)
        }
    }

    func upsertQuickCommand(_ command: QuickCommand) {
        guard QuickCommand.valid(command) else { return }
        if let index = quickCommands.firstIndex(where: { $0.id == command.id }) {
            quickCommands[index] = command
        } else {
            quickCommands.append(command)
        }
    }

    func removeQuickCommand(id: UUID) {
        quickCommands.removeAll { $0.id == id }
    }

    func resetQuickCommands() {
        quickCommands = QuickCommand.defaults
    }

    private(set) var shortcuts: [AppShortcutAction: ShortcutBinding] {
        didSet {
            guard oldValue != shortcuts else { return }
            // why: 書式の操作を知らない版は、知らない操作を含む辞書を読めず全体を初期設定に戻す。キーを分けて、その版の設定を守る
            for (key, actions) in [(Self.shortcutsKey, AppShortcutAction.general), (Self.editingShortcutsKey, AppShortcutAction.editing)] {
                let part = shortcuts.filter { actions.contains($0.key) }
                guard part != oldValue.filter({ actions.contains($0.key) }), let data = try? JSONEncoder().encode(part) else { continue }
                persist(data, forKey: key, sync: true)
            }
        }
    }

    func binding(for action: AppShortcutAction) -> ShortcutBinding? {
        shortcuts[action]
    }

    func setShortcut(_ binding: ShortcutBinding?, for action: AppShortcutAction) {
        if let binding {
            guard binding.isValid else { return }
            var updated = shortcuts
            // 他のアクションと同じキーが割り当てられていれば解除して衝突を防ぐ
            for (other, existing) in updated where other != action && existing == binding {
                updated.removeValue(forKey: other)
            }
            updated[action] = binding
            shortcuts = updated
        } else {
            var updated = shortcuts
            updated.removeValue(forKey: action)
            shortcuts = updated
        }
    }

    func resetShortcuts() {
        shortcuts = Self.defaultShortcuts
    }

    static var defaultShortcuts: [AppShortcutAction: ShortcutBinding] {
        Dictionary(uniqueKeysWithValues: AppShortcutAction.allCases.compactMap { action in action.defaultBinding.map { (action, $0) } })
    }

    /// 保存していない側は初期設定にする。初期設定のキーが、変更済みのキーと重なるときは割り当てない
    private static func mergedShortcuts(general: [AppShortcutAction: ShortcutBinding]?,
                                        editing: [AppShortcutAction: ShortcutBinding]?) -> [AppShortcutAction: ShortcutBinding] {
        let general = general ?? defaultShortcuts.filter { AppShortcutAction.general.contains($0.key) && editing?.values.contains($0.value) != true }
        let editing = editing ?? defaultShortcuts.filter { AppShortcutAction.editing.contains($0.key) }
        return general.merging(editing.filter { !general.values.contains($0.value) }) { current, _ in current }
    }

    var mcpAllowWrite: Bool {
        didSet {
            guard mcpAllowWrite != oldValue else { return }
            defaults.set(mcpAllowWrite, forKey: Self.mcpAllowWriteKey)
        }
    }

    var mcpBinaryPath: String {
        didSet {
            guard mcpBinaryPath != oldValue else { return }
            defaults.set(mcpBinaryPath, forKey: Self.mcpBinaryPathKey)
        }
    }

    static var defaultMCPBinaryPath: String {
        #if os(macOS)
        FileManager.default.homeDirectoryForCurrentUser.appending(path: ".local/bin/nota-mcp").path
        #else
        (NSHomeDirectory() as NSString).appendingPathComponent(".local/bin/nota-mcp")
        #endif
    }

    private var resolvedMCPPath: String {
        let trimmed = mcpBinaryPath.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? Self.defaultMCPBinaryPath : trimmed
    }

    var mcpClaudeCodeSnippet: String {
        let writeArg = mcpAllowWrite ? " --allow-write" : ""
        return "claude mcp add --scope user --transport stdio nota -- \(resolvedMCPPath)\(writeArg)"
    }

    var mcpCodexSnippet: String {
        let args = mcpAllowWrite ? "[\"--allow-write\"]" : "[]"
        return "[mcp_servers.nota]\ncommand = \"\(resolvedMCPPath)\"\nargs = \(args)"
    }

    var mcpGeminiCLISnippet: String {
        let args = mcpAllowWrite ? "[\"--allow-write\"]" : "[]"
        return "{\n  \"mcpServers\": {\n    \"nota\": { \"command\": \"\(resolvedMCPPath)\", \"args\": \(args) }\n  }\n}"
    }

    var mcpOpenCodeSnippet: String {
        let commandList = mcpAllowWrite ? "[\"\(resolvedMCPPath)\", \"--allow-write\"]" : "[\"\(resolvedMCPPath)\"]"
        return "{\n  \"mcp\": {\n    \"nota\": { \"type\": \"local\", \"command\": \(commandList) }\n  }\n}"
    }

    var mcpAgentPrompt: String {
        let mode = mcpAllowWrite ? "読み書き（--allow-write 有効）" : "読み取り専用"
        let argsText = mcpAllowWrite ? "[\"--allow-write\"]" : "[]"
        return """
        Nota の MCP サーバーをこの環境へ接続してください。

        - サーバー名: nota
        - 方式: stdio
        - 実行ファイル: \(resolvedMCPPath)
        - 引数: \(argsText)（モード: \(mode)）
        - エクスポート参照先: ~/.local/share/nota/export

        手順:
        1. あなたが動作しているクライアント（Claude Code / Codex / Gemini CLI / OpenCode 等）の設定ファイルへ上記 stdio MCP サーバーを登録してください。
        2. 登録後、`nota_list_notes` を呼び出して接続とメモ一覧取得が成功することを確認してください。
        """
    }

    var isCloudSyncEnabled: Bool {
        #if NOTA_CLOUDKIT
        return cloudStore != nil
        #else
        return false
        #endif
    }

    @ObservationIgnored private let defaults: UserDefaults
    #if NOTA_CLOUDKIT
    @ObservationIgnored private let cloudStore: NSUbiquitousKeyValueStore?
    @ObservationIgnored nonisolated(unsafe) private var observer: (any NSObjectProtocol)?
    @ObservationIgnored private var applyingCloudUpdate = false
    #endif

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        let localLabels = AutomationLabel.decode(defaults.data(forKey: Self.labelsKey)) ?? AutomationLabel.presets
        let localCommands = Self.decodeCommands(defaults.data(forKey: Self.quickCommandsKey)) ?? QuickCommand.defaults
        let localShortcuts = Self.decodeShortcuts(defaults.data(forKey: Self.shortcutsKey))
        let localEditingShortcuts = Self.decodeShortcuts(defaults.data(forKey: Self.editingShortcutsKey))
        self.mcpAllowWrite = defaults.bool(forKey: Self.mcpAllowWriteKey)
        self.mcpBinaryPath = defaults.string(forKey: Self.mcpBinaryPathKey) ?? Self.defaultMCPBinaryPath
        #if NOTA_CLOUDKIT
        let cloud = NSUbiquitousKeyValueStore.default
        self.cloudStore = cloud
        cloud.synchronize()
        let raw = cloud.string(forKey: Self.dateFormatKey) ?? defaults.string(forKey: Self.dateFormatKey)
        self.dateFormat = raw.flatMap(DateDisplayFormat.init(rawValue:)) ?? .relative
        let startRaw = cloud.string(forKey: Self.startStyleKey) ?? defaults.string(forKey: Self.startStyleKey)
        self.startStyle = startRaw.flatMap(NoteStartStyle.init(rawValue:)) ?? .title
        let cloudIndent = Int(cloud.longLong(forKey: Self.tabIndentSpacesKey))
        let localIndent = defaults.integer(forKey: Self.tabIndentSpacesKey)
        let indentRaw = cloudIndent > 0 ? cloudIndent : localIndent
        self.tabIndentSpaces = (indentRaw == 4) ? 4 : 2
        if cloud.object(forKey: Self.showActionRingKey) != nil {
            self.showActionRing = cloud.bool(forKey: Self.showActionRingKey)
        } else if defaults.object(forKey: Self.showActionRingKey) != nil {
            self.showActionRing = defaults.bool(forKey: Self.showActionRingKey)
        } else {
            self.showActionRing = true
        }
        let sensitivityRaw = cloud.string(forKey: Self.actionRingSensitivityKey) ?? defaults.string(forKey: Self.actionRingSensitivityKey)
        self.actionRingSensitivity = sensitivityRaw.flatMap(ActionRingSensitivity.init(rawValue:)) ?? .medium
        let lineRaw = cloud.string(forKey: Self.editorLineSpacingKey) ?? defaults.string(forKey: Self.editorLineSpacingKey)
        self.editorLineSpacing = lineRaw.flatMap(EditorLineSpacing.init(rawValue:)) ?? .standard
        let letterRaw = cloud.string(forKey: Self.editorLetterSpacingKey) ?? defaults.string(forKey: Self.editorLetterSpacingKey)
        self.editorLetterSpacing = letterRaw.flatMap(EditorLetterSpacing.init(rawValue:)) ?? .normal
        let triggerRaw = cloud.string(forKey: Self.commandTriggerKey) ?? defaults.string(forKey: Self.commandTriggerKey)
        self.commandTrigger = (triggerRaw?.count == 1 ? triggerRaw : nil) ?? ";"
        if let data = cloud.data(forKey: Self.labelsKey), let labels = AutomationLabel.decode(data) {
            self.automationLabels = labels
            defaults.set(data, forKey: Self.labelsKey)
        } else {
            self.automationLabels = localLabels
        }
        if let data = cloud.data(forKey: Self.quickCommandsKey), let commands = Self.decodeCommands(data) {
            self.quickCommands = commands
            defaults.set(data, forKey: Self.quickCommandsKey)
        } else {
            self.quickCommands = localCommands
        }
        for key in [Self.shortcutsKey, Self.editingShortcutsKey] {
            if let data = cloud.data(forKey: key), Self.decodeShortcuts(data) != nil { defaults.set(data, forKey: key) }
        }
        self.shortcuts = Self.mergedShortcuts(
            general: Self.decodeShortcuts(cloud.data(forKey: Self.shortcutsKey)) ?? localShortcuts,
            editing: Self.decodeShortcuts(cloud.data(forKey: Self.editingShortcutsKey)) ?? localEditingShortcuts)
        self.observer = NotificationCenter.default.addObserver(
            forName: NSUbiquitousKeyValueStore.didChangeExternallyNotification,
            object: cloud,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor in
                self?.reloadFromCloud()
            }
        }
        #else
        self.automationLabels = localLabels
        self.quickCommands = localCommands
        self.shortcuts = Self.mergedShortcuts(general: localShortcuts, editing: localEditingShortcuts)
        let raw = defaults.string(forKey: Self.dateFormatKey)
        self.dateFormat = raw.flatMap(DateDisplayFormat.init(rawValue:)) ?? .relative
        let startRaw = defaults.string(forKey: Self.startStyleKey)
        self.startStyle = startRaw.flatMap(NoteStartStyle.init(rawValue:)) ?? .title
        let indentRaw = defaults.integer(forKey: Self.tabIndentSpacesKey)
        self.tabIndentSpaces = (indentRaw == 4) ? 4 : 2
        self.showActionRing = defaults.object(forKey: Self.showActionRingKey) as? Bool ?? true
        let sensitivityRaw = defaults.string(forKey: Self.actionRingSensitivityKey)
        self.actionRingSensitivity = sensitivityRaw.flatMap(ActionRingSensitivity.init(rawValue:)) ?? .medium
        let lineRaw = defaults.string(forKey: Self.editorLineSpacingKey)
        self.editorLineSpacing = lineRaw.flatMap(EditorLineSpacing.init(rawValue:)) ?? .standard
        let letterRaw = defaults.string(forKey: Self.editorLetterSpacingKey)
        self.editorLetterSpacing = letterRaw.flatMap(EditorLetterSpacing.init(rawValue:)) ?? .normal
        let triggerRaw = defaults.string(forKey: Self.commandTriggerKey)
        self.commandTrigger = (triggerRaw?.count == 1 ? triggerRaw : nil) ?? ";"
        #endif
    }

    private func persist(_ value: Any, forKey key: String, sync: Bool) {
        defaults.set(value, forKey: key)
        #if NOTA_CLOUDKIT
        if sync, !applyingCloudUpdate {
            cloudStore?.set(value, forKey: key)
            cloudStore?.synchronize()
        }
        #endif
    }

    private static func decodeCommands(_ data: Data?) -> [QuickCommand]? {
        guard let data, let commands = try? JSONDecoder().decode([QuickCommand].self, from: data) else { return nil }
        var valid = commands.filter(QuickCommand.valid)
        // why: 切り出しの追加前に保存した一覧には無いので補う。削除しても次の読み込みで戻る
        if !valid.contains(where: { $0.action == .extractSelection }),
           let extract = QuickCommand.defaults.first(where: { $0.action == .extractSelection }) {
            valid.append(extract)
        }
        return valid
    }

    private static func decodeShortcuts(_ data: Data?) -> [AppShortcutAction: ShortcutBinding]? {
        guard let data, let map = try? JSONDecoder().decode([AppShortcutAction: ShortcutBinding].self, from: data) else { return nil }
        return map.filter { $0.value.isValid }
    }

    #if NOTA_CLOUDKIT
    deinit {
        if let observer { NotificationCenter.default.removeObserver(observer) }
    }

    private func reloadFromCloud() {
        applyingCloudUpdate = true
        defer { applyingCloudUpdate = false }
        if let raw = cloudStore?.string(forKey: Self.dateFormatKey), let updated = DateDisplayFormat(rawValue: raw) {
            dateFormat = updated
        }
        if let raw = cloudStore?.string(forKey: Self.startStyleKey), let updated = NoteStartStyle(rawValue: raw) {
            startStyle = updated
        }
        if let cloudIndent = cloudStore?.longLong(forKey: Self.tabIndentSpacesKey), cloudIndent > 0 {
            tabIndentSpaces = (Int(cloudIndent) == 4) ? 4 : 2
        }
        if cloudStore?.object(forKey: Self.showActionRingKey) != nil {
            showActionRing = cloudStore?.bool(forKey: Self.showActionRingKey) ?? true
        }
        if let raw = cloudStore?.string(forKey: Self.actionRingSensitivityKey), let updated = ActionRingSensitivity(rawValue: raw) {
            actionRingSensitivity = updated
        }
        if let raw = cloudStore?.string(forKey: Self.editorLineSpacingKey), let updated = EditorLineSpacing(rawValue: raw) {
            editorLineSpacing = updated
        }
        if let raw = cloudStore?.string(forKey: Self.editorLetterSpacingKey), let updated = EditorLetterSpacing(rawValue: raw) {
            editorLetterSpacing = updated
        }
        if let raw = cloudStore?.string(forKey: Self.commandTriggerKey), raw.count == 1 {
            commandTrigger = raw
        }
        if let labels = AutomationLabel.decode(cloudStore?.data(forKey: Self.labelsKey)) { automationLabels = labels }
        if let commands = Self.decodeCommands(cloudStore?.data(forKey: Self.quickCommandsKey)) { quickCommands = commands }
        shortcuts = Self.mergedShortcuts(
            general: Self.decodeShortcuts(cloudStore?.data(forKey: Self.shortcutsKey)) ?? shortcuts.filter { AppShortcutAction.general.contains($0.key) },
            editing: Self.decodeShortcuts(cloudStore?.data(forKey: Self.editingShortcutsKey)) ?? shortcuts.filter { AppShortcutAction.editing.contains($0.key) })
    }
    #endif
}

extension Color {
    static let notaAmber = Color(red: 0.92, green: 0.70, blue: 0.14) // ui-lint-allow:[raw-color] Nota のアクセント色の定義
}

private struct AutomationLabelFields: View {
    let settings: AppSettings
    let slot: Int
    @State var draft: AutomationLabel

    private var valid: Bool {
        var labels = settings.automationLabels
        labels[slot] = draft
        return AutomationLabel.valid(labels)
    }

    var body: some View {
        TextField("名前", text: $draft.name)
        TextField("識別子（agent_flag）", text: $draft.id)
            .autocorrectionDisabled()
            #if os(iOS)
            .textInputAutocapitalization(.never)
            #endif
        Picker("アイコン", selection: $draft.symbol) {
            ForEach(AutomationLabel.symbols, id: \.self) { Image(systemName: $0).accessibilityLabel($0).tag($0) }
        }
        Picker("色", selection: $draft.colorName) {
            ForEach(AutomationLabel.colors.keys.sorted(), id: \.self) { Text($0).tag($0) }
        }
        if draft.id != settings.automationLabels[slot].id {
            Text("識別子を変更しても、既存のメモには元の識別子が残ります。").font(.caption)
        }
        if !valid {
            Text("名前と重複しない識別子を入力してください。識別子は前後の空白・制御文字を含まない255バイト以内です。").font(.caption)
        }
        Button("ラベルを保存") { settings.setLabel(draft, at: slot) }
            .disabled(!valid || draft == settings.automationLabels[slot])
    }
}

struct SettingsView: View {
    @Bindable var settings: AppSettings
    #if os(macOS)
    let importer: AppleNotesImporter?
    var exportStatus: String? = nil
    var onExportNow: (() async -> Void)? = nil
    #endif

    var body: some View {
        #if os(macOS)
        TabView {
            GeneralSettingsTab(settings: settings, importer: importer)
                .tabItem { Label("一般", systemImage: "gearshape") }
            LabelsSettingsTab(settings: settings)
                .tabItem { Label("ラベル", systemImage: "tag") }
            QuickCommandsSettingsTab(settings: settings)
                .tabItem { Label("コマンド", systemImage: "terminal") }
            ShortcutsSettingsTab(settings: settings)
                .tabItem { Label("ショートカット", systemImage: "keyboard") }
            MCPSettingsTab(settings: settings, exportStatus: exportStatus, onExportNow: onExportNow)
                .tabItem {
                    Label {
                        Text("MCP")
                    } icon: {
                        Image("mcp-icon")
                    }
                }
        }
        .frame(width: 560, height: 540)
        #else
        Form {
            GeneralSettingsSection(settings: settings)
            LabelsSettingsSection(settings: settings)
            QuickCommandsSettingsSection(settings: settings)
        }
        .formStyle(.grouped)
        .navigationTitle("設定")
        #endif
    }
}

private struct GeneralSettingsSection: View {
    @Bindable var settings: AppSettings

    var body: some View {
        Section {
            Picker("日付の書式", selection: $settings.dateFormat) {
                ForEach(DateDisplayFormat.allCases) { format in
                    Text(format.label).tag(format)
                }
            }
            LabeledContent("表示例") {
                Text(settings.dateFormat.format(.now))
                    .foregroundStyle(.secondary)
            }
            Picker("新規メモ開始スタイル", selection: $settings.startStyle) {
                ForEach(NoteStartStyle.allCases) { style in
                    Text(style.label).tag(style)
                }
            }
            Text("「タイトル」を選んでいる場合でも、1 行目を空行にして改行すると 2 行目から通常の本文スタイルで入力できます。")
                .font(.caption)
                .foregroundStyle(.secondary)
            Picker("タブのインデント幅", selection: $settings.tabIndentSpaces) {
                Text("2 スペース").tag(2)
                Text("4 スペース").tag(4)
            }
            Picker("行間", selection: $settings.editorLineSpacing) {
                ForEach(EditorLineSpacing.allCases) { spacing in
                    Text(spacing.label).tag(spacing)
                }
            }
            Picker("文字間隔", selection: $settings.editorLetterSpacing) {
                ForEach(EditorLetterSpacing.allCases) { spacing in
                    Text(spacing.label).tag(spacing)
                }
            }
            Toggle("アクションリングを表示", isOn: $settings.showActionRing)
            if settings.showActionRing {
                Picker("アクションリングの感度", selection: $settings.actionRingSensitivity) {
                    ForEach(ActionRingSensitivity.allCases) { level in
                        Text(level.label).tag(level)
                    }
                }
            }
            Text("編集画面の右下に丸型リングを表示します。1 タップで先頭ラベル切替、左〜上へのドラッグで各ラベル・ピン留めを即操作できます。")
                .font(.caption)
                .foregroundStyle(.secondary)
        } header: {
            Text("表示と入力")
        } footer: {
            Text(settings.isCloudSyncEnabled
                 ? "設定は iCloud 経由で iPhone と Mac に同期されます。"
                 : "iCloud 同期が無効のため、設定はこの端末にのみ保存されます。")
        }
    }
}

private struct LabelsSettingsSection: View {
    @Bindable var settings: AppSettings

    var body: some View {
        Section("オートメーションラベル") {
            ForEach(settings.automationLabels.indices, id: \.self) { slot in
                let label = settings.automationLabels[slot]
                DisclosureGroup {
                    AutomationLabelFields(settings: settings, slot: slot, draft: label).id(label)
                } label: {
                    Label(label.name, systemImage: label.symbol).foregroundStyle(label.color)
                }
            }
        }
    }
}

private struct QuickCommandsSettingsSection: View {
    @Bindable var settings: AppSettings
    @State private var triggerDraft = ""
    @State private var adding = false
    @State private var newKeyword = ""
    @State private var newTitle = ""
    @State private var newKind: NewCommandKind = .linePrefix
    @State private var newPayload = ""
    @State private var newLabelSlot = 0

    private var trimmedKeyword: String {
        newKeyword.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var keywordHasWhitespace: Bool {
        trimmedKeyword.rangeOfCharacter(from: .whitespacesAndNewlines) != nil
    }

    private var canAddCommand: Bool {
        !trimmedKeyword.isEmpty && !keywordHasWhitespace
            && !newTitle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private enum NewCommandKind: String, CaseIterable, Identifiable {
        case linePrefix = "行頭書式"
        case insertText = "テキスト挿入"
        case setLabel = "ラベル付与"
        case toggleDone = "完了タスク切替"
        case clearLabel = "ラベル解除"
        case togglePin = "ピン留め切替"

        var id: String { rawValue }
    }

    var body: some View {
        Section {
            HStack {
                Text("トリガー文字")
                Spacer()
                TextField(";", text: $triggerDraft)
                    .frame(width: 48)
                    .multilineTextAlignment(.center)
                    .textFieldStyle(.roundedBorder)
                    .onAppear { triggerDraft = settings.commandTrigger }
                    .onChange(of: settings.commandTrigger) { _, newValue in
                        if triggerDraft != newValue { triggerDraft = newValue }
                    }
                    .onChange(of: triggerDraft) { _, newValue in
                        let filtered = newValue.filter { !$0.isWhitespace }
                        if let last = filtered.last {
                            let single = String(last)
                            if triggerDraft != single { triggerDraft = single }
                            if settings.commandTrigger != single { settings.commandTrigger = single }
                        }
                    }
                    .onSubmit {
                        if triggerDraft.trimmingCharacters(in: .whitespacesAndNewlines).count != 1 {
                            triggerDraft = settings.commandTrigger
                        }
                    }
            }
            Text("本文の行頭または空白のあとに「\(settings.commandTrigger)」を入力するとコマンドパレットが開きます。")
                .font(.caption)
                .foregroundStyle(.secondary)
        } header: {
            Text("クイックコマンド")
        }

        Section {
            if adding {
                VStack(alignment: .leading, spacing: 8) {
                    TextField("キーワード（例: memo, todo）", text: $newKeyword)
                    TextField("表示名（例: 議事録テンプレート）", text: $newTitle)
                    Picker("動作", selection: $newKind) {
                        ForEach(NewCommandKind.allCases) { kind in
                            Text(kind.rawValue).tag(kind)
                        }
                    }
                    if newKind == .linePrefix || newKind == .insertText {
                        TextField(newKind == .linePrefix ? "行頭に付ける文字列（例: ## ）" : "挿入するテキスト", text: $newPayload)
                    } else if newKind == .setLabel {
                        Picker("対象ラベル", selection: $newLabelSlot) {
                            ForEach(settings.automationLabels.indices, id: \.self) { slot in
                                Text(settings.automationLabels[slot].name).tag(slot)
                            }
                        }
                    }
                    if keywordHasWhitespace {
                        Text("キーワードに空白は含められません。")
                            .font(.caption)
                            .foregroundStyle(.red) // ui-lint-allow:[raw-color] キーワードの入力エラーを示す警告色
                    }
                    HStack {
                        Button("キャンセル") { resetDraft() }
                        Spacer()
                        Button("追加") { saveNewCommand() }
                            .disabled(!canAddCommand)
                    }
                }
                .padding(.vertical, 4)
            } else {
                HStack {
                    Button("コマンドを追加", systemImage: "plus") { adding = true }
                    Spacer()
                    Button("初期設定に戻す") { settings.resetQuickCommands() }
                        .foregroundStyle(.secondary)
                }
            }

            ForEach(settings.quickCommands) { command in
                HStack(spacing: 10) {
                    Image(systemName: command.displaySymbol(labels: settings.automationLabels))
                        .foregroundStyle(Color.notaAmber)
                        .frame(width: 18)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(command.displayTitle(labels: settings.automationLabels))
                        Text("\(settings.commandTrigger)\(command.keyword)  ·  \(command.action.kindLabel)")
                            .font(.caption.monospaced())
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button(role: .destructive) {
                        settings.removeQuickCommand(id: command.id)
                    } label: {
                        Image(systemName: "trash")
                    }
                    .buttonStyle(.borderless)
                    .help("削除")
                }
            }
        } header: {
            Text("登録済みコマンド（\(settings.quickCommands.count)件）")
        }
    }

    private func resetDraft() {
        adding = false
        newKeyword = ""
        newTitle = ""
        newPayload = ""
        newKind = .linePrefix
        newLabelSlot = 0
    }

    private func saveNewCommand() {
        let action: QuickCommandAction
        let symbol: String
        switch newKind {
        case .linePrefix:
            action = .linePrefix(newPayload)
            symbol = "text.alignleft"
        case .insertText:
            action = .insertText(newPayload)
            symbol = "text.badge.plus"
        case .setLabel:
            action = .setLabel(newLabelSlot)
            symbol = "tag.fill"
        case .toggleDone:
            action = .toggleDone
            symbol = "checkmark.circle"
        case .clearLabel:
            action = .clearLabel
            symbol = "tag.slash"
        case .togglePin:
            action = .togglePin
            symbol = "pin"
        }
        let command = QuickCommand(
            keyword: newKeyword.trimmingCharacters(in: .whitespacesAndNewlines),
            title: newTitle.trimmingCharacters(in: .whitespacesAndNewlines),
            symbol: symbol,
            action: action
        )
        settings.upsertQuickCommand(command)
        resetDraft()
    }
}

#if os(macOS)
private struct GeneralSettingsTab: View {
    @Bindable var settings: AppSettings
    let importer: AppleNotesImporter?
    @State private var showingImportHelp = false

    var body: some View {
        Form {
            GeneralSettingsSection(settings: settings)
            Section("データ移行") {
                if let importer {
                    HStack(spacing: 8) {
                        Button("Apple メモから取り込む") { Task { await importer.run() } }
                            .disabled(importer.isRunning)
                        if importer.isRunning { ProgressView().controlSize(.small) }
                        Spacer()
                        Button {
                            showingImportHelp.toggle()
                        } label: {
                            Image(systemName: "questionmark.circle")
                                .foregroundStyle(.secondary)
                        }
                        .buttonStyle(.plain)
                        .padding(.trailing, 4)
                        .help("macOS 純正「メモ」の本文・フォルダを Nota へ複製します（元のメモは変更されません）。")
                        .popover(isPresented: $showingImportHelp, arrowEdge: .trailing) {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("Apple メモからの取り込み").font(.headline)
                                Text("macOS 純正の「メモ」アプリにあるロックされていないメモの本文・添付画像・フォルダ構成を Nota へ複製します。")
                                Text("元の Apple メモは変更・削除されません。初回実行時は macOS の自動化アクセス許可ダイアログが表示されます。")
                                    .foregroundStyle(.secondary)
                            }
                            .font(.caption)
                            .padding(12)
                            .frame(width: 280)
                        }
                    }
                    LabeledContent("最終取り込み日") {
                        if let date = importer.lastImportedAt {
                            Text(DateDisplayFormat.ymdTime.format(date))
                                .foregroundStyle(.secondary)
                        } else {
                            Text("未取り込み")
                                .foregroundStyle(.secondary)
                        }
                    }
                    Text(importer.lastResult).font(.caption).foregroundStyle(.secondary)
                } else {
                    Text("ストアを開けないため取り込めません")
                }
            }
        }
        .formStyle(.grouped)
    }
}

private struct LabelsSettingsTab: View {
    @Bindable var settings: AppSettings

    var body: some View {
        Form {
            LabelsSettingsSection(settings: settings)
        }
        .formStyle(.grouped)
    }
}

private struct QuickCommandsSettingsTab: View {
    @Bindable var settings: AppSettings

    var body: some View {
        Form {
            QuickCommandsSettingsSection(settings: settings)
        }
        .formStyle(.grouped)
    }
}

private struct ShortcutsSettingsTab: View {
    @Bindable var settings: AppSettings
    @State private var recordingAction: AppShortcutAction?
    @State private var monitor: Any?
    @State private var recordingWindow: NSWindow?

    var body: some View {
        Form {
            Section("アプリの操作") {
                ForEach(AppShortcutAction.general, content: row)
            }
            Section {
                ForEach(AppShortcutAction.editing, content: row)
            } header: {
                VStack(alignment: .leading, spacing: 2) {
                    Text("本文の書式")
                    Text("本文の編集中に使えます。`⌘X` などの標準のキーを登録すると、本文では登録した操作を優先します。")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            } footer: {
                HStack {
                    Text("ボタンをクリックして修飾キー（⌘ / ⌥ / ⌃）とキーを押すと登録できます。Esc でキャンセルします。")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button("初期設定に戻す") {
                        stopRecording()
                        settings.resetShortcuts()
                    }
                    .controlSize(.small)
                }
            }
        }
        .formStyle(.grouped)
        .onDisappear { stopRecording() }
    }

    private func row(for action: AppShortcutAction) -> some View {
        HStack {
            Text(actionTitle(for: action))
            Spacer()
            ShortcutRecorderRow(
                binding: settings.binding(for: action),
                isRecording: recordingAction == action,
                onToggleRecording: {
                    if recordingAction == action {
                        stopRecording()
                    } else {
                        startRecording(for: action)
                    }
                },
                onClear: {
                    if recordingAction == action { stopRecording() }
                    settings.setShortcut(nil, for: action)
                }
            )
        }
    }

    private func startRecording(for action: AppShortcutAction) {
        stopRecording()
        recordingAction = action
        recordingWindow = NSApp.keyWindow
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
            // 録音を開始した設定ウィンドウ以外へのキー入力は奪わず、録音を自動終了する
            guard let targetWindow = recordingWindow, event.window === targetWindow else {
                stopRecording()
                return event
            }
            if event.keyCode == 53 { // Escape
                stopRecording()
                return nil
            }
            let flags = event.modifierFlags.intersection([.command, .shift, .option, .control])
            guard let chars = event.charactersIgnoringModifiers?.lowercased(), chars.count == 1 else {
                return nil
            }
            let candidate = ShortcutBinding(
                key: chars,
                command: flags.contains(.command),
                shift: flags.contains(.shift),
                option: flags.contains(.option),
                control: flags.contains(.control)
            )
            if candidate.isValid, let currentAction = recordingAction {
                settings.setShortcut(candidate, for: currentAction)
                stopRecording()
            }
            return nil
        }
    }

    private func stopRecording() {
        recordingAction = nil
        recordingWindow = nil
        if let monitor {
            NSEvent.removeMonitor(monitor)
            self.monitor = nil
        }
    }

    private func actionTitle(for action: AppShortcutAction) -> String {
        switch action {
        case .label1 where settings.automationLabels.indices.contains(0):
            return "ラベル「\(settings.automationLabels[0].name)」を切替"
        case .label2 where settings.automationLabels.indices.contains(1):
            return "ラベル「\(settings.automationLabels[1].name)」を切替"
        case .label3 where settings.automationLabels.indices.contains(2):
            return "ラベル「\(settings.automationLabels[2].name)」を切替"
        default:
            return action.title
        }
    }
}

/// Raycast 風のキーボードショートカット録音ボタン
private struct ShortcutRecorderRow: View {
    let binding: ShortcutBinding?
    let isRecording: Bool
    let onToggleRecording: () -> Void
    let onClear: () -> Void
    @State private var isHovered = false
    @State private var isClearHovered = false

    var body: some View {
        HStack(spacing: 4) {
            Button(action: onToggleRecording) {
                Text(isRecording ? "キーを入力…" : (binding?.displayString ?? "未設定"))
                    .font(.system(.caption, design: .monospaced))
                    .foregroundStyle(isRecording ? Color.white : (binding == nil ? Color.secondary : Color.primary)) // ui-lint-allow:[raw-color] キー入力待機中のアンバー背景に重ねる文字色
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .frame(minWidth: 88)
                    .background(
                        isRecording ? Color.notaAmber : Color.primary.opacity(isHovered ? 0.18 : 0.08),
                        in: RoundedRectangle(cornerRadius: 6)
                    )
            }
            .buttonStyle(.plain)
            .onHover { isHovered = $0 }

            if binding != nil && !isRecording {
                Button(action: onClear) {
                    Image(systemName: "xmark.circle.fill")
                        .foregroundStyle(isClearHovered ? .primary : .secondary)
                }
                .buttonStyle(.plain)
                .onHover { isClearHovered = $0 }
                .help("ショートカットを解除")
            }
        }
    }
}

private struct MCPSettingsTab: View {
    @Bindable var settings: AppSettings
    let exportStatus: String?
    let onExportNow: (() async -> Void)?
    @State private var copiedClient: String?

    private var binaryExists: Bool {
        FileManager.default.isExecutableFile(atPath: settings.mcpBinaryPath)
    }

    private var exportPath: String {
        FileManager.default.homeDirectoryForCurrentUser.appending(path: ".local/share/nota/export").path
    }

    var body: some View {
        Form {
            Section {
                Toggle("MCP 書き込みを許可", isOn: $settings.mcpAllowWrite)
                Text("既定は読み取り専用です。オンにするとクライアント側の --allow-write 指定と組み合わせてメモの作成・更新を許可します。")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            } header: {
                Text("MCP サーバー権限")
            }

            Section("パスと書き出し") {
                TextField("nota-mcp 実行ファイル", text: $settings.mcpBinaryPath)
                    .font(.caption.monospaced())
                HStack {
                    Label(binaryExists ? "バイナリ配置済み" : "未配置（nota-mcp が見つかりません）",
                          systemImage: binaryExists ? "checkmark.circle.fill" : "exclamationmark.triangle")
                        .font(.caption)
                        .foregroundStyle(binaryExists ? .green : .orange) // ui-lint-allow:[raw-color] 実行ファイルの配置状態を表す成功色と警告色
                    Spacer()
                }
                LabeledContent("エクスポート先") {
                    Text(exportPath).font(.caption.monospaced()).foregroundStyle(.secondary)
                }
                if let onExportNow {
                    HStack {
                        Button("今すぐ書き出す") { Task { await onExportNow() } }
                        if let exportStatus {
                            Text(exportStatus).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }

            Section("クライアント接続設定（クリックでコピー）") {
                snippetRow(name: "Claude Code", text: settings.mcpClaudeCodeSnippet)
                snippetRow(name: "Codex (~/.codex/config.toml)", text: settings.mcpCodexSnippet)
                snippetRow(name: "Gemini CLI (~/.gemini/settings.json)", text: settings.mcpGeminiCLISnippet)
                snippetRow(name: "OpenCode (opencode.json)", text: settings.mcpOpenCodeSnippet)
            }

            Section {
                Text("以下をそのまま AI エージェントに入力すると、セットアップが完了します。")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                snippetRow(name: "AI エージェント接続用プロンプト", text: settings.mcpAgentPrompt)
            } header: {
                Text("そのまま貼り付け")
            }
        }
        .formStyle(.grouped)
    }

    private func snippetRow(name: String, text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(name).font(.caption.bold())
                Spacer()
                Button(copiedClient == name ? "コピー済み" : "コピー") {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(text, forType: .string)
                    copiedClient = name
                }
                .controlSize(.small)
            }
            Text(text)
                .font(.caption2.monospaced())
                .textSelection(.enabled)
                .padding(6)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(.quaternary, in: RoundedRectangle(cornerRadius: 6))
        }
    }
}
#endif
