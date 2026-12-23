import tokenData from "./tokens.json" with { type: "json" };

const quotedSymbols = [
  "regex_boundary",
  "regex_class_escape",
  "regex_backreference",
  "invalid_interval_syntax",
  "incomplete_interval_syntax",
];

const tokens = [
  "error_sentinel",
  ...tokenData.symbols.flatMap((name) => [
    name,
    `${name}_encoded`,
    `${name}_escaped`,
  ]),
  ...quotedSymbols.flatMap((name) => [name, `${name}_encoded`]),
  "blank",
  "separator",
  "command_end",
  "unexpected_command_text",
  "decode_boundary",
  "missing_separator",
  "end_of_input",
  "boundary",
  "block_close",
  "scanned_command",
  "comment",
  "directive",
  "directive_name",
  "comment_tail",
  "comment_end",
  "operand_end",
  "number",
  "zero_number",
  "pending_zero",
  "invalid_zero",
  "address_gap",
  "first_address_gap",
  "interrupted_range",
  "address_modifier",
  "regex_start",
  "invalid_address_prefix",
  "pattern_start",
  "translation_start",
  "invalid_delimiter",
  "regex_end",
  "pattern_end",
  "replacement_end",
  "translation_middle",
  "translation_end",
  "unterminated_regex_eof",
  "unterminated_regex_line",
  "regex_character",
  "regex_escape",
  "regex_character_escape",
  "bracket_character",
  "bracket_escape",
  "bracket_character_escape",
  "utf8_start",
  "utf8_continuation",
  "incomplete_regex_operator_encoded",
  "incomplete_group_close_encoded",
  "nonempty",
  "incomplete_interval_character_encoded",
  "incomplete_interval_character_escaped",
  "literal",
  "escape",
  "character_escape",
  "line_continuation",
  "backreference",
  "match_reference",
  "case_conversion",
  "text_start",
  "inline_text_start",
  "filename",
  "word",
  "empty_operand",
  "incomplete_escape",
  "invalid_escape",
  "invalid_control_escape",
  "incomplete_control_escape",
  "invalid_encoding",
  "global_flag",
  "print_flag",
  "evaluate_flag",
  "match_flag",
  "write_flag",
  "unknown_flag",
  "pending_flag",
  "escape_argument",
];

const GLOBAL_FLAG = 1;
const PRINT_FLAG = 2;
const OCCURRENCE_FLAG = 4;

const countedFlags = [
  { token: "global_flag", type: "flag", bit: GLOBAL_FLAG },
  { token: "print_flag", type: "flag", bit: PRINT_FLAG },
  { token: "number", type: "number", bit: OCCURRENCE_FLAG },
];

const issue = ($, id, outcome = "invalid") =>
  field("issue", alias($[`_${outcome}_${id}_issue`], $.syntax_issue));
const invalidOrIncomplete = ($, id) =>
  choice(issue($, id), issue($, id, "incomplete"));
const leaf = ($, token, name) =>
  alias(
    $[name === "character_escape" ? `${token}_spelling` : `_${token}`],
    $[name],
  );

const escapeSpelling = ($, start) =>
  choice(
    start,
    seq(
      alias(start, $.escape_introducer),
      repeat1(field("argument", alias($._escape_argument, $.escape_argument))),
    ),
  );

const escapeRules = Object.fromEntries(
  tokens
    .filter(
      (name) =>
        name.endsWith("_encoded") ||
        name.endsWith("character_escape") ||
        name.endsWith("_control_escape") ||
        name === "utf8_start" ||
        name === "utf8_continuation",
    )
    .map((name) => [
      `${name}_spelling`,
      ($) => escapeSpelling($, $[`_${name}`]),
    ]),
);
const quotedSymbol = ($, name, type) =>
  choice(leaf($, name, type), leaf($, `${name}_encoded`, "character_escape"));
const symbol = ($, name, type) =>
  choice(quotedSymbol($, name, type), leaf($, `${name}_escaped`, "escape"));

const issueDefinitions = [
  [
    "invalid_interval_syntax",
    "invalid",
    ($) => quotedSymbol($, "invalid_interval_syntax", "escape"),
  ],
  [
    "invalid_interval_syntax",
    "incomplete",
    ($) => quotedSymbol($, "incomplete_interval_syntax", "escape"),
  ],
  [
    "empty_filename",
    "invalid",
    ($) => leaf($, "empty_operand", "filename_text"),
  ],
  [
    "invalid_control_escape",
    "invalid",
    ($) => leaf($, "invalid_control_escape", "character_escape"),
  ],
  [
    "invalid_control_escape",
    "incomplete",
    ($) => leaf($, "incomplete_control_escape", "character_escape"),
  ],
  [
    "invalid_relative_address",
    "invalid",
    ($) => field("count", leaf($, "number", "number")),
  ],
  ["empty_label", "invalid", ($) => leaf($, "empty_operand", "label_text")],
  [
    "first_address_gap",
    "invalid",
    ($) => $._first_address_gap,
    "missing_address",
  ],
  ["invalid_zero_address", "invalid", ($) => leaf($, "invalid_zero", "number")],
  [
    "misplaced_zero_address",
    "invalid",
    ($) => leaf($, "zero_number", "number"),
    "invalid_zero_address",
  ],
  [
    "invalid_zero_address",
    "incomplete",
    ($) => leaf($, "pending_zero", "number"),
  ],
  ["excess_range", "invalid", ($) => $._address_tail, "excess_address"],
  [
    "forbidden_address",
    "invalid",
    ($) => field("address", $.address_clause),
    "excess_address",
  ],
  ["unknown_substitution_flag", "invalid", ($) => $._unknown_flag],
  ["unknown_substitution_flag", "incomplete", ($) => $._pending_flag],
  ...countedFlags.map(({ token, type }) => [
    `duplicate_${token}`,
    "invalid",
    ($) => leaf($, token, type),
    "duplicate_substitution_flag",
  ]),
  ["zero_occurrence", "invalid", ($) => leaf($, "invalid_zero", "number")],
  ["zero_occurrence", "incomplete", ($) => leaf($, "pending_zero", "number")],
  [
    "duplicate_zero_occurrence",
    "invalid",
    ($) => invalidOrIncomplete($, "zero_occurrence"),
    "duplicate_substitution_flag",
  ],
  ["modifier_on_empty_regexp", "invalid", ($) => leaf($, "match_flag", "flag")],
  [
    "address_modifier_on_empty_regexp",
    "invalid",
    ($) => leaf($, "address_modifier", "address_modifier"),
    "modifier_on_empty_regexp",
  ],
  // Without this alias, the reason loses its literal child.
  ["unmatched_closing_brace", "invalid", () => alias("}", "}")],
  ["duplicate_negation", "invalid", () => "!"],
  [
    "unknown_command",
    "invalid",
    ($) => choice($._unknown_command, $._scanned_command),
  ],
  ["missing_command_separator", "invalid", ($) => $._missing_separator],
  ["invalid_delimiter", "invalid", ($) => $._invalid_delimiter],
  [
    "invalid_interval_character",
    "invalid",
    ($) =>
      prec.right(repeat1(symbol($, "invalid_interval_character", "literal"))),
  ],
  [
    "invalid_interval_character",
    "incomplete",
    ($) =>
      choice(
        leaf($, "incomplete_interval_character_encoded", "character_escape"),
        leaf($, "incomplete_interval_character_escaped", "escape"),
      ),
  ],
  [
    "invalid_regex_operator",
    "invalid",
    ($) => symbol($, "invalid_regex_operator", "regex_operator"),
  ],
  [
    "invalid_regex_operator",
    "incomplete",
    ($) => leaf($, "incomplete_regex_operator_encoded", "character_escape"),
  ],
  [
    "unmatched_group_close",
    "invalid",
    ($) => symbol($, "unmatched_group_close", "group_close"),
  ],
  [
    "unmatched_group_close",
    "incomplete",
    ($) => leaf($, "incomplete_group_close_encoded", "character_escape"),
  ],
  [
    "orphan_interval",
    "invalid",
    ($) => symbol($, "orphan_interval_open", "interval_open"),
    "invalid_regex_operator",
  ],
  ["invalid_encoding", "invalid", ($) => $._invalid_encoding],
  ["unexpected_command_text", "invalid", ($) => $._unexpected_command_text],
  [
    "misplaced_character_class",
    "invalid",
    ($) =>
      seq(
        symbol($, "misplaced_class_start", "compound_marker"),
        $.class_name,
        symbol($, "term_close_marker", "compound_marker"),
      ),
  ],
  ...["invalid", "incomplete"].map((outcome) => [
    "invalid_range_endpoint",
    outcome,
    ($) => choice($.character_class, $.equivalence_class),
  ]),
  [
    "invalid_range_operator",
    "invalid",
    ($) => symbol($, "invalid_range_operator", "range_operator"),
  ],
  [
    "invalid_range_operator",
    "incomplete",
    ($) => symbol($, "incomplete_range_operator", "range_operator"),
  ],
  [
    "missing_escape_character",
    "incomplete",
    ($) => escapeSpelling($, $._incomplete_escape),
  ],
  [
    "missing_escape_character",
    "invalid",
    ($) => escapeSpelling($, $._invalid_escape),
  ],
  ["unterminated_regex", "incomplete", ($) => $._unterminated_regex_eof],
  ["unterminated_regex", "invalid", ($) => $._unterminated_regex_line],
  ["missing_address", "incomplete", ($) => $._end_of_input],
  ["missing_address", "invalid", ($) => $._address_gap],
  ...[
    "missing_command",
    "missing_operand",
    "missing_closing_delimiter",
    "missing_opening_delimiter",
    "missing_bracket_element",
    "missing_interval_count",
    "unterminated_operand",
  ].flatMap((reason) => [
    [reason, "incomplete", ($) => $._end_of_input],
    [reason, "invalid", ($) => $._boundary],
  ]),
];

function defineIssueRules(definitions) {
  const rules = {};
  for (const [id, outcome, rule, reason = id] of definitions) {
    const name = `${outcome}_${id}`;
    rules[`${name}_reason`] = rule;
    rules[`_${name}_outcome`] = ($) => alias($[`${name}_reason`], $[reason]);
    rules[`_${name}_issue`] = ($) =>
      alias($[`_${name}_outcome`], $[`${outcome}_syntax`]);
  }
  return rules;
}

const verb = ($, ...spellings) =>
  field(
    "name",
    alias(
      spellings.length === 1 ? spellings[0] : choice(...spellings),
      $.command_name,
    ),
  );
const untilIssue = (items, ...issues) =>
  seq(optional(items), choice(...issues));
const splitByIssues = (run, last) =>
  choice(last, seq(repeat1(run), optional(last)));
const block = ($, closing) =>
  seq(field("opening", "{"), optional($.command_list), closing);
const addressOrNegation = ($, address) =>
  choice(
    seq(address, optional(field("negation", $.negation))),
    field("negation", $.negation),
  );
const excess = ($) => repeat(issue($, "excess_range"));
const step = ($, number) =>
  optional(
    seq(alias("~", $.address_operator), optional(field("step", number))),
  );
const relative = ($, count) =>
  prec.right(seq(alias(choice("+", "~"), $.address_operator), optional(count)));
const addressForms = ($) =>
  choice($.line_address, $.last_line_address, $.regex_address);
const closingDelimiter = ($, token, reason) =>
  choice(leaf($, token, "delimiter"), invalidOrIncomplete($, reason));
const close = ($, name, type) =>
  choice(
    symbol($, name, type),
    invalidOrIncomplete($, "missing_closing_delimiter"),
  );
const compoundClose = ($, type) =>
  choice(
    seq(
      symbol($, "term_close_marker", "compound_marker"),
      close($, "term_close", type),
    ),
    invalidOrIncomplete($, "missing_closing_delimiter"),
  );
const fileOperand = ($) =>
  choice($.filename, invalidOrIncomplete($, "missing_operand"));
const fileCommand = ($, ...spellings) =>
  seq(verb($, ...spellings), field("file", fileOperand($)));
const argumentCommand = ($, ...spellings) =>
  seq(verb($, ...spellings), optional(field("argument", $.number)));
const opaqueText = ($, token, name) =>
  choice(leaf($, token, name), issue($, "invalid_encoding"));
const word = ($, name) =>
  seq(repeat1(opaqueText($, "word", name)), $._operand_end);
const requiredOpaque = ($, token, name, empty) =>
  seq(
    choice(leaf($, token, name), issue($, empty), issue($, "invalid_encoding")),
    repeat(opaqueText($, token, name)),
    $._operand_end,
  );
const commentLine = ($, ...prefix) =>
  seq(
    ...prefix,
    repeat(opaqueText($, "comment_tail", "comment_text")),
    $._comment_end,
  );
const textOperand = ($, body) =>
  seq(
    choice(leaf($, "text_start", "text_introducer"), $._inline_text_start),
    optional(body),
    $._operand_end,
  );
const openingDelimiterRecovery = ($) => [
  invalidOrIncomplete($, "missing_opening_delimiter"),
  issue($, "invalid_delimiter"),
  $._decode_boundary,
];
const escapeIssues = ($) => [
  invalidOrIncomplete($, "invalid_control_escape"),
  invalidOrIncomplete($, "missing_escape_character"),
  issue($, "invalid_encoding"),
];
const rangeEndpoint = ($, name, outcome) => [
  field(name, choice($.bracket_character, $.collating_symbol)),
  issue($, "invalid_range_endpoint", outcome),
  ...escapeIssues($),
];
const characterForms = ($, prefix) => [
  leaf($, `${prefix}_character`, "literal"),
  leaf($, `${prefix}_escape`, "escape"),
  leaf($, `${prefix}_character_escape`, "character_escape"),
  seq(
    leaf($, "utf8_start", "character_escape"),
    repeat(leaf($, "utf8_continuation", "character_escape")),
  ),
];
const termPayload = ($, name) =>
  repeat1(choice(symbol($, "term_text", name), ...escapeIssues($)));
const compoundTerm = ($, opening, closing, name, content) =>
  seq(
    symbol($, opening, opening),
    symbol($, "term_open_marker", "compound_marker"),
    field(
      name,
      choice(
        seq($._nonempty, content),
        invalidOrIncomplete($, "missing_bracket_element"),
      ),
    ),
    compoundClose($, closing),
  );
const substitutionTail = ($, flags) => [
  field("separator", closingDelimiter($, "pattern_end", "unterminated_regex")),
  optional($.replacement),
  field(
    "closing",
    closingDelimiter($, "replacement_end", "unterminated_operand"),
  ),
  optional(flags),
];
const flags = ($, empty) =>
  choice($.write_flag, seq($[`_flags_${empty}_0`], optional($.write_flag)));

function flagRules() {
  const rules = {};
  for (const empty of [0, 1]) {
    for (let seen = 0; seen < 8; seen++) {
      rules[`_flags_${empty}_${seen}`] = ($) => {
        const then = (next) => optional($[`_flags_${empty}_${next}`]);
        return prec.right(
          choice(
            ...countedFlags.map(({ token, type, bit }) =>
              seq(
                seen & bit
                  ? issue($, `duplicate_${token}`)
                  : leaf($, token, type),
                then(seen | bit),
              ),
            ),
            seq(
              seen & OCCURRENCE_FLAG
                ? issue($, "duplicate_zero_occurrence")
                : invalidOrIncomplete($, "zero_occurrence"),
              then(seen | OCCURRENCE_FLAG),
            ),
            seq(
              choice(
                leaf($, "evaluate_flag", "flag"),
                empty
                  ? issue($, "modifier_on_empty_regexp")
                  : leaf($, "match_flag", "flag"),
                invalidOrIncomplete($, "unknown_substitution_flag"),
                issue($, "invalid_encoding"),
              ),
              then(seen),
            ),
          ),
        );
      };
    }
  }
  return rules;
}

export default function defineGrammar(name) {
  return grammar({
    name,
    extras: ($) => [$._blank, /[ \t]/],
    conflicts: ($) => [
      [$._interval_body],
      [$.command_list],
      [$._last_commands],
      [$.zero_line_address, $.invalid_misplaced_zero_address_reason],
      [$.command, $.invalid_forbidden_address_reason],
      [$.address_clause, $.single_address_clause],
      [$.address_clause, $.invalid_excess_range_reason],
    ],
    externals: ($) => tokens.map((token) => $[`_${token}`]),

    rules: {
      script: ($) =>
        choice(
          alias($.directed_commands, $.command_list),
          seq(
            optional($._blank),
            optional(alias($.root_commands, $.command_list)),
          ),
        ),
      ...escapeRules,
      directed_commands: ($) => seq($.directive, optional($._root_commands)),
      root_commands: ($) => $._root_commands,
      _root_commands: ($) => splitByIssues($._root_run, $._last_commands),
      _root_run: ($) =>
        untilIssue(
          $._commands,
          issue($, "invalid_encoding"),
          issue($, "unmatched_closing_brace"),
        ),
      command_list: ($) => splitByIssues($._command_run, $._last_commands),
      _command_run: ($) =>
        untilIssue($._commands, issue($, "invalid_encoding")),
      _commands: ($) =>
        repeat1(choice($.command, $.command_separator, $.comment)),
      // Share parse states across the first issue for command reuse.
      _last_commands: ($) => $._commands,
      command_separator: ($) => $._separator,
      command: ($) => {
        const negation = optional(field("negation", $.negation));
        return choice(
          seq(
            optional(field("address", $.address_clause)),
            negation,
            choice($._function, alias($.incomplete_block, $.block)),
          ),
          seq(
            optional(
              field(
                "address",
                alias($.single_address_clause, $.address_clause),
              ),
            ),
            negation,
            alias($.quit_command, $.numeric_command),
            $._command_ending,
          ),
          seq(
            optional(issue($, "forbidden_address")),
            negation,
            $.label_command,
          ),
          prec.dynamic(
            1,
            seq(addressOrNegation($, issue($, "forbidden_address")), $.comment),
          ),
          seq(
            field("address", alias($._read_zero_clause, $.address_clause)),
            alias($.read_command, $.file_command),
            $._command_ending,
          ),
          seq(
            addressOrNegation($, field("address", $.address_clause)),
            choice(
              seq(invalidOrIncomplete($, "missing_command"), $._command_ending),
              $._command_recovery,
            ),
          ),
        );
      },
      _command_ending: ($) =>
        choice(
          $._command_recovery,
          $._command_end,
          issue($, "missing_command_separator"),
        ),
      _command_recovery: ($) =>
        prec.right(
          seq(
            issue($, "invalid_encoding"),
            repeat(
              choice(
                issue($, "invalid_encoding"),
                issue($, "unexpected_command_text"),
              ),
            ),
          ),
        ),
      address_clause: ($) =>
        choice(
          seq($._first_address, optional(seq($._address_tail, excess($)))),
          seq(issue($, "first_address_gap"), $._address_tail, excess($)),
          seq(
            alias($._zero_address, $.address),
            alias(",", $.address_separator),
            alias($._regex_only_address, $.address),
            excess($),
          ),
        ),
      single_address_clause: ($) =>
        choice(
          seq(
            choice(
              $._first_address,
              alias($._misplaced_zero_address, $.address),
            ),
            excess($),
          ),
          seq(issue($, "first_address_gap"), repeat1(issue($, "excess_range"))),
        ),
      _first_address: ($) =>
        choice($.address, alias($.first_relative_address, $.relative_address)),
      first_relative_address: ($) =>
        relative(
          $,
          choice(
            field("count", leaf($, "zero_number", "number")),
            issue($, "invalid_relative_address"),
          ),
        ),
      _read_zero_clause: ($) => alias($._zero_address, $.address),
      _misplaced_zero_address: ($) =>
        alias($.misplaced_zero_line_address, $.line_address),
      misplaced_zero_line_address: ($) =>
        seq(
          issue($, "misplaced_zero_address"),
          step($, leaf($, "zero_number", "number")),
        ),
      _address_tail: ($) =>
        choice(
          leaf($, "interrupted_range", "address_separator"),
          seq(
            alias(",", $.address_separator),
            choice(
              alias($._range_end_address, $.address),
              $.relative_address,
              invalidOrIncomplete($, "missing_address"),
            ),
          ),
        ),
      address: addressForms,
      _range_end_address: addressForms,
      _regex_only_address: ($) => $.regex_address,
      _zero_address: ($) => alias($.zero_line_address, $.line_address),
      zero_line_address: ($) =>
        seq(
          field("first", leaf($, "zero_number", "number")),
          step($, leaf($, "zero_number", "number")),
        ),
      line_address: ($) =>
        choice(
          seq(field("first", leaf($, "number", "number")), step($, $.number)),
          seq(
            invalidOrIncomplete($, "invalid_zero_address"),
            step($, leaf($, "zero_number", "number")),
          ),
        ),
      last_line_address: () => "$",
      relative_address: ($) => relative($, field("count", $.number)),
      number: ($) => choice($._number, $._zero_number),
      negation: ($) => seq("!", repeat(issue($, "duplicate_negation"))),
      regex_address: ($) => {
        const closing = field(
          "closing",
          closingDelimiter($, "regex_end", "unterminated_regex"),
        );
        return choice(
          seq(
            field("opening", leaf($, "invalid_address_prefix", "delimiter")),
            choice(...openingDelimiterRecovery($)),
          ),
          seq(
            field("opening", leaf($, "regex_start", "delimiter")),
            choice(
              seq($.regular_expression, closing, repeat($.address_modifier)),
              seq(
                closing,
                repeat(issue($, "address_modifier_on_empty_regexp")),
              ),
            ),
          ),
        );
      },
      address_modifier: ($) => $._address_modifier,
      _function: ($) =>
        choice(
          $.branch_command,
          $.version_command,
          seq(
            choice(
              $.simple_command,
              $.block,
              $.substitute_command,
              $.translate_command,
              $.text_command,
              $.file_command,
              $.execute_command,
              $.numeric_command,
              issue($, "unknown_command"),
            ),
            $._command_ending,
          ),
        ),
      simple_command: ($) =>
        verb(
          $,
          "d",
          "D",
          "g",
          "G",
          "h",
          "H",
          "n",
          "N",
          "p",
          "P",
          "x",
          "=",
          "F",
          "z",
        ),
      numeric_command: ($) => argumentCommand($, "l"),
      quit_command: ($) => argumentCommand($, "q", "Q"),
      version_command: ($) =>
        prec.right(seq(verb($, "v"), optional(field("version", $.version)))),
      version: ($) => word($, "version_text"),
      block: ($) => {
        const closing = field("closing", alias($._block_close, "}"));
        return block(
          $,
          choice(
            prec.dynamic(
              2,
              seq(addressOrNegation($, issue($, "forbidden_address")), closing),
            ),
            closing,
          ),
        );
      },
      incomplete_block: ($) =>
        block($, issue($, "missing_closing_delimiter", "incomplete")),
      branch_command: ($) =>
        prec.right(
          seq(verb($, "b", "t", "T"), optional(field("label", $.label))),
        ),
      label_command: ($) =>
        seq(
          verb($, ":"),
          field(
            "label",
            choice(
              alias($.required_label, $.label),
              invalidOrIncomplete($, "missing_operand"),
            ),
          ),
        ),
      file_command: ($) => fileCommand($, "r", "R", "w", "W"),
      read_command: ($) => fileCommand($, "r"),
      label: ($) => word($, "label_text"),
      required_label: ($) =>
        requiredOpaque($, "word", "label_text", "empty_label"),
      filename: ($) =>
        requiredOpaque($, "filename", "filename_text", "empty_filename"),
      shell_command: ($) =>
        repeat1(choice(leaf($, "literal", "shell_text"), $._operand_escape)),
      execute_command: ($) =>
        seq(
          verb($, "e"),
          optional(textOperand($, field("command", $.shell_command))),
        ),
      text_command: ($) =>
        seq(
          verb($, "a", "c", "i"),
          choice(
            textOperand($, $.text),
            issue($, "missing_operand", "incomplete"),
          ),
        ),
      text: ($) => repeat1($._operand_piece),
      substitute_command: ($) =>
        prec.right(
          seq(
            verb($, "s"),
            choice(
              seq(
                field("opening", leaf($, "pattern_start", "delimiter")),
                choice(
                  seq(
                    $.regular_expression,
                    ...substitutionTail($, $.substitution_flags),
                  ),
                  seq(
                    ...substitutionTail(
                      $,
                      alias($.empty_regexp_flags, $.substitution_flags),
                    ),
                  ),
                ),
              ),
              ...openingDelimiterRecovery($),
            ),
          ),
        ),
      substitution_flags: ($) => flags($, 0),
      empty_regexp_flags: ($) => flags($, 1),
      write_flag: ($) => seq(leaf($, "write_flag", "flag"), fileOperand($)),
      replacement_reference: ($) =>
        seq(
          alias($._backreference, "\\"),
          field("group", alias($._escape_argument, $.group_number)),
        ),
      replacement: ($) =>
        repeat1(
          choice(
            $._operand_piece,
            $.replacement_reference,
            leaf($, "match_reference", "matched_text_reference"),
            leaf($, "case_conversion", "case_conversion"),
          ),
        ),
      translate_command: ($) =>
        seq(
          verb($, "y"),
          choice(
            seq(
              field("opening", leaf($, "translation_start", "delimiter")),
              optional(field("source", $.translation_string)),
              field(
                "separator",
                closingDelimiter(
                  $,
                  "translation_middle",
                  "unterminated_operand",
                ),
              ),
              optional(field("destination", $.translation_string)),
              field(
                "closing",
                closingDelimiter($, "translation_end", "unterminated_operand"),
              ),
            ),
            ...openingDelimiterRecovery($),
          ),
        ),
      translation_string: ($) => repeat1($._operand_piece),
      _operand_piece: ($) =>
        choice(leaf($, "literal", "literal"), $._operand_escape),
      _operand_escape: ($) =>
        choice(
          leaf($, "escape", "escape"),
          leaf($, "character_escape", "character_escape"),
          leaf($, "line_continuation", "line_continuation"),
          ...escapeIssues($),
        ),
      comment: ($) => commentLine($, alias($._comment, "#")),
      directive: ($) =>
        commentLine(
          $,
          alias($._directive, "#"),
          leaf($, "directive_name", "directive_text"),
        ),
      regular_expression: ($) => field("body", $.alternation),
      alternation: ($) =>
        choice(
          $.regex_branch,
          seq(
            optional($.regex_branch),
            repeat1(
              seq(
                symbol($, "alternation", "regex_operator"),
                optional($.regex_branch),
              ),
            ),
          ),
        ),
      regex_branch: ($) => splitByIssues($._regex_run, $._regex_items),
      _regex_run: ($) => untilIssue($._regex_items, $._regex_issue),
      _regex_items: ($) => repeat1(choice($.repetition, $._regex_atom)),
      repetition: ($) =>
        prec.right(
          1,
          seq(
            choice(field("operand", $._regex_atom), $._regex_issue),
            repeat1(
              field(
                "quantifier",
                choice(symbol($, "quantifier", "regex_operator"), $.interval),
              ),
            ),
          ),
        ),
      _regex_atom: ($) =>
        choice(
          $.regex_character,
          $.wildcard,
          $.anchor,
          $.word_boundary,
          $.regex_character_class,
          $.backreference,
          $.group,
          $.bracket_expression,
          alias($.orphan_interval, $.interval),
        ),
      _regex_issue: ($) =>
        choice(
          invalidOrIncomplete($, "invalid_regex_operator"),
          invalidOrIncomplete($, "unmatched_group_close"),
          ...escapeIssues($),
        ),
      regex_character: ($) =>
        choice(
          invalidOrIncomplete($, "invalid_interval_syntax"),
          ...characterForms($, "regex"),
        ),
      wildcard: ($) => symbol($, "regex_dot", "regex_operator"),
      anchor: ($) => symbol($, "regex_anchor", "regex_operator"),
      word_boundary: ($) => quotedSymbol($, "regex_boundary", "regex_operator"),
      regex_character_class: ($) =>
        quotedSymbol($, "regex_class_escape", "regex_operator"),
      backreference: ($) =>
        seq(
          choice(
            alias($._regex_backreference, "\\"),
            leaf($, "regex_backreference_encoded", "character_escape"),
          ),
          field("group", symbol($, "reference_number", "group_number")),
        ),
      group: ($) =>
        seq(
          field("opening", symbol($, "group_open", "group_open")),
          optional(field("body", $.regular_expression)),
          field("closing", close($, "group_close", "group_close")),
        ),
      interval_count: ($) => prec.right(repeat1(symbol($, "count", "number"))),
      interval: ($) =>
        seq(
          field("opening", symbol($, "interval_open", "interval_open")),
          $._interval_body,
        ),
      orphan_interval: ($) =>
        seq(issue($, "orphan_interval"), $._interval_body),
      _interval_issue: ($) =>
        choice(
          invalidOrIncomplete($, "invalid_interval_character"),
          ...escapeIssues($),
          seq(
            choice(
              leaf($, "regex_escape", "escape"),
              leaf($, "regex_character_escape", "character_escape"),
            ),
            issue($, "invalid_encoding"),
          ),
        ),
      _interval_body: ($) => {
        const counts = (name) =>
          repeat(choice(field(name, $.interval_count), $._interval_issue));
        return seq(
          choice($._nonempty, invalidOrIncomplete($, "missing_interval_count")),
          choice(
            counts("count"),
            seq(
              counts("minimum"),
              symbol($, "interval_comma", "interval_separator"),
              counts("maximum"),
            ),
          ),
          field("closing", close($, "interval_close", "interval_close")),
        );
      },
      bracket_expression: ($) =>
        seq(
          field("opening", symbol($, "bracket_open", "bracket_open")),
          optional(symbol($, "bracket_negation", "regex_operator")),
          choice(
            splitByIssues($._bracket_run, $._bracket_items),
            issue($, "misplaced_character_class"),
            invalidOrIncomplete($, "missing_bracket_element"),
          ),
          field("closing", close($, "bracket_close", "bracket_close")),
        ),
      _bracket_run: ($) => untilIssue($._bracket_items, ...escapeIssues($)),
      _bracket_items: ($) => repeat1(choice($.range, $._bracket_atom)),
      _bracket_atom: ($) =>
        choice(
          $.bracket_character,
          $.character_class,
          $.collating_symbol,
          $.equivalence_class,
        ),
      bracket_character: ($) => choice(...characterForms($, "bracket")),
      range: ($) =>
        prec.right(
          1,
          seq(
            choice(
              seq(
                $._range_start,
                field("operator", symbol($, "range_dash", "range_operator")),
              ),
              seq(
                $._pending_range_start,
                field(
                  "operator",
                  symbol($, "pending_range_dash", "range_operator"),
                ),
              ),
            ),
            $._range_end,
            repeat(
              seq(
                choice(
                  field(
                    "operator",
                    symbol($, "range_continuation", "range_operator"),
                  ),
                  invalidOrIncomplete($, "invalid_range_operator"),
                ),
                $._range_end,
              ),
            ),
          ),
        ),
      _range_start: ($) => choice(...rangeEndpoint($, "start", "invalid")),
      _pending_range_start: ($) =>
        choice(...rangeEndpoint($, "start", "incomplete")),
      _range_end: ($) => choice(...rangeEndpoint($, "end", "invalid")),
      class_name: ($) => termPayload($, "class_name_text"),
      collating_element: ($) => termPayload($, "collating_text"),
      character_class: ($) =>
        compoundTerm($, "class_open", "class_close", "name", $.class_name),
      collating_symbol: ($) =>
        compoundTerm(
          $,
          "collating_open",
          "collating_close",
          "element",
          $.collating_element,
        ),
      equivalence_class: ($) =>
        compoundTerm(
          $,
          "equivalence_open",
          "equivalence_close",
          "element",
          $.collating_element,
        ),
      _unknown_command: () => /[^ \t\n;{}abcdDeFgGhHilnNpPqQrRstTvwWxyz=:]/,
      ...flagRules(),
      ...defineIssueRules(issueDefinitions),
    },
  });
}
