package tree_sitter_sed_test

import (
	"testing"

	grammar "github.com/konomanoasa/tree-sitter-sed/bindings/go"
	sitter "github.com/tree-sitter/go-tree-sitter"
)

func TestLanguagesParseSedScripts(t *testing.T) {
	for _, tc := range []struct {
		name     string
		language *sitter.Language
		source   string
		operator string
	}{
		{"sed", sitter.NewLanguage(grammar.LanguageSed()), `/a\+/p`, `\+`},
		{"sed_ere", sitter.NewLanguage(grammar.LanguageSedEre()), "/a+/p", "+"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			parser := sitter.NewParser()
			defer parser.Close()
			if err := parser.SetLanguage(tc.language); err != nil {
				t.Fatal(err)
			}
			source := []byte(tc.source)
			tree := parser.Parse(source, nil)
			if tree == nil {
				t.Fatal("parser returned no tree")
			}
			defer tree.Close()
			root := tree.RootNode()
			if root.Kind() != "script" || root.HasError() || root.Utf8Text(source) != tc.source {
				t.Fatalf("expected a complete script, got %s", root.ToSexp())
			}
			operator := root.DescendantForByteRange(2, 3)
			if operator == nil || operator.Kind() != "regex_operator" || operator.Utf8Text(source) != tc.operator {
				t.Fatalf("expected operator %q, got %s", tc.operator, root.ToSexp())
			}
		})
	}
}
