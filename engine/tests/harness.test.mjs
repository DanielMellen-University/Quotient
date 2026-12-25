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
