import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readGoldens, runGoldens } from "./golden.mjs";

function directory(t) {
  const path = mkdtempSync(join(tmpdir(), "quotient-golden-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

const sample = { input: "x", op: "parse", expected: { v: 1, ok: true } };

test("goldens require at least one nonempty JSON fixture", (t) => {
  const path = directory(t);
  assert.throws(() => readGoldens(path), /no golden JSON files/);
  writeFileSync(join(path, "empty.json"), "[]");
  assert.throws(() => readGoldens(path), /empty.json: expected a nonempty array/);
  assert.throws(() => runGoldens(() => ({}), []), /suite has no cases/);
});

test("goldens preserve stable file order and attach a full mismatch diff", (t) => {
  const path = directory(t);
  for (const file of ["z.json", "a.json"]) {
    writeFileSync(join(path, file), JSON.stringify([sample]));
  }
  const cases = readGoldens(path);
  assert.deepEqual(cases.map(({ label }) => label), ["a.json#1", "z.json#1"]);
  assert.equal(runGoldens((request) => {
    assert.deepEqual(request, { v: 1, op: "parse", input: "x" });
    return { ok: true, v: 1 };
  }, cases), 2);
  assert.throws(() => runGoldens(() => ({ v: 1, ok: false }), cases),
    /a.json#1 parse "x":[\s\S]*\+.*false[\s\S]*-.*true/);
});

import { CASE_COUNT, CORPUS_SEED, parserCorpus } from "./parser-corpus.mjs";

test("parser corpus is repeatable, distinct, and sensitive to the selected seed", () => {
  const cases = parserCorpus();
  assert.equal(cases.length, CASE_COUNT);
  assert.equal(new Set(cases.map(({ input }) => input)).size, CASE_COUNT);
  assert.deepEqual(cases, parserCorpus(CORPUS_SEED));
  assert.notDeepEqual(cases, parserCorpus(CORPUS_SEED + 1));
  assert.throws(() => parserCorpus(-1), /seed must be a u32/);
  assert.throws(() => parserCorpus(0x100000000), /seed must be a u32/);
});

test("generated Unicode errors target UTF-8 bytes, not JavaScript code units", () => {
  const cases = parserCorpus().filter(({ family }) => family === "unicode-invalid");
  const widths = new Set();
  for (const { input, expected: { start, end, kind } } of cases) {
    assert.equal(kind, "Lexical");
    assert.equal(end, Buffer.byteLength(input));
    widths.add(end - start);
  }
  assert.deepEqual([...widths].sort(), [2, 4]);
});

test("bounded corpus has ten balanced families and valid expected ranges", () => {
  const counts = new Map();
  for (const { family, input, expected } of parserCorpus()) {
    const bytes = Buffer.byteLength(input);
    assert.ok(bytes > 0 && bytes < 128);
    counts.set(family, (counts.get(family) ?? 0) + 1);
    if ("kind" in expected) {
      assert.ok(expected.start >= 0 && expected.end > expected.start && expected.end <= bytes);
    }
  }
  assert.equal(counts.size, 10);
  for (const count of counts.values()) assert.equal(count, 500);
});

import { nativeCorpusTests } from "./native-corpus.mjs";

test("native corpus source has exactly ten suites with forty verified blocks", () => {
  const source = nativeCorpusTests();
  assert.equal(source, nativeCorpusTests());
  assert.equal((source.match(/^test "typed parser corpus .*: 500 cases"/gm) ?? []).length, 10);
  const blocks = source.split("\n").filter((line) => line.startsWith("    assert verify("));
  assert.equal(blocks.length, 40);
  const rows = blocks.flatMap((line) => JSON.parse(line.slice("    assert verify(".length, -") == 125u64".length)).split("\n"));
  assert.equal(rows.length, CASE_COUNT);
  const expected = new Map(parserCorpus().map(({ input, expected }) => [input, expected]));
  for (const row of rows) {
    const [kind, statements, start, end, input] = row.split("|");
    const outcome = kind === "ok" ? { statements: Number(statements) }
      : { kind, start: Number(start), end: Number(end) };
    assert.deepEqual(outcome, expected.get(input));
    expected.delete(input);
  }
  assert.equal(expected.size, 0);
});
