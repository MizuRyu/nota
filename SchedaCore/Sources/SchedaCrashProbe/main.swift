import Foundation
import SchedaModel
import SchedaStore

// テストが起動する。保存の直後に、接続を閉じる処理も WAL の反映も実行させずにプロセスを終了する
let arguments = CommandLine.arguments
guard arguments.count == 3, let id = NoteID(arguments[2]) else { exit(2) }
let store = try NoteStore(directory: URL(filePath: arguments[1], directoryHint: .isDirectory))
_ = try await store.save(Body([.text("強制終了の直前の保存")]), for: id, basedOn: nil)
kill(getpid(), SIGKILL)
