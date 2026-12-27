use tree_sitter_language::LanguageFn;

unsafe extern "C" {
  fn tree_sitter_sed() -> *const ();
  fn tree_sitter_sed_ere() -> *const ();
}

pub const LANGUAGE_SED: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_sed) };
pub const NODE_TYPES_SED: &str = include_str!("../../src/node-types.json");
pub const HIGHLIGHTS_QUERY_SED: &str =
  include_str!("../../queries/highlights.scm");

pub const LANGUAGE_SED_ERE: LanguageFn =
  unsafe { LanguageFn::from_raw(tree_sitter_sed_ere) };
pub const NODE_TYPES_SED_ERE: &str =
  include_str!("../../sed_ere/src/node-types.json");
pub const HIGHLIGHTS_QUERY_SED_ERE: &str =
  include_str!("../../sed_ere/queries/highlights.scm");
