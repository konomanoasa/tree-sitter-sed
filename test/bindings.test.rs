use tree_sitter::{Language, Parser, Query, QueryCursor, StreamingIterator};
use tree_sitter_sed as grammar;

fn assert_binding(
  name: &str,
  language: Language,
  node_types: &str,
  highlights: &str,
  source: &str,
) {
  let mut parser = Parser::new();
  parser.set_language(&language).unwrap();
  assert_eq!(language.name(), Some(name));
  let tree = parser.parse(source, None).unwrap();
  let root = tree.root_node();
  assert_eq!(root.kind(), "script");
  assert_eq!(root.byte_range(), 0..source.len());
  assert!(!root.has_error());
  assert!(node_types.contains("\"script\""));
  let query = Query::new(&language, highlights).unwrap();
  let mut cursor = QueryCursor::new();
  let mut captures = cursor.captures(&query, root, source.as_bytes());
  let mut commands = Vec::new();
  while let Some((matched, index)) = captures.next() {
    let capture = matched.captures()[*index];
    if query.capture_names()[capture.index as usize] == "keyword" {
      commands.push(capture.node.utf8_text(source.as_bytes()).unwrap());
    }
  }
  assert_eq!(commands, ["p"]);
}

#[test]
fn sed_parses_a_script_and_highlights_a_command() {
  assert_binding(
    "sed",
    grammar::LANGUAGE_SED.into(),
    grammar::NODE_TYPES_SED,
    grammar::HIGHLIGHTS_QUERY_SED,
    r"/a\+/p",
  );
}

#[test]
fn sed_ere_parses_a_script_and_highlights_a_command() {
  assert_binding(
    "sed_ere",
    grammar::LANGUAGE_SED_ERE.into(),
    grammar::NODE_TYPES_SED_ERE,
    grammar::HIGHLIGHTS_QUERY_SED_ERE,
    "/a+/p",
  );
}
