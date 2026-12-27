// QT-019: Verify quotient_eval_batch flat f64 WASM export and plot_explicit JSON API.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

const path = process.argv[2];
if (!path || process.argv.length !== 3) {
  throw new Error("usage: node scripts/check-curve-batch-wasm.mjs QUOTIENT.WASM");
}

const wasmBytes = readFileSync(path);
const module = new WebAssembly.Module(wasmBytes);
assert.deepEqual(WebAssembly.Module.imports(module), [], "engine must keep zero host imports");

const instance = new WebAssembly.Instance(module, {});
const ex = instance.exports;
assert.equal(typeof ex.quotient_eval_batch, "function", "missing quotient_eval_batch export");
assert.equal(typeof ex.quotient_call, "function", "missing quotient_call export");
assert.equal(typeof ex.blood_alloc, "function", "missing blood_alloc export");
assert.equal(typeof ex.blood_free, "function", "missing blood_free export");

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });

function callJson(payload) {
  const bytes = enc.encode(JSON.stringify(payload));
  const reqPtr = ex.blood_alloc(bytes.length, 1);
  assert.notEqual(reqPtr, 0, "request allocation failed");
  new Uint8Array(ex.memory.buffer, reqPtr, bytes.length).set(bytes);
  const packed = ex.quotient_call(reqPtr, bytes.length);
  ex.blood_free(reqPtr, bytes.length);
  assert.notEqual(packed, 0n, "quotient_call returned 0");
  const resPtr = Number(packed >> 32n);
  const resLen = Number(packed & 0xffff_ffffn);
  const text = dec.decode(new Uint8Array(ex.memory.buffer, resPtr, resLen));
  ex.blood_free(resPtr, resLen);
  return JSON.parse(text);
}

function evalBatch(exprText, xsArray) {
  const exprBytes = enc.encode(exprText);
  const exprPtr = exprBytes.length > 0 ? ex.blood_alloc(exprBytes.length, 1) : 0;
  if (exprBytes.length > 0) {
    new Uint8Array(ex.memory.buffer, exprPtr, exprBytes.length).set(exprBytes);
  }
  const n = xsArray.length;
  const xsPtr = n > 0 ? ex.blood_alloc(n * 8, 8) : 0;
  const outPtr = n > 0 ? ex.blood_alloc(n * 8, 8) : 0;
  if (n > 0) {
    new Float64Array(ex.memory.buffer, xsPtr, n).set(xsArray);
  }
  const rc = ex.quotient_eval_batch(exprPtr, exprBytes.length, xsPtr, n, outPtr);
  const ys = n > 0 && rc === 0 ? Array.from(new Float64Array(ex.memory.buffer, outPtr, n)) : [];
  if (exprBytes.length > 0) ex.blood_free(exprPtr, exprBytes.length);
  if (n > 0) {
    ex.blood_free(xsPtr, n * 8);
    ex.blood_free(outPtr, n * 8);
  }
  return { rc, ys };
}

// 1. 10,000-point x^3 - 2x + 1 accuracy (<= 1e-12) and warmed median timing (< 2 ms)
const N = 10_000;
const exprBytes = enc.encode("x^3 - 2x + 1");
const exprPtr = ex.blood_alloc(exprBytes.length, 1);
new Uint8Array(ex.memory.buffer, exprPtr, exprBytes.length).set(exprBytes);
const xsPtr = ex.blood_alloc(N * 8, 8);
const outPtr = ex.blood_alloc(N * 8, 8);
const xsView = new Float64Array(ex.memory.buffer, xsPtr, N);
for (let i = 0; i < N; i += 1) {
  xsView[i] = -10 + (20 * i) / (N - 1);
}

for (let w = 0; w < 8; w += 1) {
  const rc = ex.quotient_eval_batch(exprPtr, exprBytes.length, xsPtr, N, outPtr);
  assert.equal(rc, 0, `warmup failed with rc=${rc}`);
}

const memAfterWarmup = ex.memory.buffer.byteLength;
const SAMPLES = 25;
const timings = [];
for (let r = 0; r < SAMPLES; r += 1) {
  const t0 = performance.now();
  const rc = ex.quotient_eval_batch(exprPtr, exprBytes.length, xsPtr, N, outPtr);
  const dt = performance.now() - t0;
  assert.equal(rc, 0, `bench run ${r} failed with rc=${rc}`);
  timings.push(dt);
}
timings.sort((a, b) => a - b);
const medianMs = timings[Math.floor(SAMPLES / 2)];
const minMs = timings[0];

const outView = new Float64Array(ex.memory.buffer, outPtr, N);
let maxErr = 0;
for (let i = 0; i < N; i += 1) {
  const x = xsView[i];
  const expected = x * x * x - 2 * x + 1;
  const err = Math.abs(outView[i] - expected);
  if (err > maxErr) maxErr = err;
}
assert.ok(maxErr <= 1e-12, `max error ${maxErr} exceeds 1e-12`);
assert.ok(medianMs < 2.0, `warmed median ${medianMs.toFixed(3)} ms exceeds 2.0 ms budget`);

// 2. Repeated-call leak check on quotient_eval_batch
const LEAK_ITERS = 500;
for (let i = 0; i < LEAK_ITERS; i += 1) {
  const rc = ex.quotient_eval_batch(exprPtr, exprBytes.length, xsPtr, N, outPtr);
  assert.equal(rc, 0);
}
const memAfterBatch = ex.memory.buffer.byteLength;
assert.equal(memAfterBatch, memAfterWarmup, `WASM memory grew during batch loop: ${memAfterWarmup} -> ${memAfterBatch}`);

// 3. Invalid pointer / count args return structured non-zero error codes without trapping
assert.equal(ex.quotient_eval_batch(exprPtr, exprBytes.length, xsPtr, N, 0), -1, "null out_ptr must return -1");
assert.equal(ex.quotient_eval_batch(exprPtr, 0, xsPtr, N, outPtr), -1, "empty expr_len must return -1");
assert.equal(ex.quotient_eval_batch(exprPtr, 5000, xsPtr, N, outPtr), -1, "oversized expr_len must return -1");
assert.equal(ex.quotient_eval_batch(exprPtr, exprBytes.length, xsPtr, N, 0xffff_fff0), -1, "overflowing out_ptr must return -1");
assert.equal(ex.quotient_eval_batch(exprPtr, exprBytes.length, xsPtr, 2_000_000, outPtr), -1, "oversized count must return -1");
assert.equal(ex.quotient_eval_batch(exprPtr, exprBytes.length, xsPtr, 0, 0), 0, "zero count with valid expr returns 0");

ex.blood_free(exprPtr, exprBytes.length);
ex.blood_free(xsPtr, N * 8);
ex.blood_free(outPtr, N * 8);

// 4. Malformed expressions return structured non-zero error codes
assert.equal(evalBatch("x^3 + (", [0, 1]).rc, -2, "syntax error must return -2");
assert.equal(evalBatch("x^2 + y^2 = 1", [0, 1]).rc, -3, "implicit equation must return -3");
assert.equal(evalBatch("a*x + 1", [0, 1]).rc, -4, "unbound variable must return -4");
assert.equal(evalBatch("unknownfn(x)", [0, 1]).rc, -4, "unknown function must return -4");

// 5. Equation form y = f(x) and domain gaps (NaN / Inf)
const eqRes = evalBatch("y = x^3 - 2x + 1", [-2, 0, 1, 3]);
assert.equal(eqRes.rc, 0);
assert.ok(Math.abs(eqRes.ys[0] - (-3)) <= 1e-12);
assert.ok(Math.abs(eqRes.ys[1] - 1) <= 1e-12);
assert.ok(Math.abs(eqRes.ys[2] - 0) <= 1e-12);
assert.ok(Math.abs(eqRes.ys[3] - 22) <= 1e-12);

const sqrtRes = evalBatch("sqrt(x)", [-4, 0, 9]);
assert.equal(sqrtRes.rc, 0);
assert.ok(Number.isNaN(sqrtRes.ys[0]));
assert.equal(sqrtRes.ys[1], 0);
assert.equal(sqrtRes.ys[2], 3);

const invRes = evalBatch("1/x", [-2, 0, 2]);
assert.equal(invRes.rc, 0);
assert.equal(invRes.ys[0], -0.5);
assert.ok(!Number.isFinite(invRes.ys[1]));
assert.equal(invRes.ys[2], 0.5);

// 6. plot_explicit JSON quotient_call (single & 20-curve batch with shared bindings)
const singlePlot = callJson({ v: 1, op: "plot_explicit", input: "x^3 - 2x + 1" });
assert.equal(singlePlot.ok, true);
assert.ok(Array.isArray(singlePlot.result.segments) && singlePlot.result.segments.length >= 1);
assert.ok(singlePlot.result.pointCount >= 20);
for (const seg of singlePlot.result.segments) {
  for (const [x, y] of seg) {
    assert.ok(Math.abs(y - (x * x * x - 2 * x + 1)) <= 1e-9, `plot_explicit point mismatch at x=${x}`);
  }
}

const twenty = Array.from({ length: 20 }, (_, i) => `a*x + ${i}*b`);
const multiPlot = callJson({
  v: 1,
  op: "plot_explicit",
  input: {
    expressions: twenty,
    bindings: { a: 1.5, b: 0.2 },
    xMin: -5,
    xMax: 5,
    yMin: -20,
    yMax: 20,
    angleMode: "rad",
  },
});
assert.equal(multiPlot.ok, true, `multi plot_explicit failed: ${JSON.stringify(multiPlot)}`);
assert.equal(multiPlot.result.segments.length, 20);
assert.ok(multiPlot.result.pointCount >= 1200);

console.log(
  `Curve batch WASM accuracy: x^3 - 2x + 1 over ${N} points max_err=${maxErr.toExponential(2)} (limit 1e-12)`,
);
console.log(
  `Curve batch WASM timing: ${N} points warmed median=${medianMs.toFixed(3)} ms (min=${minMs.toFixed(3)} ms, budget < 2.000 ms)`,
);
console.log(
  `Curve batch WASM leak check: ${LEAK_ITERS} x ${N} calls flat (delta=${memAfterBatch - memAfterWarmup} B), error codes + 20-curve plot_explicit verified`,
);
