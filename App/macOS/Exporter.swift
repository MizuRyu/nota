import Foundation
import Observation
import SchedaExport
import SchedaStore

@MainActor @Observable
final class Exporter {
    private(set) var lastResult = "書き出し: 未実行"
    @ObservationIgnored private let store: NoteStore
    @ObservationIgnored private let root: URL
    @ObservationIgnored private var scheduled: Task<Void, Never>?

    static var root: URL {
        #if DEBUG
        if let demo = Library.demoDirectory { return demo.appending(path: "export") }
        #endif
        return FileManager.default.homeDirectoryForCurrentUser.appending(path: ".local/share/scheda/export")
    }

    init(store: NoteStore, root: URL) {
        self.store = store
        self.root = root
    }

    /// 保存の 2 秒後に書き出す。続けて保存した場合は、最後の保存の 2 秒後の 1 回にまとめる
    func schedule() {
        scheduled?.cancel()
        scheduled = Task {
            try? await Task.sleep(for: .seconds(2))
            guard !Task.isCancelled else { return }
            scheduled = nil
            await run()
        }
    }

    /// 予約した書き出しを、待たずに実行する。アプリの終了の前に呼ぶ
    func finish() async {
        guard let scheduled else { return }
        scheduled.cancel()
        self.scheduled = nil
        await run()
    }

    // why: 書き出しの失敗はアプリを止めず、メニューに表示する結果だけを更新する
    func run() async {
        let time = Date.now.formatted(date: .omitted, time: .standard)
        do {
            let summary = try await store.export(to: root)
            let missing = summary.missingAttachments > 0 ? "、未受信の画像 \(summary.missingAttachments) 件" : ""
            lastResult = "書き出し \(time): メモ \(summary.notes) 件\(missing)"
        } catch {
            lastResult = "書き出し \(time): 失敗 \(error)"
        }
    }
}
