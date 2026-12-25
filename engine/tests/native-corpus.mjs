// Convert the exact JS corpus to source for test-only native compilation.
import assert from "node:assert/strict";
import { parserCorpus } from "./parser-corpus.mjs";

const ROWS_PER_BLOCK = 125;

export function nativeCorpusTests() {
  const families = new Map();
  for (const { family, input, expected } of parserCorpus()) {
    // The native fixture uses pipes and newlines as delimiters. Reject input
    // that would change the grammar or interpolate into a Blood literal.
    assert.ok(!/[|\r\n$\u0000-\u001f]/u.test(input), "unsafe native fixture delimiters");
    const fields = "statements" in expected
      ? ["ok", expected.statements, 0, 0]
      : [expected.kind, 0, expected.start, expected.end];
    if (!families.has(family)) families.set(family, []);
    families.get(family).push([...fields, input].join("|"));
  }
  return [...families].map(([family, rows]) => {
    assert.match(family, /^[a-z-]+$/u);
    assert.equal(rows.length, 500);
    const body = [];
    for (let offset = 0; offset < rows.length; offset += ROWS_PER_BLOCK) {
      const block = rows.slice(offset, offset + ROWS_PER_BLOCK);
      body.push(`    assert verify(${JSON.stringify(block.join("\n"))}) == ${block.length}u64`);
    }
    return `test "typed parser corpus ${family}: ${rows.length} cases" {\n${body.join("\n")}\n}`;
  }).join("\n\n") + "\n";
}
