#include <assert.h>
#include <stdio.h>
#include <string.h>
#include <tree_sitter/api.h>
#include <tree_sitter/tree-sitter-sed.h>

static void check_script(
  const TSLanguage *language,
  const char *name,
  const char *source,
  const char *highlights
) {
  assert(strcmp(ts_language_name(language), name) == 0);
  TSParser *parser = ts_parser_new();
  assert(ts_parser_set_language(parser, language));
  const uint32_t size = (uint32_t)strlen(source);
  TSTree *tree = ts_parser_parse_string(parser, NULL, source, size);
  assert(tree);
  TSNode root = ts_tree_root_node(tree);
  assert(strcmp(ts_node_type(root), "script") == 0);
  assert(!ts_node_has_error(root));
  assert(ts_node_start_byte(root) == 0);
  assert(ts_node_end_byte(root) == size);

  uint32_t offset;
  TSQueryError error;
  TSQuery *query = ts_query_new(
    language,
    highlights,
    (uint32_t)strlen(highlights),
    &offset,
    &error
  );
  assert(query);
  TSQueryCursor *cursor = ts_query_cursor_new();
  ts_query_cursor_exec(cursor, query, root);
  TSQueryMatch match;
  uint32_t index;
  while (ts_query_cursor_next_capture(cursor, &match, &index)) {
    TSQueryCapture capture = match.captures[index];
    uint32_t length;
    const char *capture_name =
      ts_query_capture_name_for_id(query, capture.index, &length);
    if (length != 8 || memcmp(capture_name, "operator", length) != 0) continue;
    const uint32_t start = ts_node_start_byte(capture.node);
    const uint32_t end = ts_node_end_byte(capture.node);
    printf("%s: captured %.*s\n", name, (int)(end - start), source + start);
  }
  ts_query_cursor_delete(cursor);
  ts_query_delete(query);
  ts_tree_delete(tree);
  ts_parser_delete(parser);
}

int main(int argc, char **argv) {
  assert(argc == 3);
  check_script(tree_sitter_sed(), "sed", "/a\\+/p", argv[1]);
  check_script(tree_sitter_sed_ere(), "sed_ere", "/a+/p", argv[2]);
  return 0;
}
