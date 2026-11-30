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

/// 日付書式などのアプリ設定。CloudKit 有効時は NSUbiquitousKeyValueStore で iPhone と Mac 間に同期し、
/// 無効なビルドではローカルの UserDefaults にのみ保存する
@MainActor @Observable
final class AppSettings {
    static let dateFormatKey = "nota.dateDisplayFormat"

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
        #if NOTA_CLOUDKIT
        let cloud = NSUbiquitousKeyValueStore.default
        self.cloudStore = cloud
        cloud.synchronize()
        let raw = cloud.string(forKey: Self.dateFormatKey) ?? defaults.string(forKey: Self.dateFormatKey)
        self.dateFormat = raw.flatMap(DateDisplayFormat.init(rawValue:)) ?? .relative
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
        let raw = defaults.string(forKey: Self.dateFormatKey)
        self.dateFormat = raw.flatMap(DateDisplayFormat.init(rawValue:)) ?? .relative
        #endif
    }

    #if NOTA_CLOUDKIT
    deinit {
        if let observer { NotificationCenter.default.removeObserver(observer) }
    }

    private func reloadFromCloud() {
        guard let raw = cloudStore?.string(forKey: Self.dateFormatKey),
              let updated = DateDisplayFormat(rawValue: raw),
              updated != dateFormat else { return }
        applyingCloudUpdate = true
        defer { applyingCloudUpdate = false }
        dateFormat = updated
    }
    #endif
}

extension Color {
    static let notaAmber = Color(red: 0.92, green: 0.70, blue: 0.14)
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
        .frame(width: 460, height: 340)
        #endif
    }
}
