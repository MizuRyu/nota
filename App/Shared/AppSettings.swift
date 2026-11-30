import Foundation
import Observation
import SwiftUI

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

struct AutomationLabel: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var symbol: String
    var colorName: String

    static let presets = [
        Self(id: "auto-1", name: "AI 処理", symbol: "sparkles", colorName: "紫"),
        Self(id: "auto-2", name: "夜間処理", symbol: "bolt.fill", colorName: "青"),
        Self(id: "auto-3", name: "あとで整理", symbol: "tag.fill", colorName: "緑"),
    ]
    static let symbols = ["sparkles", "bolt.fill", "tag.fill", "tray.fill", "bookmark.fill", "star.fill"]
    static let colors: [String: Color] = ["紫": .purple, "青": .blue, "緑": .green, "橙": .orange, "赤": .red]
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

    private static let labelsKey = "nota.automationLabels"
    private(set) var automationLabels: [AutomationLabel] {
        didSet {
            guard oldValue != automationLabels, let data = try? JSONEncoder().encode(automationLabels) else { return }
            defaults.set(data, forKey: Self.labelsKey)
            #if NOTA_CLOUDKIT
            if !applyingCloudUpdate {
                cloudStore?.set(data, forKey: Self.labelsKey)
                cloudStore?.synchronize()
            }
            #endif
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
            defaults.set(dateFormat.rawValue, forKey: Self.dateFormatKey)
            #if NOTA_CLOUDKIT
            if !applyingCloudUpdate {
                cloudStore?.set(dateFormat.rawValue, forKey: Self.dateFormatKey)
                cloudStore?.synchronize()
            }
            #endif
        }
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
        #if NOTA_CLOUDKIT
        let cloud = NSUbiquitousKeyValueStore.default
        self.cloudStore = cloud
        cloud.synchronize()
        let raw = cloud.string(forKey: Self.dateFormatKey) ?? defaults.string(forKey: Self.dateFormatKey)
        self.dateFormat = raw.flatMap(DateDisplayFormat.init(rawValue:)) ?? .relative
        if let data = cloud.data(forKey: Self.labelsKey), let labels = AutomationLabel.decode(data) {
            self.automationLabels = labels
            defaults.set(data, forKey: Self.labelsKey)
        } else {
            self.automationLabels = localLabels
        }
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
        let raw = defaults.string(forKey: Self.dateFormatKey)
        self.dateFormat = raw.flatMap(DateDisplayFormat.init(rawValue:)) ?? .relative
        #endif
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
        if let labels = AutomationLabel.decode(cloudStore?.data(forKey: Self.labelsKey)) { automationLabels = labels }
    }
    #endif
}

extension Color {
    static let notaAmber = Color(red: 0.92, green: 0.70, blue: 0.14)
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
    #endif

    var body: some View {
        Form {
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
            } header: {
                Text("一覧の表示")
            } footer: {
                Text(settings.isCloudSyncEnabled
                     ? "設定は iCloud 経由で iPhone と Mac に同期されます。"
                     : "iCloud 同期が無効のため、設定はこの端末にのみ保存されます。")
            }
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
            #if os(macOS)
            Section("データ移行") {
                if let importer {
                    Button("Apple メモから取り込む") { Task { await importer.run() } }
                        .disabled(importer.isRunning)
                    if importer.isRunning { ProgressView("取り込み中…").controlSize(.small) }
                    Text(importer.lastResult).font(.caption).foregroundStyle(.secondary)
                } else { Text("ストアを開けないため取り込めません") }
            }
            #endif
        }
        .formStyle(.grouped)
        .navigationTitle("設定")
        #if os(macOS)
        .frame(width: 460, height: 520)
        #endif
    }
}
