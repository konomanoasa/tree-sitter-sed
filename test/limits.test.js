import assert from "node:assert/strict";
import { test } from "node:test";
import { sourceEndPoint } from "./support/cst.js";
import { parseSuccessfully, runParse } from "./support/parser.js";

function parseSummary(scope, source, timeoutMicros) {
  const result = runParse(scope, source, [
    "--quiet",
    "--json-summary",
    "--timeout",
    String(timeoutMicros),
  ]);
  const start = result.stdout.indexOf("{\n");
  assert.notEqual(start, -1, "parser produced no summary");
  const { parse_summaries: summaries } = JSON.parse(result.stdout.slice(start));
  assert.equal(summaries?.length, 1, "parser produced no complete root");
  const summary = summaries[0];
  assert.equal(
    `${summary.end.row}:${summary.end.column}`,
    sourceEndPoint(source),
    "root must reach the source end",
  );
  assert.equal(
    summary.bytes,
    Buffer.byteLength(source),
    "parser omitted source bytes",
  );
  return summary;
}

const largeCommandCount = 100_000;
const largeTextCharacters = 1024 * 1024;
const largeRegexCharacters = 100_000;
const nestedBlockDepth = 2_000;
const nestedGroupDepth = 2_000;
const resourceTimeoutMicros = 10_000_000;

for (const scope of ["source.sed", "source.sed.ere"]) {
  const open = scope.endsWith("ere") ? "(" : "\\(";
  const close = scope.endsWith("ere") ? ")" : "\\)";
  for (const [name, source] of [
    [`${largeCommandCount} commands`, "p;".repeat(largeCommandCount)],
    ["one MiB text operand", `a ${"x".repeat(largeTextCharacters)}`],
    [
      `${largeRegexCharacters} regex characters`,
      `s/${"a".repeat(largeRegexCharacters)}/b/`,
    ],
    [
      `${nestedBlockDepth} nested blocks`,
      `${"{".repeat(nestedBlockDepth)}p${"}".repeat(nestedBlockDepth)}`,
    ],
    [
      `${nestedGroupDepth} nested groups`,
      `s/${open.repeat(nestedGroupDepth)}a${close.repeat(nestedGroupDepth)}/b/`,
    ],
    [
      `${nestedGroupDepth} unclosed groups`,
      `s/${open.repeat(nestedGroupDepth)}a`,
    ],
  ]) {
    test(`${scope}: resources ${name}`, () => {
      const result = parseSummary(scope, source, resourceTimeoutMicros);
      assert.equal(result.successful, true, JSON.stringify(result));
    });
  }
}

for (const scope of ["source.sed", "source.sed.ere"]) {
  test(`${scope}: long decoding recovery reaches the separator and resumes parsing`, () => {
    const invalidByteCount = 2000;
    const source = Buffer.concat([
      Buffer.from("1"),
      ...Array.from({ length: invalidByteCount }, () =>
        Buffer.from([0xff, 0x2c, 0x32]),
      ),
      Buffer.from("p;p"),
    ]);
    const { nodes } = parseSuccessfully(scope, source);
    assert.equal(
      nodes.filter(({ kind }) => kind === "invalid_encoding").length,
      invalidByteCount,
    );
    assert.equal(
      nodes.filter(({ kind }) => kind === "unexpected_command_text").length,
      invalidByteCount,
    );
    assert.equal(nodes.filter(({ kind }) => kind === "command").length, 2);
    const names = nodes.filter(({ kind }) => kind === "command_name");
    assert.deepEqual(
      names.map(({ startByte, endByte }) => [startByte, endByte]),
      [[source.length - 1, source.length]],
    );
  });
}
