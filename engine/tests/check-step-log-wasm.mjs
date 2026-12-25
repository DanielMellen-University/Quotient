import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readGoldens, runGoldens } from "./golden.mjs";
import { openEngine } from "./wasm-client.mjs";

if (process.argv.length !== 3) throw new Error("usage: node engine/tests/check-step-log-wasm.mjs QUOTIENT_ENGINE.WASM");
const { call } = openEngine(readFileSync(process.argv[2]));
const source = (input) => call({ v: 1, op: "record_steps", input });
const record = (actions) => source(JSON.stringify(actions));
const leaf = ["push", "simplify", "x+0", "x"];
const noop = ["push", "simplify", "x", " x "];
const begin = ["begin", "simplify", "x+0"];
const end = ["end", "x"];

function rejected(response, code) {
  assert.equal(response.ok, false);
  assert.equal(response.result, null);
  assert.deepEqual(response.steps, []);
  assert.equal(response.error.code, code);
}

const maximum = record(Array(128).fill(leaf));
assert.equal(maximum.result.step_count, 128);
assert.equal(maximum.steps.length, 128);
rejected(record(Array(129).fill(leaf)), "STEP_LIMIT");
assert.equal(record(Array(256).fill(noop)).result.step_count, 0);
rejected(record(Array(257).fill(noop)), "STEP_LIMIT");
const nested = record([...Array(12).fill(begin), ...Array(12).fill(end)]);
assert.equal(nested.result.step_count, 12);
let level = nested.steps;
for (let i = 0; i < 12; i += 1) {
  assert.equal(level.length, 1);
  level = level[0].substeps;
}
assert.deepEqual(level, []);
rejected(record([...Array(13).fill(begin), ...Array(13).fill(end)]), "STEP_LIMIT");
assert.equal(source("[]".padEnd(24576)).result.step_count, 0);
rejected(source("[]".padEnd(24577)), "STEP_LIMIT");
rejected(record([leaf, ["push", "evaluate", "x+", "0"]]), "PARSE_ERROR");

const goldens = readGoldens(fileURLToPath(new URL("./goldens/", import.meta.url)))
  .filter(({ label }) => label.startsWith("step-log.json#"));
assert.equal(goldens.length, 8, "required step-log.json fixtures must be discovered");
console.log(`Step log WASM: ${runGoldens(call, goldens)}/8 step-log.json goldens and 9 cap/error boundary cases passed (actual quotient_call)`);
