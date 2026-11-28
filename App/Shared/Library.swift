import Foundation
import Observation
import SchedaModel
import SchedaStore

@MainActor @Observable
final class Library {
    private(set) var notes: [Note] = []
    @ObservationIgnored let store: NoteStore

    init(store: NoteStore) {
        self.store = store
    }
}
