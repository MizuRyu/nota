#if DEBUG
import CoreGraphics
import Foundation
import ImageIO
import SchedaModel
import UniformTypeIdentifiers

// 起動の引数 -SchedaDemo は、保存の層を一時のディレクトリに作成し、見本のメモ 3 件を入れて起動する。
// -SchedaOpenFirst を加えると、最初のメモを選択した状態で起動する
extension Library {
    static let demoDirectory: URL? = CommandLine.arguments.contains("-SchedaDemo")
        ? FileManager.default.temporaryDirectory.appending(path: "scheda-demo", directoryHint: .isDirectory)
        : nil

    func seedDemo() {
        let now = Date.now
        write { store in
            let picture = try await store.importAttachment(Self.demoPicture(), typeIdentifier: UTType.png.identifier)
            _ = try await store.save(Body([.text("""
                読みたい本
                『街とその不確かな壁』を図書館で予約する
                """)]), for: NoteID(), basedOn: nil, at: now.addingTimeInterval(-7200))
            _ = try await store.save(Body([
                .text("会議のメモ\n来月の予定と予算を確認する。資料は "),
                .link(text: "https://example.com/minutes", url: URL(string: "https://example.com/minutes")!),
                .text(" にある"),
            ]), for: NoteID(), basedOn: nil, at: now.addingTimeInterval(-3600))
            _ = try await store.save(Body([
                .text("買う物\n牛乳と卵、ＡＢＣの文具\n"),
                .image(picture.id),
                .text("\n"),
                .link(text: "店のページ", url: URL(string: "https://example.com/shop")!),
                .text("\n来週の土曜までに確認する"),
            ]), for: NoteID(), basedOn: nil, at: now)
        }
        guard CommandLine.arguments.contains("-SchedaOpenFirst") else { return }
        Task {
            await written()
            selection = notes.first?.id
        }
    }

    /// 本文の幅に縮めて表示されることが画面で分かる大きさの、空と丘の絵
    private static func demoPicture() throws -> Data {
        let width = 960, height = 540
        guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                      space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { throw CocoaError(.fileWriteUnknown) }
        context.setFillColor(CGColor(srgbRed: 0.55, green: 0.78, blue: 0.95, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        context.setFillColor(CGColor(srgbRed: 1, green: 0.85, blue: 0.35, alpha: 1))
        context.fillEllipse(in: CGRect(x: 700, y: 360, width: 120, height: 120))
        context.setFillColor(CGColor(srgbRed: 0.35, green: 0.65, blue: 0.4, alpha: 1))
        context.fillEllipse(in: CGRect(x: -200, y: -420, width: 900, height: 700))
        context.setFillColor(CGColor(srgbRed: 0.25, green: 0.55, blue: 0.33, alpha: 1))
        context.fillEllipse(in: CGRect(x: 380, y: -480, width: 900, height: 700))
        let data = NSMutableData()
        guard let image = context.makeImage(),
              let destination = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil)
        else { throw CocoaError(.fileWriteUnknown) }
        CGImageDestinationAddImage(destination, image, nil)
        guard CGImageDestinationFinalize(destination) else { throw CocoaError(.fileWriteUnknown) }
        return data as Data
    }
}
#endif
