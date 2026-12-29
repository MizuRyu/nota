import Foundation
import NotaModel
import Testing

struct SettingsAndGroupingTests {
    private var jstCalendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Tokyo")!
        return calendar
    }

    private func date(_ year: Int, _ month: Int, _ day: Int, _ hour: Int = 12, _ minute: Int = 0) -> Date {
        jstCalendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
    }

    @Test func relativeDateFormatSwitchesByRecency() {
        let now = date(2026, 11, 30, 16, 16)
        let locale = Locale(identifier: "ja_JP")

        let today = date(2026, 11, 30, 9, 5)
        #expect(DateDisplayFormat.relative.format(today, now: now, calendar: jstCalendar, locale: locale) == "09:05")

        let saturday = date(2026, 11, 28, 10, 0)
        #expect(DateDisplayFormat.relative.format(saturday, now: now, calendar: jstCalendar, locale: locale) == "土曜日")

        let older = date(2026, 11, 3, 10, 0)
        #expect(DateDisplayFormat.relative.format(older, now: now, calendar: jstCalendar, locale: locale) == "2026/11/03")
    }

    @Test func explicitDateFormatsRenderExpectedPatterns() {
        let target = date(2026, 11, 3, 16, 15)
        let locale = Locale(identifier: "ja_JP")

        #expect(DateDisplayFormat.ymdSlash.format(target, calendar: jstCalendar, locale: locale) == "2026/11/03")
        #expect(DateDisplayFormat.iso.format(target, calendar: jstCalendar, locale: locale) == "2026-11-03")
        #expect(DateDisplayFormat.ymdTime.format(target, calendar: jstCalendar, locale: locale) == "2026/11/03 16:15")
    }

    @Test func folderFiltersApplyBeforeSeparatingPinnedNotes() {
        let now = date(2026, 11, 30)
        func makeNote(folder: String?, pinned: Bool) -> Note {
            Note(id: NoteID(), body: .empty, revision: RevisionID(), createdAt: now, modifiedAt: now,
                 isPinned: pinned, folder: folder)
        }
        let normal = makeNote(folder: "仕事", pinned: false), pinned = makeNote(folder: "仕事", pinned: true)
        let other = makeNote(folder: nil, pinned: true), notes = [normal, pinned, other]
        #expect(groupNotes(notes, now: now).map(\.id) == ["pinned", "today"])
        #expect(groupNotes(notes, now: now).first?.notes == [pinned, other])
        #expect(groupNotes(notes, folder: .folder("仕事"), now: now).map(\.notes) == [[pinned], [normal]])
        #expect(groupNotes(notes, folder: .folder(nil), now: now).map(\.notes) == [[other]])
        #expect(groupNotes(notes, folder: .folder("空")).isEmpty)
    }

    @Test func todosNeverAppearInPinnedOrDateSections() {
        let notes = [true, false].map {
            Note(id: NoteID(), body: .empty, revision: RevisionID(), createdAt: .now, modifiedAt: .now,
                 isPinned: $0, folder: "ToDo")
        }
        #expect(groupNotes(notes).isEmpty)
        #expect(groupNotes(notes, folder: .folder("ToDo")).isEmpty)
    }

    @Test func groupNotesSplitsIntoCalendarBuckets() {
        let now = date(2026, 11, 30, 16, 0)
        func makeNote(_ title: String, at modifiedAt: Date) -> Note {
            Note(id: NoteID(), body: Body([.text(title)]), revision: RevisionID(), createdAt: modifiedAt, modifiedAt: modifiedAt)
        }

        let notes = [
            makeNote("今日のメモ", at: date(2026, 11, 30, 10, 0)),
            makeNote("昨日のメモ", at: date(2026, 11, 29, 18, 0)),
            makeNote("3日前のメモ", at: date(2026, 11, 27, 12, 0)),
            makeNote("20日前のメモ", at: date(2026, 11, 10, 12, 0)),
            makeNote("先月のメモ", at: date(2026, 10, 15, 12, 0)),
        ]

        let sections = groupNotes(notes, now: now, calendar: jstCalendar)
        #expect(sections.map(\.title) == ["今日", "昨日", "過去 7 日間", "過去 30 日間", "2026年10月"])
        #expect(sections.map { $0.notes.map(\.body.title) } == [
            ["今日のメモ"],
            ["昨日のメモ"],
            ["3日前のメモ"],
            ["20日前のメモ"],
            ["先月のメモ"],
        ])
    }

    @MainActor
    @Test func automationLabelsStartWithThreeDistinctSlots() {
        let suite = "NotaLabels-\(UUID())"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let settings = AppSettings(defaults: defaults)
        #expect(settings.automationLabels.map(\.id) == ["label1", "label2", "label3"])
        #expect(settings.label(for: "unknown")?.name == "unknown")
        #expect(settings.label(for: nil) == nil)
    }

    @MainActor
    @Test func customLabelPersistsWithoutOverwritingOtherSlots() {
        let suite = "NotaLabels-\(UUID())"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let settings = AppSettings(defaults: defaults)
        let custom = AutomationLabel(id: "review", name: "確認", symbol: "star.fill", colorName: "赤")
        settings.setLabel(custom, at: 1)
        settings.setLabel(custom, at: 0) // 重複 ID は保存しない。
        let loaded = AppSettings(defaults: defaults)
        #expect(loaded.automationLabels == [AutomationLabel.presets[0], custom, AutomationLabel.presets[2]])
        #expect(loaded.label(for: custom.id) == custom)
    }

    @MainActor
    @Test func appSettingsPersistsDateFormatToUserDefaults() {
        let suiteName = "NotaSettingsTest-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let first = AppSettings(defaults: defaults)
        #expect(first.dateFormat == .relative)
        first.dateFormat = .iso

        let second = AppSettings(defaults: defaults)
        #expect(second.dateFormat == .iso)
    }

    @MainActor
    @Test func startStyleCommandsShortcutsAndMCPSettingsPersist() {
        let suiteName = "NotaExtendedSettings-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defer { defaults.removePersistentDomain(forName: suiteName) }

        let settings = AppSettings(defaults: defaults)
        #expect(settings.startStyle == .title)
        #expect(settings.tabIndentSpaces == 2)
        #expect(settings.commandTrigger == ";")
        #expect(!settings.quickCommands.isEmpty)
        #expect(settings.mcpAllowWrite == false)

        settings.startStyle = .body
        settings.tabIndentSpaces = 4
        settings.commandTrigger = "/"
        let customCmd = QuickCommand(keyword: "mtg", title: "議事録", symbol: "doc.text", action: .insertText("## 議事録\n"))
        settings.upsertQuickCommand(customCmd)
        let customShortcut = ShortcutBinding(key: "j", command: true, shift: true)
        settings.setShortcut(customShortcut, for: .quickCommand)
        // 同じキーを別アクションに設定すると既存の衝突は自動解除される
        settings.setShortcut(customShortcut, for: .togglePin)
        settings.mcpAllowWrite = true
        settings.mcpBinaryPath = "/opt/bin/nota-mcp"

        let reloaded = AppSettings(defaults: defaults)
        #expect(reloaded.startStyle == .body)
        #expect(reloaded.tabIndentSpaces == 4)
        #expect(reloaded.commandTrigger == "/")
        #expect(reloaded.quickCommands.contains(where: { $0.keyword == "mtg" }))
        #expect(reloaded.binding(for: .togglePin) == customShortcut)
        #expect(reloaded.binding(for: .quickCommand) == nil)
        #expect(reloaded.mcpAllowWrite == true)
        #expect(reloaded.mcpClaudeCodeSnippet.contains("/opt/bin/nota-mcp --allow-write"))
        #expect(reloaded.mcpCodexSnippet.contains("--allow-write"))
        #expect(reloaded.mcpGeminiCLISnippet.contains("/opt/bin/nota-mcp"))
        #expect(reloaded.mcpOpenCodeSnippet.contains("/opt/bin/nota-mcp"))
        #expect(reloaded.mcpAgentPrompt.contains("nota_list_notes"))
    }
}
