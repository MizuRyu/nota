import NotaModel
import SwiftUI

extension AgentStatus {
    /// 一覧と詳細に出す控えめな表記。「完了」だけは文字を出さず ✓ にする
    var displayText: String {
        switch self {
        case .investigating: "調査中"
        case .working: "対応中"
        case .needsAnswer: "要回答"
        case .done: "✓"
        }
    }

    /// メニューで選ぶときの名前。一覧用の表記では「完了」が ✓ だけになり選択肢として読めない
    var menuTitle: String {
        switch self {
        case .done: "完了"
        default: displayText
        }
    }

    /// 一覧を流し見して「要回答」を見つけられるよう、状態ごとに文字色を分ける
    var color: Color {
        switch self {
        case .investigating: .blue // ui-lint-allow:[raw-color] 対応状況「調査中」の識別色
        case .working: .orange // ui-lint-allow:[raw-color] 対応状況「対応中」の識別色
        case .needsAnswer: .red // ui-lint-allow:[raw-color] 対応状況「要回答」の識別色
        case .done: .green // ui-lint-allow:[raw-color] 対応状況「完了」の識別色
        }
    }
}

/// セッションのリンクは外部 URL だけ開く。想定外の文字列は表示のみにする
func sessionURL(_ link: String?) -> URL? {
    guard let link, let url = URL(string: link), let scheme = url.scheme?.lowercased(), !scheme.isEmpty,
          !["file", "javascript", "data", "about", "blob", "nota"].contains(scheme),
          url.host?.isEmpty == false else { return nil }
    return url
}
