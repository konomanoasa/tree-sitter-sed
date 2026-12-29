import assert from "node:assert/strict";
import { test } from "node:test";
import { sed, sed_ere } from "tree-sitter-sed";
import { issueSignatures } from "./support/cst.js";
import {
  applyEdits,
  assertIncrementalContract,
  createParser,
  parse,
  parseSuccessfully,
} from "./support/parser.js";

const invalidUtf8 = Buffer.from([0xff, 0xfe]);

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

test("isolated UTF-16 surrogates leave preceding layout outside the address clause", () => {
  for (const language of [sed, sed_ere]) {
    const parser = createParser(language);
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
    const parser = createParser(language);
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

for (const scope of ["source.sed", "source.sed.ere"]) {
  test(`${scope}: class names preserve decoding failures independently of their spelling`, () => {
    for (const [before, after] of [
      ["", ""],
      ["alpha", ""],
      ["", "z"],
      ["al", "pha"],
      ["a", "digit"],
    ]) {
      for (const { failure, reason, offset } of [
        { failure: Buffer.from([0xff]), reason: "invalid_encoding", offset: 0 },
        {
          failure: Buffer.from([0xff, 0xfe]),
          reason: "invalid_encoding",
          offset: 0,
        },
        {
          failure: Buffer.from([0x5c, 0x63, 0xff]),
          reason: "invalid_encoding",
          offset: 2,
        },
        {
          failure: Buffer.from([0x5c, 0x63, 0x5c, 0xff]),
          reason: "invalid_encoding",
          offset: 3,
        },
        {
          failure: Buffer.from("\\c\\"),
          reason: "invalid_control_escape",
          offset: 0,
        },
      ]) {
        const prefix = `/[[:${before}`;
        const suffix = `${after}:][:unknown:]]/p`;
        const source = Buffer.concat([
          Buffer.from(prefix),
          failure,
          Buffer.from(suffix),
        ]);
        const end = prefix.length + failure.length + after.length;
        const result = parseSuccessfully(scope, source);
        assert.deepEqual(issueSignatures(result.nodes), [
          {
            outcome: "invalid_syntax",
            reason,
            range: `[0, ${prefix.length + offset}] - [0, ${prefix.length + failure.length}]`,
          },
        ]);
        assert.deepEqual(
          result.nodes
            .filter(({ kind }) => kind === "class_name")
            .map(({ field, startByte, endByte }) => [
              field,
              startByte,
              endByte,
            ]),
          [
            ["name", 4, end],
            ["name", end + 4, end + 11],
          ],
        );
        const edits = [{ byte: 4, deleteBytes: end - 4, insert: "alpha" }];
        assertIncrementalContract(
          parseSuccessfully(scope, applyEdits(source, edits)),
          parseSuccessfully(scope, source, edits),
          `${before}/${after}/${reason}: repair class name`,
        );
        const changePrefix = [
          { byte: 4, deleteBytes: before.length, insert: "z" },
        ];
        assertIncrementalContract(
          parseSuccessfully(scope, applyEdits(source, changePrefix)),
          parseSuccessfully(scope, source, changePrefix),
          `${before}/${after}/${reason}: change class prefix`,
        );
      }
    }
  });

  test(`${scope}: misplaced classes retain independent decoding failures`, () => {
    for (const [opening, closing] of [
      ["/[:", ":]/p"],
      ["/[^:", ":]/p"],
      [String.raw`/[\x3a`, String.raw`\x3a]/p`],
    ]) {
      for (const [before, after] of [
        ["a", "b"],
        ["", "alpha"],
        ["alpha", ""],
        ["", ""],
      ]) {
        for (const failure of [
          Buffer.from([0xff]),
          Buffer.from([0xe3, 0x81]),
        ]) {
          const source = Buffer.concat([
            Buffer.from(opening + before),
            failure,
            Buffer.from(after + closing),
          ]);
          const { nodes } = parseSuccessfully(scope, source);
          const failureStart = opening.length + before.length;
          const failureEnd = failureStart + failure.length;
          const markerStart = opening.startsWith("/[^:") ? 3 : 2;
          assert.deepEqual(issueSignatures(nodes), [
            {
              outcome: "invalid_syntax",
              reason: "misplaced_character_class",
              range: `[0, ${markerStart}] - [0, ${source.length - 3}]`,
            },
            {
              outcome: "invalid_syntax",
              reason: "invalid_encoding",
              range: `[0, ${failureStart}] - [0, ${failureEnd}]`,
            },
          ]);
          const name = nodes.findIndex((node) => node.kind === "class_name");
          assert.notEqual(name, -1);
          assert.equal(
            nodes[nodes[name].parent].kind,
            "misplaced_character_class",
          );
          assert.deepEqual(
            nodes
              .filter((node) => node.parent === name)
              .map((node) => [node.kind, node.startByte, node.endByte]),
            [
              ...(before
                ? [["class_name_text", opening.length, failureStart]]
                : []),
              ["syntax_issue", failureStart, failureEnd],
              ...(after
                ? [["class_name_text", failureEnd, failureEnd + after.length]]
                : []),
            ],
          );
        }
      }
    }
    for (const [prefix, suffix] of [
      ["/[:a-", "b:]/p"],
      ["/[:a", "-b:]/p"],
      ["/[[:al", "pha:]]/p"],
      ["/[:a", "b]/p"],
      ["/[:a", "b:"],
    ]) {
      const source = Buffer.concat([
        Buffer.from(prefix),
        Buffer.from([0xff]),
        Buffer.from(suffix),
      ]);
      const issues = issueSignatures(parseSuccessfully(scope, source).nodes);
      assert.equal(
        issues.some(({ reason }) => reason === "misplaced_character_class"),
        false,
      );
      assert.deepEqual(
        issues.filter(({ reason }) => reason === "invalid_encoding"),
        [
          {
            outcome: "invalid_syntax",
            reason: "invalid_encoding",
            range: `[0, ${prefix.length}] - [0, ${prefix.length + 1}]`,
          },
        ],
      );
    }
  });

  test(`${scope}: misplaced class lookahead follows decoding and bracket edits`, () => {
    const source = "/[:alΣpha:]/p";
    const damage = [{ byte: 5, deleteBytes: 1, insert: "" }];
    const damaged = applyEdits(source, damage);
    const fresh = parseSuccessfully(scope, damaged);
    assert.deepEqual(
      issueSignatures(fresh.nodes).map(({ reason }) => reason),
      ["misplaced_character_class", "invalid_encoding"],
    );
    assertIncrementalContract(
      fresh,
      parseSuccessfully(scope, source, damage),
      "split class name character",
    );
    for (const { edits, reasons } of [
      {
        edits: [{ byte: 5, deleteBytes: 1, insert: "Σ" }],
        reasons: ["misplaced_character_class"],
      },
      {
        edits: [
          { byte: 2, deleteBytes: 0, insert: "[" },
          { byte: damaged.length - 1, deleteBytes: 0, insert: "]" },
        ],
        reasons: ["invalid_encoding"],
      },
      {
        edits: [{ byte: damaged.length - 4, deleteBytes: 1, insert: "" }],
        reasons: ["invalid_encoding"],
      },
      {
        edits: [{ byte: damaged.length - 3, deleteBytes: 3, insert: "" }],
        reasons: [
          "invalid_encoding",
          "missing_closing_delimiter",
          "unterminated_regex",
          "missing_command",
        ],
      },
    ]) {
      const modified = applyEdits(damaged, edits);
      const expected = parseSuccessfully(scope, modified);
      assert.deepEqual(
        issueSignatures(expected.nodes).map(({ reason }) => reason),
        reasons,
      );
      assertIncrementalContract(
        expected,
        parseSuccessfully(scope, damaged, edits),
        JSON.stringify(edits),
      );
    }
    const partial = damaged.subarray(0, damaged.length - 3);
    assertIncrementalContract(
      fresh,
      parseSuccessfully(scope, partial, [
        { byte: partial.length, deleteBytes: 0, insert: "]/p" },
      ]),
      "complete misplaced class after decoding failure",
    );
  });

  test(`${scope}: completing and editing a class name preserves its escape or decoding issue`, () => {
    for (const { failure, reason } of [
      { failure: Buffer.from([0xff]), reason: "invalid_encoding" },
      { failure: Buffer.from("\\c\\"), reason: "invalid_control_escape" },
    ]) {
      const source = Buffer.concat([
        Buffer.from("/[[:al"),
        failure,
        Buffer.from("p"),
      ]);
      const reasons = (nodes) =>
        issueSignatures(nodes).map((issue) => issue.reason);
      assert.deepEqual(reasons(parseSuccessfully(scope, source).nodes), [
        reason,
        "missing_closing_delimiter",
        "missing_closing_delimiter",
        "unterminated_regex",
        "missing_command",
      ]);
      const completion = [
        { byte: source.length, deleteBytes: 0, insert: "ha:]]/p" },
      ];
      const completed = applyEdits(source, completion);
      const fresh = parseSuccessfully(scope, completed);
      assert.deepEqual(reasons(fresh.nodes), [reason]);
      assertIncrementalContract(
        fresh,
        parseSuccessfully(scope, source, completion),
        "complete class after a damaged span",
      );
      const change = [{ byte: source.length, deleteBytes: 2, insert: "z" }];
      const edited = applyEdits(completed, change);
      const changed = parseSuccessfully(scope, edited);
      assert.deepEqual(reasons(changed.nodes), [reason]);
      assertIncrementalContract(
        changed,
        parseSuccessfully(scope, completed, change),
        "change class suffix",
      );
      const restore = [{ byte: source.length, deleteBytes: 1, insert: "ha" }];
      assertIncrementalContract(
        fresh,
        parseSuccessfully(scope, edited, restore),
        "restore class suffix",
      );
      const split = Buffer.concat([source, failure, Buffer.from("ha:]]/p")]);
      assert.deepEqual(reasons(parseSuccessfully(scope, split).nodes), [
        reason,
        reason,
      ]);
    }
  });

  test(`${scope}: interval characters remain independent of adjacent decoding failures`, () => {
    const opening = scope === "source.sed" ? String.raw`/a\{` : "/a{";
    const closing = scope === "source.sed" ? String.raw`\}/p` : "}/p";
    for (const introducer of ["", "\\", String.raw`\x5c`, String.raw`\c`]) {
      for (const badFirst of [false, true]) {
        const content = Buffer.concat([
          Buffer.from(`${badFirst ? "x" : "1"}${introducer}`),
          Buffer.from([0xff]),
          Buffer.from(badFirst ? "2" : "x"),
        ]);
        const source = Buffer.concat([
          Buffer.from(opening),
          content,
          Buffer.from(closing),
        ]);
        const base = opening.length;
        const faults = badFirst
          ? [
              { reason: "invalid_interval_character", byte: base },
              {
                reason: "invalid_encoding",
                byte: base + 1 + introducer.length,
              },
            ]
          : [
              {
                reason: "invalid_encoding",
                byte: base + 1 + introducer.length,
              },
              {
                reason: "invalid_interval_character",
                byte: base + 2 + introducer.length,
              },
            ];
        assert.deepEqual(
          issueSignatures(parseSuccessfully(scope, source).nodes),
          faults.map(({ reason, byte }) => ({
            outcome: "invalid_syntax",
            reason,
            range: `[0, ${byte}] - [0, ${byte + 1}]`,
          })),
        );
      }
    }
  });

  test(`${scope}: undecodable interval escapes preserve prefixes, counts, and closing`, () => {
    const opening = scope === "source.sed" ? String.raw`s/a\{` : "s/a{";
    const closing = scope === "source.sed" ? String.raw`\}` : "}";
    for (const [introducer, kind] of [
      ["\\", "escape"],
      [String.raw`\x5c`, "character_escape"],
      [String.raw`\c`, "character_escape"],
    ]) {
      for (const failure of [Buffer.from([0xff]), Buffer.from([0xe3, 0x81])]) {
        for (const { before, after, counts } of [
          { before: "", after: "", counts: [] },
          {
            before: "1",
            after: "2,3",
            counts: [
              ["minimum", "1"],
              ["minimum", "2"],
              ["maximum", "3"],
            ],
          },
          {
            before: "1,",
            after: "2",
            counts: [
              ["minimum", "1"],
              ["maximum", "2"],
            ],
          },
        ]) {
          const prefix = opening + before;
          const failureStart = prefix.length + introducer.length;
          const failureEnd = failureStart + failure.length;
          const source = Buffer.concat([
            Buffer.from(prefix + introducer),
            failure,
            Buffer.from(`${after}${closing}/r/`),
          ]);
          const { nodes } = parseSuccessfully(scope, source);
          assert.deepEqual(issueSignatures(nodes), [
            {
              outcome: "invalid_syntax",
              reason: "invalid_encoding",
              range: `[0, ${failureStart}] - [0, ${failureEnd}]`,
            },
          ]);
          const interval = nodes.findIndex((node) => node.kind === "interval");
          assert.notEqual(interval, -1);
          const children = nodes.filter((node) => node.parent === interval);
          assert.deepEqual(
            children
              .filter((node) =>
                ["escape", "character_escape"].includes(node.kind),
              )
              .map((node) => [node.kind, node.startByte, node.endByte]),
            [[kind, prefix.length, failureStart]],
          );
          assert.deepEqual(
            children
              .filter((node) => node.kind === "interval_count")
              .map((node) => [
                node.field,
                source.subarray(node.startByte, node.endByte).toString(),
              ]),
            counts,
          );
          assert.deepEqual(
            children
              .filter((node) => node.field === "closing")
              .map((node) => [node.kind, node.startByte, node.endByte]),
            [
              [
                "interval_close",
                failureEnd + after.length,
                failureEnd + after.length + closing.length,
              ],
            ],
          );
          assert.equal(
            children.filter((node) => node.kind === "syntax_issue").length,
            1,
          );
        }
      }
    }
  });

  test(`${scope}: interval escape decoding failures track edits and repairs`, () => {
    const opening = scope === "source.sed" ? String.raw`s/a\{1` : "s/a{1";
    const closing = scope === "source.sed" ? String.raw`2\}/r/` : "2}/r/";
    for (const introducer of ["\\", String.raw`\x5c`, String.raw`\c`]) {
      const source = `${opening}${introducer}Σ${closing}`;
      const damagedByte = opening.length + introducer.length;
      const damage = [{ byte: damagedByte, deleteBytes: 1, insert: "" }];
      const damaged = applyEdits(source, damage);
      const fresh = parseSuccessfully(scope, damaged);
      assert.deepEqual(issueSignatures(fresh.nodes), [
        {
          outcome: "invalid_syntax",
          reason: "invalid_encoding",
          range: `[0, ${damagedByte}] - [0, ${damagedByte + 1}]`,
        },
      ]);
      assertIncrementalContract(
        fresh,
        parseSuccessfully(scope, source, damage),
        "split the escaped multibyte character",
      );
      for (const edit of [
        {
          byte: opening.length,
          deleteBytes: introducer.length + 1,
          insert: "3",
        },
        { byte: opening.length, deleteBytes: introducer.length, insert: "" },
        { byte: damaged.length, deleteBytes: 0, insert: ";p" },
      ]) {
        const expected = parseSuccessfully(scope, applyEdits(damaged, [edit]));
        assertIncrementalContract(
          expected,
          parseSuccessfully(scope, damaged, [edit]),
          JSON.stringify(edit),
        );
        if (edit.insert === "3")
          assert.deepEqual(issueSignatures(expected.nodes), []);
      }
    }
  });

  test(`${scope}: an undecodable character after an interval escape leaves only its own issue`, () => {
    const opening = scope === "source.sed" ? String.raw`s/a\{1` : "s/a{1";
    const closing = scope === "source.sed" ? String.raw`\}/r/` : "}/r/";
    for (const [prefix, completion] of [
      [String.raw`\x5`, "c"],
      [String.raw`\o13`, "4"],
    ]) {
      const source = opening + prefix;
      assert.deepEqual(
        issueSignatures(parseSuccessfully(scope, `${source}/r/`).nodes).filter(
          ({ reason }) => reason === "invalid_interval_character",
        ),
        [
          {
            outcome: "invalid_syntax",
            reason: "invalid_interval_character",
            range: `[0, ${opening.length}] - [0, ${source.length}]`,
          },
        ],
      );
      const completed = Buffer.concat([
        Buffer.from(source + completion),
        Buffer.from([0xff]),
        Buffer.from(closing),
      ]);
      assert.deepEqual(
        issueSignatures(parseSuccessfully(scope, completed).nodes),
        [
          {
            outcome: "invalid_syntax",
            reason: "invalid_encoding",
            range: `[0, ${source.length + 1}] - [0, ${source.length + 2}]`,
          },
        ],
      );
      const removeCompletion = [
        {
          byte: source.length,
          deleteBytes: completed.length - source.length,
          insert: "",
        },
      ];
      assertIncrementalContract(
        parseSuccessfully(scope, source),
        parseSuccessfully(scope, completed, removeCompletion),
        "remove the undecodable completion",
      );
    }
  });

  for (const { prefix, suffix, names, text, owner = "command" } of [
    { prefix: "p", suffix: "", names: ["p"], text: "" },
    { prefix: "p", suffix: ";p", names: ["p", "p"], text: "" },
    { prefix: "p", suffix: "\np", names: ["p", "p"], text: "" },
    { prefix: "p", suffix: "p", names: ["p"], text: "p" },
    { prefix: "p ", suffix: " p", names: ["p"], text: " p" },
    { prefix: "{p}", suffix: ";p", names: ["p", "p"], text: "" },
    { prefix: "y/a/b/", suffix: ";p", names: ["y", "p"], text: "" },
    { prefix: "q5", suffix: ";p", names: ["q", "p"], text: "" },
    { prefix: "l", suffix: ";p", names: ["l", "p"], text: "" },
    { prefix: "=", suffix: ";p", names: ["=", "p"], text: "" },
    { prefix: "1", suffix: "p", names: [], text: "p" },
    { prefix: "1", suffix: "", names: [], text: "" },
    { prefix: "1", suffix: ";p", names: ["p"], text: "" },
    { prefix: "1!", suffix: "p", names: [], text: "p" },
    { prefix: "!", suffix: "p", names: [], text: "p" },
    { prefix: "1", suffix: "!p", names: [], text: "!p" },
    { prefix: "1,2", suffix: "p", names: [], text: "p" },
    { prefix: "/a/", suffix: "p", names: [], text: "p" },
    { prefix: "0", suffix: "r file", names: [], text: "r file" },
    { prefix: "", suffix: "p", names: ["p"], text: "", owner: "command_list" },
    { prefix: "1", suffix: ",2p", names: [], text: ",2p" },
    { prefix: "1,", suffix: "2p", names: [], text: "2p" },
    { prefix: "0", suffix: ",/a/p", names: [], text: ",/a/p" },
    { prefix: "0,", suffix: "/a/p", names: [], text: "/a/p" },
    { prefix: "s", suffix: "/a/b/;p", names: ["s", "p"], text: "/a/b/" },
    { prefix: "y", suffix: "/a/b/\np", names: ["y", "p"], text: "/a/b/" },
    { prefix: "{\\", suffix: "/a/p};p", names: ["p"], text: "/a/p" },
    { prefix: "q", suffix: "5", names: ["q"], text: "5" },
    { prefix: "Q", suffix: "5", names: ["Q"], text: "5" },
    { prefix: "l", suffix: "5", names: ["l"], text: "5" },
    { prefix: "Q", suffix: "5#c", names: ["Q"], text: "5#c" },
    { prefix: "{q", suffix: "5}", names: ["q"], text: "5" },
    { prefix: "1", suffix: "~2p", names: [], text: "~2p" },
    { prefix: "1~", suffix: "2p", names: [], text: "2p" },
    { prefix: "0", suffix: "~2p", names: [], text: "~2p" },
    { prefix: "0~", suffix: "2p", names: [], text: "2p" },
    { prefix: "1,+", suffix: "2p", names: [], text: "2p" },
    { prefix: "+", suffix: "0p", names: [], text: "0p" },
    { prefix: "+", suffix: "p", names: [], text: "p" },
    { prefix: "1", suffix: "#x", names: [], text: "#x" },
    { prefix: "1", suffix: "!#x", names: [], text: "!#x" },
    { prefix: "1", suffix: ":label", names: [], text: ":label" },
    { prefix: "1", suffix: "!", names: [], text: "!" },
    { prefix: "1", suffix: "@", names: [], text: "@" },
    { prefix: "1", suffix: "\0", names: [], text: "\0" },
    { prefix: "!", suffix: " \0", names: [], text: " \0" },
    { prefix: "1", suffix: "{p}p", names: [], text: "{p}p" },
    { prefix: "{1", suffix: "{p};p", names: ["p"], text: "{p" },
    { prefix: "p", suffix: "\r\np", names: ["p", "p"], text: "\r" },
    {
      prefix: "s/a/b/",
      suffix: ";p",
      names: ["s", "p"],
      text: "",
      owner: "substitution_flags",
    },
  ]) {
    test(`${scope}: command decoding failure between ${JSON.stringify(prefix)} and ${JSON.stringify(suffix)}`, () => {
      const source = Buffer.concat([
        Buffer.from(prefix),
        Buffer.from([0xff, 0xfe]),
        Buffer.from(suffix),
      ]);
      const start = prefix.length;
      const end = start + 2;
      const original = parseSuccessfully(scope, source);
      assert.deepEqual(issueSignatures(original.nodes), [
        {
          outcome: "invalid_syntax",
          reason: "invalid_encoding",
          range: `[0, ${start}] - [0, ${end}]`,
        },
        ...(text.length === 0
          ? []
          : [
              {
                outcome: "invalid_syntax",
                reason: "unexpected_command_text",
                range: `[0, ${end}] - [0, ${end + text.length}]`,
              },
            ]),
      ]);
      const issues = original.nodes.filter(
        ({ kind }) => kind === "syntax_issue",
      );
      assert.equal(original.nodes[issues[0].parent].kind, owner);
      assert.ok(issues.every(({ parent }) => parent === issues[0].parent));
      assert.deepEqual(
        original.nodes
          .filter(({ kind }) => kind === "command_name")
          .map(({ startByte, endByte }) =>
            source.subarray(startByte, endByte).toString(),
          ),
        names,
      );
      for (const edits of [
        [{ byte: start, deleteBytes: 2, insert: "" }],
        [{ byte: 0, deleteBytes: 0, insert: " " }],
        [{ byte: end, deleteBytes: 0, insert: ";" }],
      ]) {
        assertIncrementalContract(
          parseSuccessfully(scope, applyEdits(source, edits)),
          parseSuccessfully(scope, source, edits),
          `${prefix} invalid UTF-8 ${suffix}: ${JSON.stringify(edits)}`,
        );
      }
    });
  }

  test(`${scope}: command decoding failures retain only preceding independent violations and address clauses without layout`, () => {
    for (const { prefix, clause, expected } of [
      { prefix: "1!", clause: 1, expected: [] },
      {
        prefix: "1!!",
        clause: 1,
        expected: [["duplicate_negation", "negation", 2, 3]],
      },
      {
        prefix: "1,2,3",
        clause: 5,
        expected: [["excess_address", "address_clause", 3, 5]],
      },
      {
        prefix: "1,2q",
        clause: 3,
        expected: [["excess_address", "address_clause", 1, 3]],
      },
      { prefix: "1, \t", clause: 2, expected: [] },
      {
        prefix: "1,2, ",
        clause: 4,
        expected: [["excess_address", "address_clause", 3, 4]],
      },
      {
        prefix: ", ",
        clause: 1,
        expected: [["missing_address", "address_clause", 0, 0]],
      },
    ]) {
      const source = Buffer.concat([
        Buffer.from(prefix),
        Buffer.from([0xff]),
        Buffer.from("!!p"),
      ]);
      const { nodes } = parseSuccessfully(scope, source);
      const issues = nodes.filter(({ kind }) => kind === "syntax_issue");
      const failureEnd = prefix.length + 1;
      assert.deepEqual(
        issueSignatures(nodes).map(({ reason, range }, index) => [
          reason,
          nodes[issues[index].parent].kind,
          range,
        ]),
        [
          ...expected,
          ["invalid_encoding", "command", prefix.length, failureEnd],
          ["unexpected_command_text", "command", failureEnd, failureEnd + 3],
        ].map(([reason, owner, start, end]) => [
          reason,
          owner,
          `[0, ${start}] - [0, ${end}]`,
        ]),
      );
      assert.equal(
        nodes.find(({ kind }) => kind === "address_clause").endByte,
        clause,
      );
      assert.equal(nodes.filter(({ kind }) => kind === "command").length, 1);
      const edits = [{ byte: prefix.length, deleteBytes: 1, insert: "" }];
      assertIncrementalContract(
        parseSuccessfully(scope, applyEdits(source, edits)),
        parseSuccessfully(scope, source, edits),
        `${prefix}: remove decoding failure`,
      );
    }
  });

  test(`${scope}: repeated decoding failures preserve recovery text and block boundaries`, () => {
    const failure = Buffer.from([0xff, 0xfe]);
    for (const { parts, text, names, blocks = 0 } of [
      { parts: ["1", "~+#c"], text: ["~+#c"], names: [] },
      { parts: ["1", "~+", "1"], text: ["~+", "1"], names: [] },
      { parts: ["!", "!", ""], text: ["!", ""], names: [] },
      { parts: ["{1", "~+}"], text: ["~+"], names: [], blocks: 1 },
      { parts: ["q", "5", ",2p"], text: ["5", ",2p"], names: ["q"] },
      { parts: ["1", ",2p;1", ",2p"], text: [",2p", ",2p"], names: [] },
      {
        parts: ["{1p;1", ",2", "3!}"],
        text: [",2", "3!"],
        names: ["p"],
        blocks: 1,
      },
      { parts: ["1", ",2", "3!#c"], text: [",2", "3!#c"], names: [] },
      {
        parts: ["{q", "5", "{/#;p}\np"],
        text: ["5", "{/#"],
        names: ["q", "p", "p"],
        blocks: 1,
      },
    ]) {
      const source = Buffer.concat(
        parts.flatMap((part, index) =>
          index === 0 ? [Buffer.from(part)] : [failure, Buffer.from(part)],
        ),
      );
      const { nodes } = parseSuccessfully(scope, source);
      const issues = nodes.filter(({ kind }) => kind === "syntax_issue");
      assert.deepEqual(
        issueSignatures(nodes).map(({ reason }, index) => [
          reason,
          nodes[issues[index].parent].kind,
        ]),
        text.flatMap((part) => [
          ["invalid_encoding", "command"],
          ...(part.length === 0
            ? []
            : [["unexpected_command_text", "command"]]),
        ]),
      );
      assert.deepEqual(
        nodes
          .filter(({ kind }) => kind === "unexpected_command_text")
          .map(({ startByte, endByte }) =>
            source.subarray(startByte, endByte).toString(),
          ),
        text.filter((part) => part.length !== 0),
      );
      assert.deepEqual(
        nodes
          .filter(({ kind }) => kind === "command_name")
          .map(({ startByte, endByte }) =>
            source.subarray(startByte, endByte).toString(),
          ),
        names,
      );
      assert.equal(nodes.filter(({ kind }) => kind === "block").length, blocks);
      for (const insert of ["\n", ";", "p;"]) {
        const edits = [{ byte: 0, deleteBytes: 0, insert }];
        assertIncrementalContract(
          parseSuccessfully(scope, applyEdits(source, edits)),
          parseSuccessfully(scope, source, edits),
          `${parts.join("<invalid UTF-8>")}: ${JSON.stringify(edits)}`,
        );
      }
    }
  });

  test(`${scope}: an address after a decoding failure in a block starts a command or precedes the closing brace`, () => {
    for (const { suffix, reasons } of [
      { suffix: "1p}", reasons: ["invalid_encoding"] },
      { suffix: "/a/\n}", reasons: ["invalid_encoding", "missing_command"] },
      { suffix: "1}", reasons: ["invalid_encoding", "excess_address"] },
    ]) {
      const source = Buffer.concat([
        Buffer.from("{"),
        Buffer.from([0xff]),
        Buffer.from(suffix),
      ]);
      assert.deepEqual(
        issueSignatures(parseSuccessfully(scope, source).nodes).map(
          ({ reason }) => reason,
        ),
        reasons,
      );
    }
  });

  test(`${scope}: zero range ends remain valid at EOF and beside decoding failures`, () => {
    const failure = Buffer.from([0xff]);
    for (const { parts, outcome } of [
      { parts: ["1,0"], outcome: null },
      { parts: ["1, 0 "], outcome: null },
      { parts: ["1,0~ "], outcome: null },
      { parts: ["1,0~0"], outcome: null },
      { parts: ["1,0~0 "], outcome: null },
      { parts: ["/a/,0~ 0\t"], outcome: null },
      { parts: ["1, 0 ", failure], outcome: null },
      { parts: ["1,0~0", failure], outcome: null },
      { parts: ["0~0 "], outcome: "incomplete_syntax" },
      { parts: ["0", failure], outcome: null },
    ]) {
      const source = Buffer.concat(parts.map((part) => Buffer.from(part)));
      const zero = source.indexOf("0");
      assert.deepEqual(
        issueSignatures(parseSuccessfully(scope, source).nodes).filter(
          ({ reason }) => reason === "invalid_zero_address",
        ),
        outcome === null
          ? []
          : [
              {
                outcome,
                reason: "invalid_zero_address",
                range: `[0, ${zero}] - [0, ${zero + 1}]`,
              },
            ],
        JSON.stringify(parts.map(String)),
      );
    }
  });
}

for (const scope of ["source.sed", "source.sed.ere"]) {
  for (const [prefix, suffix, kind] of [
    ["s/[", "^]/x/", "bracket_close"],
    ["s/", "*/x/", "repetition"],
  ]) {
    test(`${scope}: invalid UTF-8 occupies the regex element before ${JSON.stringify(suffix)}`, () => {
      const source = Buffer.concat([
        Buffer.from(prefix),
        Buffer.from([0xff]),
        Buffer.from(suffix),
      ]);
      const result = parseSuccessfully(scope, source);
      assert.deepEqual(
        issueSignatures(result.nodes).map(({ reason }) => reason),
        ["invalid_encoding"],
        result.stdout,
      );
      assert.ok(
        result.nodes.some((node) => node.kind === kind),
        result.stdout,
      );
    });
  }

  for (const prefix of ["s/\\x5c", "s/\\x5c\\\\", "s/a\\"]) {
    test(`${scope}: backslash pairing before invalid UTF-8 keeps the decode failure after ${JSON.stringify(prefix)}`, () => {
      const result = parseSuccessfully(
        scope,
        Buffer.concat([
          Buffer.from(prefix),
          Buffer.from([0xff]),
          Buffer.from("/x/"),
        ]),
      );
      assert.deepEqual(issueSignatures(result.nodes), [
        {
          outcome: "invalid_syntax",
          reason: "invalid_encoding",
          range: `[0, ${prefix.length}] - [0, ${prefix.length + 1}]`,
        },
      ]);
      assert.equal(
        result.nodes.some(
          ({ kind, endByte }) =>
            (kind === "escape" || kind === "character_escape") &&
            endByte > prefix.length,
        ),
        false,
        result.stdout,
      );
    });
  }

  test(`${scope}: bracket backslash before invalid UTF-8 is literal`, () => {
    const result = parseSuccessfully(
      scope,
      Buffer.concat([
        Buffer.from("s/[\\"),
        Buffer.from([0xff]),
        Buffer.from("]/x/"),
      ]),
    );
    assert.deepEqual(
      issueSignatures(result.nodes).map(({ reason }) => reason),
      ["invalid_encoding"],
      result.stdout,
    );
    assert.equal(
      result.nodes.filter((node) => node.kind === "escape").length,
      0,
      result.stdout,
    );
  });
}

for (const [scope, open, close] of [
  ["source.sed", "\\{", "\\}"],
  ["source.sed.ere", "{", "}"],
]) {
  test(`${scope}: invalid UTF-8 is interval content`, () => {
    const result = parseSuccessfully(
      scope,
      Buffer.concat([
        Buffer.from(`s/a${open}`),
        Buffer.from([0xff]),
        Buffer.from(`${close}/b/`),
      ]),
    );
    assert.deepEqual(
      issueSignatures(result.nodes).map(({ reason }) => reason),
      ["invalid_encoding"],
      result.stdout,
    );
  });
}

test("source.sed: literal interval checks retain independent violations around unknown characters", () => {
  for (const { prefix, suffix, outcome } of [
    { prefix: String.raw`/a\b\{1`, suffix: String.raw`\}/p`, outcome: null },
    {
      prefix: String.raw`/a\b\{x`,
      suffix: String.raw`\}/p`,
      outcome: "invalid_syntax",
    },
    {
      prefix: String.raw`/a\b\{1`,
      suffix: String.raw`x\}/p`,
      outcome: "invalid_syntax",
    },
    {
      prefix: String.raw`/a\b\{,`,
      suffix: String.raw`,\}/p`,
      outcome: "invalid_syntax",
    },
    { prefix: String.raw`/a\b\{1`, suffix: String.raw`2\}/p`, outcome: null },
    { prefix: String.raw`/a\b\{`, suffix: String.raw`\}/p`, outcome: null },
    { prefix: String.raw`/a\b\{`, suffix: "", outcome: null },
    { prefix: String.raw`/a\b\{`, suffix: "/p", outcome: null },
    {
      prefix: String.raw`/a\b\{`,
      suffix: String.raw`\d9`,
      outcome: "incomplete_syntax",
    },
  ]) {
    for (const { failure, reason, offset, length } of [
      {
        failure: Buffer.from([0xff]),
        reason: "invalid_encoding",
        offset: 0,
        length: 1,
      },
      {
        failure: Buffer.from(String.raw`\c\1`),
        reason: "invalid_control_escape",
        offset: 0,
        length: 3,
      },
      {
        failure: Buffer.from([0x5c, 0x63, 0xff]),
        reason: "invalid_encoding",
        offset: 2,
        length: 1,
      },
      {
        failure: Buffer.from([0x5c, 0x63, 0x5c, 0xff]),
        reason: "invalid_encoding",
        offset: 3,
        length: 1,
      },
      {
        failure: Buffer.from([0x5c, 0xff]),
        reason: "invalid_encoding",
        offset: 1,
        length: 1,
      },
      {
        failure: Buffer.from([0x5c, 0x78, 0x35, 0x63, 0xff]),
        reason: "invalid_encoding",
        offset: 4,
        length: 1,
      },
    ]) {
      const source = Buffer.concat([
        Buffer.from(prefix),
        failure,
        Buffer.from(suffix),
      ]);
      const result = parseSuccessfully("source.sed", source);
      assert.deepEqual(issueSignatures(result.nodes), [
        ...(outcome
          ? [
              {
                outcome,
                reason: "invalid_interval_syntax",
                range: "[0, 4] - [0, 6]",
              },
            ]
          : []),
        {
          outcome: "invalid_syntax",
          reason,
          range: `[0, ${prefix.length + offset}] - [0, ${prefix.length + offset + length}]`,
        },
        ...(!suffix.endsWith("/p")
          ? [
              {
                outcome: "incomplete_syntax",
                reason: "unterminated_regex",
                range: `[0, ${source.length}] - [0, ${source.length}]`,
              },
              {
                outcome: "incomplete_syntax",
                reason: "missing_command",
                range: `[0, ${source.length}] - [0, ${source.length}]`,
              },
            ]
          : []),
      ]);
      const edits = [
        { byte: 6, deleteBytes: source.length - 6, insert: String.raw`1\}/p` },
      ];
      assertIncrementalContract(
        parseSuccessfully("source.sed", applyEdits(source, edits)),
        parseSuccessfully("source.sed", source, edits),
        `${prefix}: repair literal interval`,
      );
    }
  }
});
