import AppKit
import Foundation
import NotaModel
import NotaStore
import SwiftUI
import Testing

struct SidebarNavigationTests {
    private var jstCalendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Tokyo")!
        return calendar
    }

    private func date(_ year: Int, _ month: Int, _ day: Int, _ hour: Int = 12, _ minute: Int = 0) -> Date {
        jstCalendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
    }

    private func makeNote(_ title: String, at modifiedAt: Date, pinned: Bool = false, folder: String? = nil) -> Note {
        Note(
            id: NoteID(),
            body: Body([.text(title)]),
            revision: RevisionID(),
            createdAt: modifiedAt,
            modifiedAt: modifiedAt,
            isPinned: pinned,
            folder: folder
        )
    }

    @Test func navigatesAcrossSectionsAndStopsAtBoundaries() {
        let now = date(2026, 11, 30, 16, 0)
        let pinned1 = makeNote("ピン1", at: date(2026, 11, 20), pinned: true)
        let pinned2 = makeNote("ピン2", at: date(2026, 11, 19), pinned: true)
        let today1 = makeNote("今日1", at: date(2026, 11, 30, 15, 0))
        let yesterday1 = makeNote("昨日1", at: date(2026, 11, 29, 15, 0))
        let last7 = makeNote("過去7日", at: date(2026, 11, 25, 15, 0))
        let sections = groupNotes([pinned1, pinned2, today1, yesterday1, last7], now: now, calendar: jstCalendar)

        #expect(visibleNotes(in: sections).map(\.id) == [pinned1.id, pinned2.id, today1.id, yesterday1.id, last7.id])

        // 先頭から上・末尾から下は移動しない
        #expect(nextSelectedNoteID(current: pinned1.id, in: sections, direction: .up) == nil)
        #expect(nextSelectedNoteID(current: last7.id, in: sections, direction: .down) == nil)

        // ピン留め ↔ 今日 ↔ 昨日 ↔ 過去 7 日間 を跨いで移動する
        #expect(nextSelectedNoteID(current: pinned1.id, in: sections, direction: .down) == pinned2.id)
        #expect(nextSelectedNoteID(current: pinned2.id, in: sections, direction: .down) == today1.id)
        #expect(nextSelectedNoteID(current: today1.id, in: sections, direction: .down) == yesterday1.id)
        #expect(nextSelectedNoteID(current: yesterday1.id, in: sections, direction: .down) == last7.id)
        #expect(nextSelectedNoteID(current: last7.id, in: sections, direction: .up) == yesterday1.id)
        #expect(nextSelectedNoteID(current: yesterday1.id, in: sections, direction: .up) == today1.id)
        #expect(nextSelectedNoteID(current: today1.id, in: sections, direction: .up) == pinned2.id)
    }

    @Test func skipsCollapsedPinnedSection() {
        let now = date(2026, 11, 30, 16, 0)
        let pinned = makeNote("ピン", at: date(2026, 11, 20), pinned: true)
        let today1 = makeNote("今日1", at: date(2026, 11, 30, 15, 0))
        let today2 = makeNote("今日2", at: date(2026, 11, 30, 14, 0))
        let sections = groupNotes([pinned, today1, today2], now: now, calendar: jstCalendar)
        let collapsed: Set<String> = ["pinned"]

        #expect(visibleNotes(in: sections, collapsedSectionIDs: collapsed).map(\.id) == [today1.id, today2.id])
        // 折りたたまれたピン留めには入らず、先頭の「今日1」で止まる
        #expect(nextSelectedNoteID(current: today1.id, in: sections, collapsedSectionIDs: collapsed, direction: .up) == nil)
        #expect(nextSelectedNoteID(current: today1.id, in: sections, collapsedSectionIDs: collapsed, direction: .down) == today2.id)
        // 折りたたみ中のピン留めが選択されていた場合は表示中の先頭へ移る
        #expect(nextSelectedNoteID(current: pinned.id, in: sections, collapsedSectionIDs: collapsed, direction: .down) == today1.id)
    }

    @Test func handlesEmptySingleUnselectedAndTodoAnchor() {
        let now = date(2026, 11, 30, 16, 0)
        #expect(nextSelectedNoteID(current: nil, in: [], direction: .down) == nil)
        #expect(nextSelectedNoteID(current: nil, in: [], direction: .up) == nil)

        let only = makeNote("1件だけ", at: now)
        let oneSection = groupNotes([only], now: now, calendar: jstCalendar)
        #expect(nextSelectedNoteID(current: only.id, in: oneSection, direction: .up) == nil)
        #expect(nextSelectedNoteID(current: only.id, in: oneSection, direction: .down) == nil)

        let second = makeNote("2件目", at: date(2026, 11, 29, 12, 0))
        let twoSections = groupNotes([only, second], now: now, calendar: jstCalendar)
        #expect(nextSelectedNoteID(current: nil, in: twoSections, direction: .down) == only.id)
        #expect(nextSelectedNoteID(current: nil, in: twoSections, direction: .up) == second.id)
        // ToDo（最上部）表示中は ↓ で最初のメモへ移り、↑ は最上部なので移動しない
        #expect(nextSelectedNoteID(current: nil, in: twoSections, direction: .down, fromTopAnchor: true) == only.id)
        #expect(nextSelectedNoteID(current: nil, in: twoSections, direction: .up, fromTopAnchor: true) == nil)
    }

    @Test func followsFilteredOrderForSearchAndFolder() {
        let now = date(2026, 11, 30, 16, 0)
        let workPinned = makeNote("議事録A", at: date(2026, 11, 28), pinned: true, folder: "仕事")
        let personal = makeNote("議事録B", at: date(2026, 11, 30, 15, 0), folder: "私用")
        let workToday = makeNote("議事録C", at: date(2026, 11, 30, 14, 0), folder: "仕事")
        let todo = makeNote("議事録ToDo", at: date(2026, 11, 30, 13, 0), folder: Note.todoFolder)

        let filtered = groupNotes([workPinned, personal, workToday, todo], folder: .folder("仕事"), now: now, calendar: jstCalendar)
        #expect(visibleNotes(in: filtered).map(\.id) == [workPinned.id, workToday.id])
        #expect(nextSelectedNoteID(current: workPinned.id, in: filtered, direction: .down) == workToday.id)
        #expect(nextSelectedNoteID(current: workToday.id, in: filtered, direction: .up) == workPinned.id)
        #expect(nextSelectedNoteID(current: personal.id, in: filtered, direction: .down) == workPinned.id)
    }

    @MainActor
    @Test func sidebarKeyMonitorMovesSelectionAndRespectsEditorAndSearchFocus() async throws {
        let token = UUID().uuidString
        let directory = FileManager.default.temporaryDirectory.appending(path: token)
        let defaults = try #require(UserDefaults(suiteName: token))
        defer {
            defaults.removePersistentDomain(forName: token)
            try? FileManager.default.removeItem(at: directory)
        }
        let settings = AppSettings(defaults: defaults)
        let store = try NoteStore(directory: directory)
        let now = Date()
        let notes = [
            Note(id: NoteID(), body: Body([.text("ピン留めメモ\n本文1")]), revision: RevisionID(),
                 createdAt: now.addingTimeInterval(-3600 * 48), modifiedAt: now.addingTimeInterval(-3600 * 48), isPinned: true),
            Note(id: NoteID(), body: Body([.text("今日のメモ\n本文2")]), revision: RevisionID(),
                 createdAt: now, modifiedAt: now),
            Note(id: NoteID(), body: Body([.text("昨日のメモ\n本文3")]), revision: RevisionID(),
                 createdAt: now.addingTimeInterval(-3600 * 25), modifiedAt: now.addingTimeInterval(-3600 * 25)),
        ]
        for note in notes {
            _ = try await store.applyServer(note, systemFields: Data())
        }
        let library = Library(store: store)
        try await waitUntil { library.notes.count == 3 }

        let ordered = visibleNotes(in: library.sections).map(\.id)
        #expect(ordered == notes.map(\.id))
        library.selection = ordered[0]

        let (window, host, monitor) = try await mountLibraryView(library: library, settings: settings, defaults: defaults)
        defer { window.contentView = nil }

        // サイドバーで選択した直後と同じ状態（エディタ非フォーカス・firstResponder = nil）
        library.isEditorFocused = false
        window.makeFirstResponder(nil)

        // 先頭で ↑ は移動しないがイベントは消費する
        #expect(monitor.handleKeyDown(try arrowEvent(.up, in: window)))
        #expect(library.selection == ordered[0])

        // ↓ で ピン留め → 今日 → 昨日 とセクションを跨いで移動
        #expect(monitor.handleKeyDown(try arrowEvent(.down, in: window)))
        #expect(library.selection == ordered[1])
        #expect(monitor.handleKeyDown(try arrowEvent(.down, in: window)))
        #expect(library.selection == ordered[2])
        // 末尾で ↓ は止まる
        #expect(monitor.handleKeyDown(try arrowEvent(.down, in: window)))
        #expect(library.selection == ordered[2])
        // ↑ で戻る
        #expect(monitor.handleKeyDown(try arrowEvent(.up, in: window)))
        #expect(library.selection == ordered[1])

        // 修飾キー付きは奪わない
        #expect(!monitor.handleKeyDown(try arrowEvent(.down, modifiers: [.command], in: window)))
        #expect(!monitor.handleKeyDown(try arrowEvent(.up, modifiers: [.option], in: window)))
        #expect(!monitor.handleKeyDown(try arrowEvent(.down, modifiers: [.shift], in: window)))
        #expect(library.selection == ordered[1])

        // エディタ本文にフォーカスがある間は ↑ / ↓ を奪わない
        try await waitUntil {
            host.layoutSubtreeIfNeeded()
            return self.descendants(of: host, as: NSTextView.self).contains(where: { $0.isEditable })
        }
        let editor = try #require(descendants(of: host, as: NSTextView.self).first(where: { $0.isEditable }))
        window.makeFirstResponder(editor)
        #expect(!monitor.handleKeyDown(try arrowEvent(.down, in: window)))
        #expect(!monitor.handleKeyDown(try arrowEvent(.up, in: window)))
        #expect(library.selection == ordered[1])

        // 検索バーの TextField にフォーカスがある間も ↑ / ↓ を奪わない
        let searchField = try #require(descendants(of: host, as: NSTextField.self).first(where: { $0.isEditable }))
        window.makeFirstResponder(searchField)
        #expect(!monitor.handleKeyDown(try arrowEvent(.down, in: window)))
        #expect(!monitor.handleKeyDown(try arrowEvent(.up, in: window)))
        #expect(library.selection == ordered[1])

        // 画像プレビュー表示中は ↑ / ↓ を奪わない
        window.makeFirstResponder(nil)
        library.isEditorFocused = false
        library.isPreviewingImage = true
        #expect(!monitor.handleKeyDown(try arrowEvent(.down, in: window)))
        #expect(library.selection == ordered[1])
        library.isPreviewingImage = false

        // 検索フィルタ適用後は絞り込み結果の順序だけで移動する
        library.query = "昨日"
        try await waitUntil { visibleNotes(in: library.sections).map(\.id) == [ordered[2]] }
        library.selection = ordered[1]
        #expect(monitor.handleKeyDown(try arrowEvent(.down, in: window)))
        #expect(library.selection == ordered[2])
        #expect(monitor.handleKeyDown(try arrowEvent(.down, in: window)))
        #expect(library.selection == ordered[2])

        // 検索解除後、ToDo 表示から ↓ で先頭メモへ移動する
        library.query = ""
        try await waitUntil { visibleNotes(in: library.sections).count == 3 }
        library.showTodos()
        #expect(monitor.handleKeyDown(try arrowEvent(.up, in: window)))
        #expect(library.showsTodos && library.selection == nil)
        #expect(monitor.handleKeyDown(try arrowEvent(.down, in: window)))
        #expect(!library.showsTodos && library.selection == ordered[0])
    }

    @MainActor
    @Test func arrowNavigationAutoScrollsOffscreenNoteIntoView() async throws {
        let token = UUID().uuidString
        let directory = FileManager.default.temporaryDirectory.appending(path: token)
        let defaults = try #require(UserDefaults(suiteName: token))
        defer {
            defaults.removePersistentDomain(forName: token)
            try? FileManager.default.removeItem(at: directory)
        }
        let settings = AppSettings(defaults: defaults)
        let store = try NoteStore(directory: directory)
        let base = Date()
        var ids: [NoteID] = []
        for index in 0..<40 {
            let timestamp = base.addingTimeInterval(Double(-index * 60))
            let note = Note(id: NoteID(), body: Body([.text("メモ \(index)\n内容 \(index)")]), revision: RevisionID(),
                            createdAt: timestamp, modifiedAt: timestamp)
            _ = try await store.applyServer(note, systemFields: Data())
            ids.append(note.id)
        }
        let library = Library(store: store)
        try await waitUntil { library.notes.count == 40 }
        let ordered = visibleNotes(in: library.sections).map(\.id)
        library.selection = ordered[0]

        let (window, host, monitor) = try await mountLibraryView(
            library: library,
            settings: settings,
            defaults: defaults,
            size: CGSize(width: 800, height: 320)
        )
        defer { window.contentView = nil }

        let table = try #require(descendants(of: host, as: NSTableView.self).first)
        let scrollView = try #require(table.enclosingScrollView)
        let initialMinY = scrollView.contentView.documentVisibleRect.minY

        window.makeFirstResponder(nil)
        library.isEditorFocused = false

        for _ in 0..<25 {
            #expect(monitor.handleKeyDown(try arrowEvent(.down, in: window)))
        }
        #expect(library.selection == ordered[25])

        try await waitUntil {
            host.layoutSubtreeIfNeeded()
            window.displayIfNeeded()
            return scrollView.contentView.documentVisibleRect.minY > initialMinY + 100
        }
        #expect(scrollView.contentView.documentVisibleRect.minY > initialMinY + 100)
    }

    @MainActor
    private func descendants<V: NSView>(of view: NSView, as type: V.Type) -> [V] {
        var result: [V] = []
        if let matched = view as? V { result.append(matched) }
        for child in view.subviews {
            result.append(contentsOf: descendants(of: child, as: type))
        }
        return result
    }

    @MainActor
    private func mountLibraryView(
        library: Library,
        settings: AppSettings,
        defaults: UserDefaults,
        size: CGSize = CGSize(width: 900, height: 600)
    ) async throws -> (NSWindow, NSHostingView<AnyView>, SidebarKeyMonitor.MonitorNSView) {
        let screen = AnyView(
            LibraryView(library: library, settings: settings)
                .environment(settings)
                .defaultAppStorage(defaults)
                .environment(\.locale, Locale(identifier: "ja_JP"))
                .tint(.notaAmber)
                .transaction { $0.disablesAnimations = true }
        )
        let host = NSHostingView(rootView: screen)
        host.sizingOptions = []
        let window = NSWindow(
            contentRect: CGRect(origin: CGPoint(x: -10000, y: -10000), size: size),
            styleMask: [.titled, .closable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.contentView = host
        try await waitUntil {
            host.layoutSubtreeIfNeeded()
            window.displayIfNeeded()
            return self.descendants(of: host, as: SidebarKeyMonitor.MonitorNSView.self).first?.window === window
        }
        let monitor = try #require(descendants(of: host, as: SidebarKeyMonitor.MonitorNSView.self).first)
        return (window, host, monitor)
    }

    @MainActor
    private func arrowEvent(
        _ direction: SidebarNavigationDirection,
        modifiers: NSEvent.ModifierFlags = [],
        in window: NSWindow
    ) throws -> NSEvent {
        let keyCode: UInt16 = direction == .up ? 126 : 125
        let character = direction == .up ? "\u{F700}" : "\u{F701}"
        return try #require(NSEvent.keyEvent(
            with: .keyDown,
            location: .zero,
            modifierFlags: modifiers.union([.numericPad, .function]),
            timestamp: 0,
            windowNumber: window.windowNumber,
            context: nil,
            characters: character,
            charactersIgnoringModifiers: character,
            isARepeat: false,
            keyCode: keyCode
        ))
    }

    @MainActor
    private func waitUntil(timeout: Duration = .seconds(5), condition: @MainActor () -> Bool) async throws {
        let clock = ContinuousClock()
        let deadline = clock.now.advanced(by: timeout)
        while !condition() {
            if clock.now >= deadline {
                Issue.record("Timed out waiting for condition")
                return
            }
            try await Task.sleep(for: .milliseconds(10))
        }
    }
}
