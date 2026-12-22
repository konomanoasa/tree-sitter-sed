package tree_sitter_sed

// #cgo CFLAGS: -std=c17
// #include "../c/tree_sitter/tree-sitter-sed.h"
import "C"

import "unsafe"

func LanguageSed() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_sed())
}

func LanguageSedEre() unsafe.Pointer {
	return unsafe.Pointer(C.tree_sitter_sed_ere())
}
