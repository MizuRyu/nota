import CoreGraphics
import Foundation
import ImageIO
import NotaFixtures
import Testing
import UniformTypeIdentifiers

struct ImageOptimizerTests {
    /// 決定的な乱数の画素の画像。PNG では大きく、JPEG では小さくなる
    private func image(width: Int, height: Int, type: UTType, alpha: Bool = false) throws -> Data {
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        var state: UInt32 = 12345
        for i in pixels.indices {
            state = state &* 1_664_525 &+ 1_013_904_223
            pixels[i] = i % 4 == 3 ? 255 : UInt8(truncatingIfNeeded: state >> 24)
        }
        let info = alpha ? CGImageAlphaInfo.premultipliedLast : CGImageAlphaInfo.noneSkipLast
        let cgImage = try #require(pixels.withUnsafeMutableBytes { buffer in
            CGContext(data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: info.rawValue)?.makeImage()
        })
        let output = NSMutableData()
        let destination = try #require(CGImageDestinationCreateWithData(output, type.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(destination, cgImage, nil)
        #expect(CGImageDestinationFinalize(destination))
        return output as Data
    }

    private func pixelSize(of data: Data) throws -> (width: Int, height: Int) {
        let source = try #require(CGImageSourceCreateWithData(data as CFData, nil))
        let properties = try #require(CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any])
        return (try #require(properties[kCGImagePropertyPixelWidth] as? Int),
                try #require(properties[kCGImagePropertyPixelHeight] as? Int))
    }

    @Test func largeImageIsDownscaledToJPEG() throws {
        let png = try image(width: 2600, height: 1300, type: .png)
        let result = ImageOptimizer.optimized(png, typeIdentifier: UTType.png.identifier)
        #expect(result.typeIdentifier == UTType.jpeg.identifier)
        #expect(result.data.count < png.count)
        let size = try pixelSize(of: result.data)
        #expect(size.width == ImageOptimizer.maxPixelSize)
        #expect(size.height == ImageOptimizer.maxPixelSize / 2)
    }

    @Test func smallJPEGPassesThroughUnchanged() throws {
        let jpeg = try image(width: 200, height: 100, type: .jpeg)
        let result = ImageOptimizer.optimized(jpeg, typeIdentifier: UTType.jpeg.identifier)
        #expect(result.data == jpeg)
        #expect(result.typeIdentifier == UTType.jpeg.identifier)
    }

    @Test func imageWithAlphaIsNotConverted() throws {
        let png = try image(width: 2600, height: 1300, type: .png, alpha: true)
        let result = ImageOptimizer.optimized(png, typeIdentifier: UTType.png.identifier)
        #expect(result.data == png)
        #expect(result.typeIdentifier == UTType.png.identifier)
    }

    @Test func imageThatGrowsAfterConversionKeepsItsOriginal() {
        let result = ImageOptimizer.optimized(SampleNote.image, typeIdentifier: SampleNote.imageTypeIdentifier)
        #expect(result.data == SampleNote.image)
        #expect(result.typeIdentifier == SampleNote.imageTypeIdentifier)
    }

    @Test func undecodableDataIsReturnedAsIs() {
        let data = Data("画像ではない".utf8)
        #expect(ImageOptimizer.optimized(data, typeIdentifier: "public.data").data == data)
    }
}
