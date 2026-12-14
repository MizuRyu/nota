import Foundation
import ImageIO
import UniformTypeIdentifiers

/// 保存・同期する画像を、画質を保てる範囲で JPEG に変換して縮小する。
/// ImageIO だけを使うので iOS と macOS で共通であり、どのスレッドからでも呼べる
enum ImageOptimizer {
    /// 長辺の上限（px）
    static let maxPixelSize = 2048
    static let jpegQuality = 0.85

    /// 変換できない画像、変換後のほうが大きい画像は、元のまま返す。
    /// why: アルファは JPEG で失われる。複数フレームの画像（GIF など）は最初のフレームしか残らない。
    /// 上限以内の JPEG は再圧縮で劣化するだけなので触らない
    static func optimized(_ data: Data, typeIdentifier: String) -> (data: Data, typeIdentifier: String) {
        let original = (data: data, typeIdentifier: typeIdentifier)
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              CGImageSourceGetCount(source) == 1,
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              properties[kCGImagePropertyHasAlpha] as? Bool != true,
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int else { return original }
        let longSide = max(width, height)
        let isJPEG = UTType(typeIdentifier)?.conforms(to: .jpeg) == true
        if isJPEG && longSide <= maxPixelSize { return original }

        // why: Transform は向き（EXIF orientation）を画素に反映する。JPEG には向きを書き戻さないので、見た目が保たれる
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: min(longSide, maxPixelSize),
        ]
        let output = NSMutableData()
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              let destination = CGImageDestinationCreateWithData(output, UTType.jpeg.identifier as CFString, 1, nil) else {
            return original
        }
        CGImageDestinationAddImage(destination, image,
                                   [kCGImageDestinationLossyCompressionQuality: jpegQuality] as CFDictionary)
        guard CGImageDestinationFinalize(destination), output.length < data.count else { return original }
        return (output as Data, UTType.jpeg.identifier)
    }
}
