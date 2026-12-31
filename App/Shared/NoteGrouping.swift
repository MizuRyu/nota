import Foundation
import NotaModel

enum FolderFilter: Hashable {
    case all, folder(String?)

    var title: String {
        switch self {
        case .all: "すべてのメモ"
        case .folder(let name): name ?? "メモ"
        }
    }
}

struct NoteSection: Identifiable, Equatable, Sendable {
    let id: String
    let title: String
    let notes: [Note]
}

enum SidebarNavigationDirection: Equatable, Sendable {
    case up
    case down
}

/// サイドバーに表示されているメモを表示順（折りたたまれたセクションを除く）に並べる
func visibleNotes(in sections: [NoteSection], collapsedSectionIDs: Set<String> = []) -> [Note] {
    sections.flatMap { section in
        collapsedSectionIDs.contains(section.id) ? [] : section.notes
    }
}

/// サイドバーの上下キー移動で次に選択すべきメモの ID を返す。
/// 先頭・末尾の境界にいる場合や表示中のメモが無い場合は nil を返す。
func nextSelectedNoteID(
    current: NoteID?,
    in sections: [NoteSection],
    collapsedSectionIDs: Set<String> = [],
    direction: SidebarNavigationDirection,
    fromTopAnchor: Bool = false
) -> NoteID? {
    let notes = visibleNotes(in: sections, collapsedSectionIDs: collapsedSectionIDs)
    guard !notes.isEmpty else { return nil }
    guard let current, let index = notes.firstIndex(where: { $0.id == current }) else {
        switch direction {
        case .down:
            return notes.first?.id
        case .up:
            return fromTopAnchor ? nil : notes.last?.id
        }
    }
    switch direction {
    case .up:
        return index > 0 ? notes[index - 1].id : nil
    case .down:
        return index + 1 < notes.count ? notes[index + 1].id : nil
    }
}

/// 一覧のメモを更新日時の期間ごと（今日・昨日・過去 7 日間・過去 30 日間・年月）に分ける
func groupNotes(_ notes: [Note], folder filter: FolderFilter = .all, now: Date = .now, calendar: Calendar = .current) -> [NoteSection] {
    let startOfToday = calendar.startOfDay(for: now)
    let startOfYesterday = calendar.date(byAdding: .day, value: -1, to: startOfToday) ?? startOfToday
    let sevenDaysAgo = calendar.date(byAdding: .day, value: -7, to: startOfToday) ?? startOfToday
    let thirtyDaysAgo = calendar.date(byAdding: .day, value: -30, to: startOfToday) ?? startOfToday

    var order: [String] = []
    var titles: [String: String] = [:]
    var buckets: [String: [Note]] = [:]

    var pinned: [Note] = []
    for note in notes where note.folder != Note.todoFolder {
        if case .folder(let name) = filter, name != note.folder { continue }
        if note.isPinned {
            pinned.append(note)
            continue
        }
        let (key, title) = sectionKey(
            for: note.modifiedAt,
            startOfToday: startOfToday,
            startOfYesterday: startOfYesterday,
            sevenDaysAgo: sevenDaysAgo,
            thirtyDaysAgo: thirtyDaysAgo,
            calendar: calendar
        )
        if buckets[key] == nil {
            order.append(key)
            titles[key] = title
        }
        buckets[key, default: []].append(note)
    }

    let first = pinned.isEmpty ? [] : [NoteSection(id: "pinned", title: "ピン留め", notes: pinned)]
    return first + order.map { key in
        NoteSection(id: key, title: titles[key] ?? key, notes: buckets[key] ?? [])
    }
}

private func sectionKey(
    for date: Date,
    startOfToday: Date,
    startOfYesterday: Date,
    sevenDaysAgo: Date,
    thirtyDaysAgo: Date,
    calendar: Calendar
) -> (id: String, title: String) {
    if date >= startOfToday {
        return ("today", "今日")
    }
    if date >= startOfYesterday {
        return ("yesterday", "昨日")
    }
    if date >= sevenDaysAgo {
        return ("last7", "過去 7 日間")
    }
    if date >= thirtyDaysAgo {
        return ("last30", "過去 30 日間")
    }
    let comps = calendar.dateComponents([.year, .month], from: date)
    let year = comps.year ?? 0
    let month = comps.month ?? 0
    return (String(format: "%04d-%02d", year, month), "\(year)年\(month)月")
}
