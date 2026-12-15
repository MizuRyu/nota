import Foundation
import NotaModel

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
}

/// セッションのリンクは外部 URL だけ開く。想定外の文字列は表示のみにする
func sessionURL(_ link: String?) -> URL? {
    guard let link, let url = URL(string: link), let scheme = url.scheme?.lowercased(),
          scheme == "https" || scheme == "http" else { return nil }
    return url
}
