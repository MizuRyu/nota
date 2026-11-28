import Foundation
import SchedaModel

/// P2、P5、P7 が同じ画像付きのメモで検証するための見本
public enum SampleNote {
    public static let image = try! Data(contentsOf: Bundle.module.url(forResource: "sample", withExtension: "png")!)
    public static let imageTypeIdentifier = "public.png"

    public static let body = Body([
        .text("買う物\n牛乳と卵、ＡＢＣの文具\n"),
        .image(AttachmentID(contentOf: image)),
        .text("\n"),
        .link(text: "店のページ", url: URL(string: "https://example.com/shop")!),
        .text("\n来週の土曜までに確認する"),
    ])
}
