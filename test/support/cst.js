import assert from "node:assert/strict";

export function sourceEndPoint(source) {
  const bytes = Buffer.from(source);
  let row = 0;
  for (const byte of bytes) if (byte === 0x0a) row++;
  return `${row}:${bytes.length - bytes.lastIndexOf(0x0a) - 1}`;
}

function lineOffsets(bytes) {
  const offsets = [0];
  const newlineByte = 0x0a;
  for (const [index, byte] of bytes.entries()) {
    if (byte === newlineByte) offsets.push(index + 1);
  }
  return offsets;
}

function* cstRows(output) {
  for (const line of output.split("\n")) {
    const match = /^([0-9]+:[0-9]+) +- +([0-9]+:[0-9]+)( +)([^\n]*)$/.exec(
      line,
    );
    if (!match) continue;
    const [, start, end, padding, label] = match;
    const recovery = label.startsWith("•");
    const content = recovery ? label.slice(1) : label;
    if (content.startsWith("`")) continue;
    const width = line.indexOf("-") - 1;
    const depth =
      padding.length - Math.max(0, width - end.length) + Number(recovery);
    yield { start, end, depth, content, line, recovery };
  }
}

export function parseCst(cst, source) {
  const bytes = Buffer.from(source);
  const offsets = lineOffsets(bytes);
  const nodes = [];
  const ancestors = [];
  for (const row of cstRows(cst)) {
    const { start, end, content, depth } = row;
    const label =
      /^(?:([a-z_0-9]+): )?([a-z_0-9]+|ERROR|MISSING|"(?:[^"\\]|\\.)*")/.exec(
        content,
      );
    if (!label) continue;
    const [, field, kind] = label;
    while (ancestors.at(-1)?.depth >= depth) ancestors.pop();
    const parent = ancestors.at(-1)?.index ?? null;
    const [startRow, startColumn] = start.split(":").map(Number);
    const [endRow, endColumn] = end.split(":").map(Number);
    ancestors.push({ depth, index: nodes.length });
    nodes.push({
      kind,
      field: field ?? null,
      parent,
      start: [startRow, startColumn],
      end: [endRow, endColumn],
      startByte: offsets[startRow] + startColumn,
      endByte: offsets[endRow] + endColumn,
    });
  }
  assert.equal(nodes[0]?.kind, "script", cst);
  assert.equal(
    nodes[0].end.join(":"),
    sourceEndPoint(bytes),
    "root must reach the edited source end",
  );
  return nodes;
}

function nodeRange(node) {
  return `[${node.start.join(", ")}] - [${node.end.join(", ")}]`;
}

function subtree(nodes, index) {
  let end = index + 1;
  while (
    end < nodes.length &&
    nodes[end].parent !== null &&
    nodes[end].parent >= index
  )
    end++;
  return nodes.slice(index, end);
}

export function issueSignatures(nodes, root = 0) {
  return subtree(nodes, root).flatMap((issue, offset) => {
    if (issue.kind !== "syntax_issue") return [];
    assert.equal(issue.field, "issue", "issues must use the issue field");
    const index = root + offset;
    const outcome = nodes[index + 1];
    const reason = nodes[index + 2];
    assert.ok(outcome !== undefined, "missing issue outcome");
    assert.ok(reason !== undefined, "missing issue reason");
    assert.equal(outcome.parent, index, "issue must directly own its outcome");
    assert.equal(
      reason.parent,
      index + 1,
      "outcome must directly own its reason",
    );
    const range = nodeRange(issue);
    assert.equal(
      nodeRange(outcome),
      range,
      "outcome range must match its issue",
    );
    assert.equal(nodeRange(reason), range, "reason range must match its issue");
    return [{ outcome: outcome.kind, reason: reason.kind, range }];
  });
}

export function publicNodes(nodes) {
  const visible = [];
  const parents = [];
  const missing = [];
  for (const [index, node] of nodes.entries()) {
    const parent = node.parent === null ? null : parents[node.parent];
    parents[index] = parent;
    missing[index] = node.kind === "MISSING" || missing[node.parent] === true;
    if (missing[index] || node.kind === "ERROR") continue;
    parents[index] = visible.length;
    visible.push({
      ...node,
      parent,
      field: nodes[node.parent]?.kind === "ERROR" ? null : node.field,
    });
  }
  return visible;
}
