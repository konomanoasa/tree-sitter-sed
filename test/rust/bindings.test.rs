use tree_sitter::{Language, Parser, Query, QueryCursor, StreamingIterator};
use tree_sitter_sed as grammar;

fn check_language(
  name: &str,
  language: Language,
  node_types: &str,
  highlights: &str,
) {
  let mut parser = Parser::new();
  parser.set_language(&language).unwrap();
  assert_eq!(language.name(), Some(name));
  let tree = parser.parse("", None).unwrap();
  let root = tree.root_node();
  assert!(!node_types.trim().is_empty());

  let query = Query::new(&language, highlights).unwrap();
  let mut cursor = QueryCursor::new();
  let mut matches = cursor.matches(&query, root, b"".as_slice());
  while matches.next().is_some() {}
}

#[test]
fn sed_parses_empty_input_and_runs_highlights() {
  check_language(
    "sed",
    grammar::LANGUAGE_SED.into(),
    grammar::NODE_TYPES_SED,
    grammar::HIGHLIGHTS_QUERY_SED,
  );
}

#[test]
fn sed_ere_parses_empty_input_and_runs_highlights() {
  check_language(
    "sed_ere",
    grammar::LANGUAGE_SED_ERE.into(),
    grammar::NODE_TYPES_SED_ERE,
    grammar::HIGHLIGHTS_QUERY_SED_ERE,
  );
}
