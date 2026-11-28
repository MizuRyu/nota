#if DEBUG
import Foundation
import SchedaFixtures
import SchedaModel

// 起動の引数 -SchedaDemo は、保存の層を一時のディレクトリに作成し、見本のメモ 3 件を入れて起動する。
// -SchedaOpenFirst を加えると、最初のメモを選択した状態で起動する
extension Library {
    static let demoDirectory: URL? = CommandLine.arguments.contains("-SchedaDemo")
        ? FileManager.default.temporaryDirectory.appending(path: "scheda-demo", directoryHint: .isDirectory)
        : nil

    func seedDemo() {
        let now = Date.now
        write { store in
            _ = try await store.importAttachment(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
            _ = try await store.save(Body([.text("""
                読みたい本
                『街とその不確かな壁』を図書館で予約する
                """)]), for: NoteID(), basedOn: nil, at: now.addingTimeInterval(-7200))
            _ = try await store.save(Body([
                .text("会議のメモ\n来月の予定と予算を確認する。資料は "),
                .link(text: "https://example.com/minutes", url: URL(string: "https://example.com/minutes")!),
                .text(" にある"),
            ]), for: NoteID(), basedOn: nil, at: now.addingTimeInterval(-3600))
            _ = try await store.save(SampleNote.body, for: NoteID(), basedOn: nil, at: now)
        }
        guard CommandLine.arguments.contains("-SchedaOpenFirst") else { return }
        Task {
            await written()
            selection = notes.first?.id
        }
    }
}
#endif
