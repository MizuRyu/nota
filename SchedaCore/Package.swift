// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "SchedaCore",
    platforms: [.macOS(.v14), .iOS(.v17)],
    products: [
        .library(name: "SchedaModel", targets: ["SchedaModel"]),
        .library(name: "SchedaStore", targets: ["SchedaStore"]),
        .library(name: "SchedaCloud", targets: ["SchedaCloud"]),
        .library(name: "SchedaFixtures", targets: ["SchedaFixtures"]),
        .library(name: "SchedaExport", targets: ["SchedaExport"]),
    ],
    targets: [
        .target(name: "SchedaModel"),
        .target(name: "SchedaStore", dependencies: ["SchedaModel"]),
        .target(name: "SchedaCloud", dependencies: ["SchedaModel"]),
        .target(name: "SchedaFixtures", dependencies: ["SchedaModel"], resources: [.copy("sample.png")]),
        .target(name: "SchedaExport", dependencies: ["SchedaModel", "SchedaStore"]),
        .executableTarget(name: "SchedaCrashProbe", dependencies: ["SchedaModel", "SchedaStore"]),
        .testTarget(name: "SchedaModelTests", dependencies: ["SchedaModel", "SchedaFixtures"]),
        .testTarget(name: "SchedaStoreTests", dependencies: ["SchedaStore", "SchedaFixtures", "SchedaCrashProbe"]),
        .testTarget(name: "SchedaCloudTests", dependencies: ["SchedaCloud", "SchedaFixtures"]),
        .testTarget(name: "SchedaExportTests", dependencies: ["SchedaExport", "SchedaStore", "SchedaFixtures"]),
    ]
)
