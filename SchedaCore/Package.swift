// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "SchedaCore",
    platforms: [.macOS(.v14), .iOS(.v17)],
    products: [
        .library(name: "SchedaModel", targets: ["SchedaModel"]),
    ],
    targets: [
        .target(name: "SchedaModel"),
        .testTarget(name: "SchedaModelTests", dependencies: ["SchedaModel"]),
    ]
)
