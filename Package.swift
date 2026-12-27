// swift-tools-version: 6.0

import PackageDescription

let package = Package(
  name: "TreeSitterSed",
  products: [
    .library(name: "TreeSitterSed", targets: ["TreeSitterSed"])
  ],
  dependencies: [
    .package(
      url: "https://github.com/tree-sitter/swift-tree-sitter", exact: "0.10.0")
  ],
  targets: [
    .target(
      name: "TreeSitterSed",
      path: ".",
      sources: [
        "src/parser.c", "src/scanner.c",
        "sed_ere/src/parser.c", "sed_ere/src/scanner.c",
      ],
      resources: [.copy("bindings/swift/queries")],
      publicHeadersPath: "bindings/swift",
      cSettings: [.headerSearchPath("src")]
    ),
    .testTarget(
      name: "TreeSitterSedTests",
      dependencies: [
        "TreeSitterSed",
        .product(name: "SwiftTreeSitter", package: "swift-tree-sitter"),
      ],
      path: "test/swift",
      exclude: ["build.test.js"]
    ),
  ],
  cLanguageStandard: .c17
)
