import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import load from "node-gyp-build";

const binding = load(fileURLToPath(new URL("../..", import.meta.url)));

function read(path) {
  return readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
}

const highlights = read("queries/highlights.scm");

function language(name, path = name) {
  const result = binding[name];
  result.nodeTypeInfo = JSON.parse(read(`${path}/src/node-types.json`));
  result.HIGHLIGHTS_QUERY = highlights;
  return result;
}

export const sed = language("sed", ".");
export const sed_ere = language("sed_ere");
