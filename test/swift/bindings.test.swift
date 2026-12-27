import Foundation
import SwiftTreeSitter
import TreeSitterSed
import XCTest

final class TreeSitterSedTests: XCTestCase {
  func testSedHighlightsEscapedPlusAsOperator() throws {
    try checkScript(
      Language(language: tree_sitter_sed()), grammar: "sed", source: #"/a\+/p"#,
      operatorRange: NSRange(location: 2, length: 2))
  }

  func testSedEreHighlightsPlusAsOperator() throws {
    try checkScript(
      Language(language: tree_sitter_sed_ere()), grammar: "sed_ere",
      source: "/a+/p",
      operatorRange: NSRange(location: 2, length: 1))
  }

  private func checkScript(
    _ language: Language, grammar: String, source: String,
    operatorRange: NSRange
  ) throws {
    let parser = Parser()
    try parser.setLanguage(language)
    let tree = try XCTUnwrap(parser.parse(source))
    let root = try XCTUnwrap(tree.rootNode)
    XCTAssertEqual(root.nodeType, "script")
    XCTAssertFalse(root.hasError)
    XCTAssertEqual(root.range, NSRange(location: 0, length: source.utf16.count))

    let query = try Query(
      language: language, data: bundledHighlights(for: grammar))
    let highlights = query.execute(in: tree).resolve(
      with: .init(string: source)
    ).highlights()
    let operators = highlights.filter { $0.name == "operator" }.map(\.range)
    XCTAssertEqual(operators, [operatorRange])
  }

  private func bundledHighlights(for grammar: String) throws -> Data {
    #if os(macOS)
      let runner = Bundle(for: Self.self).bundleURL
    #else
      let runner = URL(fileURLWithPath: CommandLine.arguments[0])
        .resolvingSymlinksInPath()
    #endif
    let products = runner.deletingLastPathComponent()
    let entries = try FileManager.default.contentsOfDirectory(
      at: products, includingPropertiesForKeys: nil)
    let target = "TreeSitterSed"
    let resources = try XCTUnwrap(
      entries.first {
        $0.deletingPathExtension().lastPathComponent.hasSuffix("_\(target)")
      },
      "Missing \(target) resources in \(products.path)")
    let root = Bundle(url: resources)?.resourceURL ?? resources
    return try Data(
      contentsOf: root.appendingPathComponent(
        "queries/\(grammar)/highlights.scm"))
  }
}
