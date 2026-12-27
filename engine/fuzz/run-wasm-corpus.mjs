// Run the permanent regression corpus in tests/fuzz_corpus/ against WASM quotient_call.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openEngine } from "../tests/wasm-client.mjs";
import { hexToBytes } from "./prng.mjs";

if (process.argv.length < 3 || process.argv.length > 4) {
  throw new Error("usage: node engine/fuzz/run-wasm-corpus.mjs QUOTIENT_ENGINE.WASM [CORPUS_DIR]");
}

const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const wasmPath = process.argv[2];
const corpusDir = process.argv[3] ?? join(repoRoot, "tests", "fuzz_corpus");

const engine = openEngine(readFileSync(wasmPath));
const encoder = new TextEncoder();

function encodeCase(entry) {
  if (typeof entry.rawHex === "string") return hexToBytes(entry.rawHex);
  if (typeof entry.rawText === "string") return encoder.encode(entry.rawText);
  return encoder.encode(JSON.stringify({ v: 1, op: entry.op, input: entry.input }));
}

function assertValidEnvelope(response, label) {
  assert.equal(typeof response, "object", `${label}: response must be an object`);
  assert.notEqual(response, null, `${label}: response must not be null`);
  assert.deepEqual(
    Object.keys(response).sort(),
    ["error", "ok", "result", "steps", "v"],
    `${label}: unexpected envelope keys`,
  );
  assert.equal(response.v, 1, `${label}: protocol version must be 1`);
  assert.equal(typeof response.ok, "boolean", `${label}: ok must be boolean`);
  assert.ok(Array.isArray(response.steps), `${label}: steps must be array`);
  if (response.ok) {
    assert.equal(response.error, null, `${label}: ok=true must have error=null`);
  } else {
    assert.equal(response.result, null, `${label}: ok=false must have result=null`);
    assert.equal(typeof response.error?.code, "string", `${label}: error.code must be string`);
    assert.ok(response.error.code.length > 0, `${label}: error.code must be non-empty`);
  }
}

const files = readdirSync(corpusDir).filter((name) => name.endsWith(".json")).sort();
assert.ok(files.length >= 7, `expected at least 7 corpus files in ${corpusDir}, found ${files.length}`);

let total = 0;
let okCount = 0;
let errCount = 0;
let maxMs = 0;
const started = performance.now();

for (const file of files) {
  const payload = JSON.parse(readFileSync(join(corpusDir, file), "utf8"));
  assert.ok(Array.isArray(payload.cases) && payload.cases.length > 0, `${file}: cases must be non-empty`);
  for (const entry of payload.cases) {
    const label = `${file}:${entry.id}`;
    const requestBytes = encodeCase(entry);
    const t0 = performance.now();
    const response = engine.callRaw(requestBytes);
    const dt = performance.now() - t0;
    if (dt > maxMs) maxMs = dt;
    assert.ok(dt < 2000, `${label}: exceeded 2000 ms latency budget (${dt.toFixed(1)} ms)`);
    assertValidEnvelope(response, label);
    total += 1;
    if (response.ok) okCount += 1;
    else errCount += 1;
  }
}

const elapsedMs = performance.now() - started;
console.log(
  `WASM fuzz regression corpus: ${total} passed across ${files.length} files (${okCount} ok, ${errCount} typed errors; zero traps; max=${maxMs.toFixed(1)} ms, total=${elapsedMs.toFixed(1)} ms)`,
);
