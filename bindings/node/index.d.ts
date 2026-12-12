import type { Language } from "tree-sitter";

type Grammar = Language & {
  HIGHLIGHTS_QUERY: string;
};

export declare const sed: Grammar;
export declare const sed_ere: Grammar;
