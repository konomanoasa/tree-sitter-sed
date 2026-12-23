import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import Parser from "tree-sitter";
import { sed, sed_ere } from "tree-sitter-sed";
import { grammars, root } from "../scripts/tree-sitter.js";
import {
  issueSignatures,
  parseCst,
  publicNodes,
  sourceEndPoint,
} from "./support/cst.js";
import {
  applyEdits,
  assertIncrementalContract,
  parse,
  parseSuccessfully,
  runParse,
} from "./support/parser.js";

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

function parseCorpus(text) {
  const sections = text.split("==================\n");
  assert.equal(sections.shift(), "", "corpus must begin with a header");
  assert.equal(sections.length % 2, 0, "corpus headers must be paired");
  const cases = [];
  for (let index = 0; index < sections.length; index += 2) {
    const [name, ...attributes] = sections[index].trimEnd().split("\n");
    assert.ok(name, "corpus case must have a name");
    const languages = [];
    for (const attribute of attributes) {
      if (attribute === ":cst") continue;
      const match = /^:language\(([a-z_]+)\)$/.exec(attribute);
      assert.ok(match, `unsupported corpus attribute: ${attribute}`);
      assert.ok(!languages.includes(match[1]), `${name}: duplicate language`);
      languages.push(match[1]);
    }
    assert.ok(languages.length > 0, `${name}: missing language`);
    const body = sections[index + 1];
    const end = body.lastIndexOf("\n---\n");
    assert.notEqual(end, -1, `${name}: missing output separator`);
    const input = body.slice(0, end);
    const source = input.endsWith("\r") ? input.slice(0, -1) : input;
    cases.push({ name, languages, source });
  }
  return cases;
}

const nodeLanguages = { sed, sed_ere };
const fieldNames = [
  ...new Set(
    sed.nodeTypeInfo.flatMap((info) =>
      "fields" in info ? Object.keys(info.fields) : [],
    ),
  ),
];

function assertFieldLookups(language, source) {
  const parser = new Parser();
  parser.setLanguage(language);
  const nodes = [parser.parse(source).rootNode];
  for (const node of nodes) {
    const fields = node.children.map((_, index) =>
      node.fieldNameForChild(index),
    );
    for (const field of fieldNames) {
      assert.equal(
        node.childForFieldName(field)?.id,
        node.children[fields.indexOf(field)]?.id,
        `${JSON.stringify(source)}: ${field} of ${node.type} at ${node.startIndex}`,
      );
    }
    nodes.push(...node.children);
  }
}

const largeCommandCount = 100_000;
const largeTextCharacters = 1024 * 1024;
const largeRegexCharacters = 100_000;
const nestedBlockDepth = 2_000;
const nestedGroupDepth = 2_000;
const resourceTimeoutMicros = 10_000_000;
const invalidUtf8 = Buffer.from([0xff, 0xfe]);

test("sed: corpus reader preserves source and language selection", () => {
  const header = "==================\n";
  const separator = "\n---\n";
  const source = "p\0\n";
  assert.deepEqual(
    parseCorpus(
      `${header}Shared input\n:language(sed)\n:language(sed_ere)\n:cst\n${header}${source}${separator}expected\n\n` +
        `${header}Input at EOF\n:language(sed)\n${header}p${separator}(script)\n`,
    ),
    [
      { name: "Shared input", languages: ["sed", "sed_ere"], source },
      { name: "Input at EOF", languages: ["sed"], source: "p" },
    ],
  );
});

const corpusDirectory = join(root, "test", "corpus");
for (const file of readdirSync(corpusDirectory).sort()) {
  const cases = parseCorpus(readFileSync(join(corpusDirectory, file), "utf8"));
  for (const [name, language] of Object.entries(nodeLanguages)) {
    test(`${name}: ${file}: field lookups return only direct children`, () => {
      for (const { languages, source } of cases) {
        if (languages.includes(name)) assertFieldLookups(language, source);
      }
    });
  }
  for (const { name, languages, source } of cases) {
    for (const language of languages) {
      const grammar = grammars.find(({ name }) => name === language);
      assert.ok(grammar, `${file}: unknown language ${language}`);
      test(`${language}: ${file}: ${name}: CST invariants and fresh determinism`, () => {
        const first = parseSuccessfully(grammar.scope, source);
        const second = parseSuccessfully(grammar.scope, source);
        issueSignatures(first.nodes);
        assert.deepEqual(second.nodes, first.nodes);
      });
    }
  }
}

for (const [name, language] of Object.entries(nodeLanguages)) {
  const open = language === sed_ere ? "(" : "\\(";
  test(`${name}: nested fields belong only to their direct owner`, () => {
    for (const source of [
      "q5",
      "0r file",
      "0~0r file",
      "+0p",
      "1:a",
      "1,:a",
      ":\0a",
      "{",
      "}{",
      "{p;1",
      "#n\n1",
      "s/a/b/gw",
      "s//b/iw",
      "s/a/b/2 0",
      `/${open}a/p`,
      `/${open}a/p;/[[:alpha:/p`,
      "/{2/p",
      "/[a/p",
      "/[a-b-c]*/p",
      "/[[:alpha:/p",
      "/[[.a.]-[[:x/p",
      "/[[=a=]-c]/p",
      String.raw`/\c\*/p`,
      String.raw`/\x5ea\x2e[\x61-\x63]\xce\xa3/p`,
      String.raw`s/\(a\)\x5c\x31/\x41\1/`,
    ]) {
      assertFieldLookups(language, source);
    }
  });

  test(`${name}: a parse resumed after any stop keeps its tree`, () => {
    const parser = new Parser();
    parser.setLanguage(language);
    for (const [opening, unit, closing] of [
      ["", "p\n}", ""],
      ["{", "p\n\ud800\n", "}"],
      ["/[", "a\ud800", "]/p"],
      ["", ";", "/[[:a:]-\\"],
    ]) {
      for (let count = 1; count <= 45; count++) {
        const source = opening + unit.repeat(count) + closing;
        let callbacks = 0;
        const countCallbacks = () => {
          callbacks++;
          return false;
        };
        const expected = parser
          .parse(source, null, { progressCallback: countCallbacks })
          .rootNode.toString();
        for (let stop = 1; stop <= callbacks; stop++) {
          let calls = 0;
          const options = { progressCallback: () => ++calls === stop };
          const context = `${JSON.stringify(unit)} x ${count}, stop ${stop}`;
          assert.equal(parser.parse(source, null, options), null, context);
          assert.equal(
            parser.parse(source, null, options).rootNode.toString(),
            expected,
            context,
          );
        }
      }
    }
  });
}

const cstSource = "# é\n1,";
const cstOutput = [
  "0:0 - 1:2   script",
  "0:0 - 1:2     command_list",
  "0:0 - 0:4       comment",
  '0:0 - 0:1         "#"',
  "0:1 - 0:4         comment_text ` é`",
  "0:4 - 1:0       command_separator",
  "0:4 - 0:5         `\\n`",
  "1:0 - 1:2       command",
  "1:0 - 1:2         address: address_clause",
  "1:0 - 1:1           address",
  "1:0 - 1:1             line_address",
  "1:0 - 1:1               first: number `1`",
  "1:1 - 1:2           address_separator `,`",
  "1:2 - 1:2           issue: syntax_issue",
  "1:2 - 1:2             incomplete_syntax",
  "1:2 - 1:2               missing_address",
  "1:2 - 1:2         issue: syntax_issue",
  "1:2 - 1:2           incomplete_syntax",
  "1:2 - 1:2             missing_command",
].join("\n");

test("sed: CST helpers retain fields, UTF-8 byte offsets and zero-width issues", () => {
  const nodes = parseCst(cstOutput, cstSource);
  assert.deepEqual(
    nodes.map(({ kind, field, parent, start, end, startByte, endByte }) => [
      kind,
      field,
      parent,
      start,
      end,
      startByte,
      endByte,
    ]),
    [
      ["script", null, null, [0, 0], [1, 2], 0, 7],
      ["command_list", null, 0, [0, 0], [1, 2], 0, 7],
      ["comment", null, 1, [0, 0], [0, 4], 0, 4],
      ['"#"', null, 2, [0, 0], [0, 1], 0, 1],
      ["comment_text", null, 2, [0, 1], [0, 4], 1, 4],
      ["command_separator", null, 1, [0, 4], [1, 0], 4, 5],
      ["command", null, 1, [1, 0], [1, 2], 5, 7],
      ["address_clause", "address", 6, [1, 0], [1, 2], 5, 7],
      ["address", null, 7, [1, 0], [1, 1], 5, 6],
      ["line_address", null, 8, [1, 0], [1, 1], 5, 6],
      ["number", "first", 9, [1, 0], [1, 1], 5, 6],
      ["address_separator", null, 7, [1, 1], [1, 2], 6, 7],
      ["syntax_issue", "issue", 7, [1, 2], [1, 2], 7, 7],
      ["incomplete_syntax", null, 12, [1, 2], [1, 2], 7, 7],
      ["missing_address", null, 13, [1, 2], [1, 2], 7, 7],
      ["syntax_issue", "issue", 6, [1, 2], [1, 2], 7, 7],
      ["incomplete_syntax", null, 15, [1, 2], [1, 2], 7, 7],
      ["missing_command", null, 16, [1, 2], [1, 2], 7, 7],
    ],
  );
  assert.deepEqual(issueSignatures(nodes), [
    {
      outcome: "incomplete_syntax",
      reason: "missing_address",
      range: "[1, 2] - [1, 2]",
    },
    {
      outcome: "incomplete_syntax",
      reason: "missing_command",
      range: "[1, 2] - [1, 2]",
    },
  ]);
});

test("sed: CST helpers reject truncated roots and malformed issue ownership", () => {
  assert.throws(() => parseCst("", cstSource), assert.AssertionError);
  assert.throws(
    () => parseCst(cstOutput, `${cstSource}p`),
    /root must reach the edited source end/,
  );
  for (const [name, before, after] of [
    ["wrong field", "issue: syntax_issue", "reason: syntax_issue"],
    [
      "outcome without an issue owner",
      "1:2 - 1:2             incomplete_syntax",
      "1:2 - 1:2           incomplete_syntax",
    ],
    [
      "reason without an outcome owner",
      "1:2 - 1:2               missing_address",
      "1:2 - 1:2             missing_address",
    ],
    [
      "outcome range differs",
      "1:2 - 1:2             incomplete_syntax",
      "1:1 - 1:2             incomplete_syntax",
    ],
    [
      "reason range differs",
      "1:2 - 1:2               missing_address",
      "1:1 - 1:2               missing_address",
    ],
  ]) {
    const nodes = parseCst(cstOutput.replace(before, after), cstSource);
    assert.throws(() => issueSignatures(nodes), assert.AssertionError, name);
  }
});

test("sed: public CST comparison retains source children inside native recovery", () => {
  const nodes = parseCst(
    [
      "0:0 - 0:1   script",
      "0:0 - 0:1     command_list",
      "0:0 - 0:1       •ERROR",
      "0:0 - 0:1         command: command",
      "0:0 - 0:1           function: simple_command",
      '0:0 - 0:1             "p"',
      "0:1 - 0:1       •MISSING",
      "0:1 - 0:1         command",
    ].join("\n"),
    "p",
  );
  assert.deepEqual(
    publicNodes(nodes).map(({ kind, field, parent }) => [kind, field, parent]),
    [
      ["script", null, null],
      ["command_list", null, 0],
      ["command", null, 1],
      ["simple_command", "function", 2],
      ['"p"', null, 3],
    ],
  );
});

for (const scope of ["source.sed", "source.sed.ere"]) {
  for (const [prefix, suffix, owner] of [
    ["s/a/", "/", "replacement"],
    ["y/", "/x/", "translation_string"],
    ["a ", "\n", "text"],
    ["r ", "\n", "filename"],
    ["b ", "\n", "label"],
    ["v ", "\n", "version"],
    ["e ", "\n", "shell_command"],
    ["s/[[:", ":]]/x/", "class_name"],
    ["s/[[.", ".]]/x/", "collating_element"],
    ["#", "\n", "comment"],
    ["s/", "/x/", "regex_branch"],
  ]) {
    test(`${scope}: invalid UTF-8 remains inside ${owner}`, () => {
      const before = Buffer.from(`${prefix}a`);
      const source = Buffer.concat([
        before,
        invalidUtf8,
        Buffer.from(`b${suffix}`),
      ]);
      const result = parseSuccessfully(scope, source);
      assert.deepEqual(
        issueSignatures(result.nodes).map(
          ({ outcome, reason }) => `${outcome}/${reason}`,
        ),
        ["invalid_syntax/invalid_encoding"],
        result.stdout,
      );
      const reason = result.nodes.find(
        (node) => node.kind === "invalid_encoding",
      );
      const issue = result.nodes[result.nodes[reason.parent].parent];
      assert.equal(result.nodes[issue.parent].kind, owner, result.stdout);
      assert.deepEqual(
        [issue.startByte, issue.endByte],
        [before.length, before.length + invalidUtf8.length],
      );
    });
  }

  for (const [prefix, suffix, owner] of [
    ["s", ";p", "command"],
    ["y", ";p", "command"],
    ["\\", ";p", "command"],
    ["1", ";p", "command"],
    ["!", ";p", "command"],
    ["s/a/x/", "p", "substitution_flags"],
  ]) {
    test(`${scope}: invalid UTF-8 after ${JSON.stringify(prefix)} belongs to ${owner}`, () => {
      const before = Buffer.from(prefix);
      const source = Buffer.concat([before, invalidUtf8, Buffer.from(suffix)]);
      const result = parseSuccessfully(scope, source);
      assert.deepEqual(
        issueSignatures(result.nodes).map(({ reason }) => reason),
        ["invalid_encoding"],
        result.stdout,
      );
      const issue = result.nodes.find((node) => node.kind === "syntax_issue");
      assert.equal(result.nodes[issue.parent].kind, owner, result.stdout);
      assert.deepEqual(
        [issue.startByte, issue.endByte],
        [before.length, before.length + invalidUtf8.length],
      );
      for (let offset = 0; offset < invalidUtf8.length; offset++) {
        const byte = before.length + offset;
        const edits = [{ byte, deleteBytes: 1, insert: "" }];
        assertIncrementalContract(
          parse(scope, applyEdits(source, edits)),
          parse(scope, source, edits),
          `${prefix} invalid byte ${byte}`,
        );
      }
    });
  }
}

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

test("isolated UTF-16 surrogates leave preceding layout outside the address clause", () => {
  for (const language of [sed, sed_ere]) {
    const parser = new Parser();
    parser.setLanguage(language);
    for (const source of ["1,2, \ud800p", "1,2, \udc00p"]) {
      const root = parser.parse(source).rootNode;
      const context = JSON.stringify(source);
      assert.equal(root.hasError, false, context);
      assert.equal(
        root.descendantsOfType("address_clause")[0].endIndex,
        4,
        context,
      );
      assert.deepEqual(
        root
          .descendantsOfType("syntax_issue")
          .map((issue) => [
            issue.firstChild?.firstChild?.type,
            issue.startIndex,
            issue.endIndex,
          ]),
        [
          ["excess_address", 3, 4],
          ["invalid_encoding", 5, 6],
          ["unexpected_command_text", 6, 7],
        ],
        context,
      );
    }
  }
});

test("a UTF-16 buffer boundary inside a character preserves the original leaf boundaries", () => {
  for (const language of [sed, sed_ere]) {
    const parser = new Parser();
    parser.setLanguage(language);
    for (const { source, leaf, issues } of [
      { source: "/a😀b/p\n", leaf: "literal [2,4)", issues: [] },
      { source: "#a日本😀éz\n", leaf: "comment_text [1,9)", issues: [] },
      {
        source: "😀\n",
        leaf: "unknown_command [0,2)",
        issues: ["unknown_command [0,2)"],
      },
      {
        source: "1, 😀p\n",
        leaf: "unknown_command [3,5)",
        issues: [
          "missing_address [3,3)",
          "unknown_command [3,5)",
          "missing_command_separator [5,5)",
        ],
      },
      {
        source: "1,2, 😀\n",
        leaf: "unknown_command [5,7)",
        issues: [
          "excess_address [3,5)",
          "missing_address [5,5)",
          "unknown_command [5,7)",
        ],
      },
      {
        source: "0,😀p\n",
        leaf: "unknown_command [2,4)",
        issues: [
          "invalid_zero_address [0,1)",
          "missing_address [2,2)",
          "unknown_command [2,4)",
          "missing_command_separator [4,4)",
        ],
      },
      {
        source: "s/a/b/😀\n",
        leaf: "unknown_substitution_flag [6,8)",
        issues: ["unknown_substitution_flag [6,8)"],
      },
      { source: "s/\\c😀/x/\n", leaf: "escape_argument [4,6)", issues: [] },
      {
        source: "/[[:al😀ha:]]/p\n",
        leaf: "class_name_text [4,10)",
        issues: [],
      },
      {
        source: "/a\\b\\{😀\\}/p\n",
        leaf: "literal [6,8)",
        issues: language === sed ? ["invalid_interval_syntax [4,6)"] : [],
      },
    ]) {
      const index = source.search(/[\ud800-\udbff]/);
      const range = (node) =>
        `${node.type} [${node.startIndex},${node.endIndex})`;
      for (const bufferSize of [2, 3, index + 2]) {
        const context = `${source} with bufferSize ${bufferSize}`;
        const root = parser.parse(source, null, { bufferSize }).rootNode;
        assert.equal(root.hasError, false, context);
        assert.equal(
          range(root.namedDescendantForIndex(index, index + 2)),
          leaf,
          context,
        );
        assert.deepEqual(
          root
            .descendantsOfType("syntax_issue")
            .map((issue) => range(issue.child(0)?.child(0))),
          issues,
          context,
        );
      }
    }
  }
});
