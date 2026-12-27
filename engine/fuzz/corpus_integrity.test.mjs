// Verify schema, uniqueness, and coverage of tests/fuzz_corpus/*.json.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { hexToBytes } from "./prng.mjs";

const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const corpusDir = join(repoRoot, "tests", "fuzz_corpus");

const REQUIRED_FILES = [
  "deep_nesting.json",
  "extreme_numbers.json",
  "giant_exponents.json",
  "malformed_json.json",
  "operator_chains.json",
  "reproducers.json",
  "utf8_and_control.json",
];

test("fuzz regression corpus contains all required adversarial categories", () => {
  const files = readdirSync(corpusDir).filter((f) => f.endsWith(".json")).sort();
  for (const required of REQUIRED_FILES) {
    assert.ok(files.includes(required), `missing required corpus file: ${required}`);
  }
});

test("every fuzz regression corpus entry has a unique id and valid encoding", () => {
  const files = readdirSync(corpusDir).filter((f) => f.endsWith(".json")).sort();
  const seenIds = new Set();
  let totalCases = 0;
  for (const file of files) {
    const payload = JSON.parse(readFileSync(join(corpusDir, file), "utf8"));
    assert.equal(typeof payload.description, "string", `${file}: missing description`);
    assert.ok(Array.isArray(payload.cases) && payload.cases.length > 0, `${file}: empty cases`);
    for (const entry of payload.cases) {
      assert.equal(typeof entry.id, "string", `${file}: missing case id`);
      assert.ok(!seenIds.has(entry.id), `duplicate corpus id: ${entry.id}`);
      seenIds.add(entry.id);
      const hasRawHex = typeof entry.rawHex === "string";
      const hasRawText = typeof entry.rawText === "string";
      const hasOpInput = typeof entry.op === "string" && "input" in entry;
      assert.ok(hasRawHex || hasRawText || hasOpInput, `${entry.id}: invalid case shape`);
      if (hasRawHex) {
        const bytes = hexToBytes(entry.rawHex);
        assert.ok(bytes.length > 0, `${entry.id}: empty rawHex`);
      }
      totalCases += 1;
    }
  }
  assert.ok(totalCases >= 80, `expected at least 80 regression corpus cases, got ${totalCases}`);
});
