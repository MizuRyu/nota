import NotaModel

/// 子メモから親メモへの導線。編集画面の「親へ戻る」ボタンと一覧の「<親>から」の表示を決める
enum ParentLink: Equatable {
    case available(id: NoteID, title: String)
    case deleted
    case missing

    /// `note` は保存の層から読んだ親。削除済みも渡し、無ければ nil
    static func resolve(_ id: NoteID, note: Note?) -> ParentLink {
        guard let note else { return .missing }
        if note.deletedAt != nil { return .deleted }
        return .available(id: id, title: title(of: note.body))
    }

    var buttonLabel: String {
        switch self {
        case .available(_, let title): "↩ 親: \(title)"
        case .deleted: "↩ 親: 削除済み"
        case .missing: "↩ 親: 見つかりません"
        }
    }

    /// 押して親へ移れるのは、親が存在し削除されていないときだけ
    var target: NoteID? {
        if case .available(let id, _) = self { id } else { nil }
    }

    /// 一覧の行の表示。親を持たないメモは nil。`targets` は削除済みを含まない現在の本文
    static func originLabel(for note: Note, targets: [NoteID: Body]) -> String? {
        guard let parentID = note.parentID else { return nil }
        guard let body = targets[parentID] else { return "別のメモから" }
        return "\(title(of: body))から"
    }

    private static func title(of body: Body) -> String {
        let title = String(body.title.prefix(NoteLink.maxTitleLength))
        return title.isEmpty ? "新規メモ" : title
    }
}
