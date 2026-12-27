// Run 25,000 seeded adversarial fuzz inputs through WASM quotient_call and quotient_eval_batch.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openEngine } from "../tests/wasm-client.mjs";
import { generateFuzzCases } from "./generators.mjs";
import { createRng, DEFAULT_FUZZ_SEED } from "./prng.mjs";

const args = process.argv.slice(2);
if (args.length < 1) {
  throw new Error("usage: node engine/fuzz/run-wasm-fuzz.mjs QUOTIENT_ENGINE.WASM [--count N] [--seed HEX]");
}

const wasmPath = args[0];
let count = 25000;
let seed = DEFAULT_FUZZ_SEED;
for (let i = 1; i < args.length; i += 1) {
  if (args[i] === "--count" && i + 1 < args.length) {
    count = Number.parseInt(args[++i], 10);
  } else if (args[i] === "--seed" && i + 1 < args.length) {
    seed = Number.parseInt(args[++i], 16);
  }
}

const wasmBytes = readFileSync(wasmPath);
const engine = openEngine(wasmBytes);
const memBefore = engine.memoryBytes();
let memAtMidpoint = memBefore;

let okCount = 0;
let errCount = 0;
let maxMs = 0;
const familyTotals = {};
const started = performance.now();

for (const { index, family, bytes, label } of generateFuzzCases(count, seed)) {
  const t0 = performance.now();
  let response;
  try {
    response = engine.callRaw(bytes);
  } catch (error) {
    throw new Error(`WASM trap at seed=0x${seed.toString(16)} index=${index} (${family}) [${label}]: ${error.message}`, { cause: error });
  }
  const dt = performance.now() - t0;
  if (dt > maxMs) maxMs = dt;
  assert.ok(dt < 2000, `Hang detected at index=${index} (${family}) [${label}]: ${dt.toFixed(1)} ms`);
  assert.equal(response.v, 1, `Bad protocol version at index=${index}`);
  assert.equal(typeof response.ok, "boolean", `Bad ok flag at index=${index}`);
  assert.ok(Array.isArray(response.steps), `Bad steps at index=${index}`);
  if (response.ok) okCount += 1;
  else errCount += 1;
  familyTotals[family] = (familyTotals[family] || 0) + 1;
  if (index === Math.floor(count / 2)) memAtMidpoint = engine.memoryBytes();
}

const memAfter = engine.memoryBytes();
assert.ok(
  memAfter <= 8 * 1024 * 1024,
  `WASM linear memory exceeded 8 MiB cap during fuzzing: before=${memBefore}, after=${memAfter}`,
);
assert.ok(
  memAfter <= memAtMidpoint + 1024 * 1024,
  `WASM linear memory grew in second half of fuzzing: midpoint=${memAtMidpoint}, after=${memAfter}`,
);

// Also fuzz quotient_eval_batch with 1,000 adversarial expression + sample buffers.
const mod = new WebAssembly.Module(wasmBytes);
const inst = new WebAssembly.Instance(mod, {}).exports;
if (inst.__wasm_call_ctors) inst.__wasm_call_ctors();
const rng = createRng(seed ^ 0x9e3779b9);
const encoder = new TextEncoder();
const batchExprs = [
  "", "x", "1/x", "sin(x)/x", "x^999999999", "(".repeat(120) + "x" + ")".repeat(120),
  "√x", "π * x", "+++---***", "x".repeat(5000), "ln(x) + sqrt(x)", "tan(1/x)",
];
let batchPassed = 0;
for (let i = 0; i < 1000; i += 1) {
  const exprBytes = i % 10 === 0
    ? new Uint8Array([0xff, 0xfe, rng.randInt(0, 255)])
    : encoder.encode(rng.pick(batchExprs));
  const xsLen = i % 13 === 0 ? 0 : rng.randInt(1, 32);
  const xs = new Float64Array(xsLen);
  for (let j = 0; j < xsLen; j += 1) {
    xs[j] = rng.pick([0, -0, 1, -1, 1e-308, 1e308, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, (rng.nextFloat() - 0.5) * 200]);
  }
  const ePtr = exprBytes.length ? (inst.blood_alloc(exprBytes.length, 1) >>> 0) : 0;
  const xBytes = xsLen * 8;
  const xPtr = xBytes ? (inst.blood_alloc(xBytes, 8) >>> 0) : 0;
  const oPtr = xBytes ? (inst.blood_alloc(xBytes, 8) >>> 0) : 0;
  try {
    if (exprBytes.length) new Uint8Array(inst.memory.buffer).set(exprBytes, ePtr);
    if (xsLen) new Float64Array(inst.memory.buffer, xPtr, xsLen).set(xs);
    const code = inst.quotient_eval_batch(ePtr, exprBytes.length, xPtr, xsLen, oPtr);
    assert.ok(code <= 0 && code >= -4, `unexpected quotient_eval_batch status ${code}`);
    batchPassed += 1;
  } finally {
    if (oPtr) inst.blood_free(oPtr, xBytes);
    if (xPtr) inst.blood_free(xPtr, xBytes);
    if (ePtr) inst.blood_free(ePtr, exprBytes.length);
  }
}

const elapsedMs = performance.now() - started;
console.log(
  `WASM quotient_call fuzz: ${count} inputs passed (seed=0x${seed.toString(16)}, ${okCount} ok, ${errCount} typed errors; zero traps; max=${maxMs.toFixed(1)} ms; mem=${memBefore}->${memAfter} B) + ${batchPassed} quotient_eval_batch inputs (${elapsedMs.toFixed(1)} ms)`,
);
