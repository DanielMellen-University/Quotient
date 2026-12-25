import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CASE_COUNT, CORPUS_SEED, parserCorpus } from "./parser-corpus.mjs";
import { openEngine } from "./wasm-client.mjs";

if (process.argv.length !== 3) {
  throw new Error("usage: node engine/tests/run-wasm-corpus.mjs QUOTIENT_ENGINE.WASM");
}
const { call } = openEngine(readFileSync(process.argv[2]));
let accepted = 0;
let rejected = 0;
for (const { index, family, input, expected } of parserCorpus()) {
  const label = `seed 0x${CORPUS_SEED.toString(16)} case ${index} (${family}): ${JSON.stringify(input)}`;
  try {
    const actual = call({ v: 1, op: "parse", input });
    assert.deepEqual(Object.keys(actual).sort(), ["error", "ok", "result", "steps", "v"]);
    assert.equal(actual.v, 1);
    assert.deepEqual(actual.steps, []);
    if ("statements" in expected) {
      assert.equal(actual.ok, true);
      assert.equal(actual.error, null);
      assert.deepEqual(Object.keys(actual.result).sort(), ["latex", "statements", "text"]);
      assert.equal(actual.result.statements, expected.statements);
      for (const result of [actual.result.text, actual.result.latex]) {
        assert.ok(typeof result === "string" && result.length > 0);
      }
      accepted++;
    } else {
      assert.equal(actual.ok, false);
      assert.equal(actual.result, null);
      const { message, ...error } = actual.error;
      assert.ok(typeof message === "string" && message.length > 0);
      assert.deepEqual(error, { code: "PARSE_ERROR", ...expected });
      rejected++;
    }
  } catch (error) {
    throw new Error(`${label}: ${error.message}`, { cause: error });
  }
}
assert.equal(accepted, CASE_COUNT / 2);
assert.equal(rejected, CASE_COUNT / 2);
console.log(`Quotient WASM parser corpus: ${accepted + rejected} passed (${accepted} ok, ${rejected} typed errors; zero traps)`);
