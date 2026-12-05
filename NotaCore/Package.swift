// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "NotaCore",
    platforms: [.macOS(.v14), .iOS(.v17)],
    products: [
        .library(name: "NotaModel", targets: ["NotaModel"]),
        .library(name: "NotaStore", targets: ["NotaStore"]),
        .library(name: "NotaCloud", targets: ["NotaCloud"]),
        .library(name: "NotaFixtures", targets: ["NotaFixtures"]),
        .library(name: "NotaExport", targets: ["NotaExport"]),
        .executable(name: "nota-mcp", targets: ["NotaMCP"]),
    ],
    targets: [
        .target(name: "NotaModel"),
        .target(name: "NotaStore", dependencies: ["NotaModel"]),
        .target(name: "NotaCloud", dependencies: ["NotaModel"]),
        .target(name: "NotaFixtures", dependencies: ["NotaModel"], resources: [.copy("sample.png")]),
        .target(name: "NotaExport", dependencies: ["NotaModel", "NotaStore"]),
        .executableTarget(name: "NotaCrashProbe", dependencies: ["NotaModel", "NotaStore"]),
        .executableTarget(name: "NotaMCP", dependencies: ["NotaModel"]),
        .testTarget(name: "NotaModelTests", dependencies: ["NotaModel", "NotaFixtures"]),
        .testTarget(name: "NotaStoreTests", dependencies: ["NotaStore", "NotaFixtures", "NotaCrashProbe"]),
        .testTarget(name: "NotaCloudTests", dependencies: ["NotaCloud", "NotaFixtures"]),
        .testTarget(name: "NotaExportTests", dependencies: ["NotaExport", "NotaStore", "NotaFixtures", "NotaMCP"]),
    ]
)
