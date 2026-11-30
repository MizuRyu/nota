import NotaModel
import SwiftUI

/// 編集画面。表示している間、Library の編集のセッションを 1 つ開く
struct NoteEditor: View {
    let library: Library
    let id: NoteID
    var quickCommandRequest: Int = 0
    @Environment(AppSettings.self) private var settings
    @State private var session: EditSession?

    var body: some View {
        // why: セッションを開く前の画面にも表示の開始と終了の契機が要るので、画面の領域を占める Color.clear に付ける
        Color.clear
            .overlay {
                if let session {
                    VStack(spacing: 0) {
                        if let failure = session.failure {
                            Text(failure)
                                .font(.footnote)
                                .foregroundStyle(.red)
                                .frame(maxWidth: .infinity)
                                .padding(8)
                        }
                        let date = library.notes.first(where: { $0.id == session.note })?.modifiedAt ?? session.modifiedAt
                        NoteText(library: library, session: session, timestamp: date?.formatted(
                            .dateTime.year().month(.wide).day().hour().minute().locale(Locale(identifier: "ja_JP"))) ?? "",
                            settings: settings,
                            quickCommandRequest: quickCommandRequest)
                    }
                }
            }
            .background(.background)
            .toolbar {
                if let session {
                    AutomationLabelMenu(library: library, id: session.note, flag: session.agentFlag, iconOnly: true)
                        .disabled(session.revision == nil)
                }
            }
            .onAppear {
                if session == nil { session = library.openSession(for: id) }
            }
            .onDisappear {
                if let session { library.close(session) }
                session = nil
            }
    }
}
