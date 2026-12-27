// 10,000-iteration WASM memory leak check for quotient_engine.wasm.
//
// Usage: node scripts/check-wasm-memory-audit.mjs QUOTIENT_ENGINE.WASM
//
// Exercises parse, solve, diff, integrate, plot_parametric, plot_polar,
// plot_inequality, and plot_implicit through the real quotient_call ABI
// (blood_alloc -> quotient_call -> blood_free) and verifies WASM linear
// memory stays completely flat across 10,000 calls after warm-up.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { openEngine } from "../engine/tests/wasm-client.mjs";

const path = process.argv[2];
if (!path || process.argv.length !== 3) {
  throw new Error("usage: node scripts/check-wasm-memory-audit.mjs QUOTIENT_ENGINE.WASM");
}

const MAX_RAW_BYTES = 955_000;
const MAX_GZIP_BYTES = 345_000;

const bytes = readFileSync(path);
const rawBytes = bytes.length;
const gzipBytes = gzipSync(bytes).length;
assert.ok(
  rawBytes <= MAX_RAW_BYTES,
  `quotient_engine.wasm raw size is ${rawBytes} bytes, over the ${MAX_RAW_BYTES} byte regression budget`,
);
assert.ok(
  gzipBytes <= MAX_GZIP_BYTES,
  `quotient_engine.wasm gzip size is ${gzipBytes} bytes, over the ${MAX_GZIP_BYTES} byte regression budget`,
);
const { call, callRaw, memoryBytes } = openEngine(bytes);
const encoder = new TextEncoder();

const workload = [
  {
    v: 1,
    op: "plot_explicit",
    input: {
      expressions: ["a*x^2 + b", "sin(x)"],
      bindings: { a: 1, b: 0 },
      xMin: -4,
      xMax: 4,
      yMin: -10,
      yMax: 10,
    },
  },
  { v: 1, op: "parse", input: "2x^2 + 3x - 5" },
  { v: 1, op: "solve", input: "x^2 - 5x + 6 = 0" },
  { v: 1, op: "diff", input: "d/dx(x^3 * sin(x))" },
  { v: 1, op: "integrate", input: "int(x^2 + 2*x, x)" },
  { v: 1, op: "plot_parametric", input: "(cos(t), sin(t))" },
  { v: 1, op: "plot_polar", input: "r = sin(2*theta)" },
  { v: 1, op: "plot_inequality", input: "y < x^2" },
  {
    v: 1,
    op: "plot_implicit",
    input: {
      expression: "x^2 + y^2 = 1",
      xMin: -2,
      xMax: 2,
      yMin: -2,
      yMax: 2,
      columns: 12,
      rows: 12,
    },
  },
];

// Verify every workload operation succeeds before warm-up.
for (const req of workload) {
  const res = call(req);
  assert.equal(res.ok, true, `workload op ${req.op} failed: ${JSON.stringify(res)}`);
}

const memBeforeWarmup = memoryBytes();
const WARMUP_CALLS = 80;
for (let i = 0; i < WARMUP_CALLS; i += 1) {
  const res = call(workload[i % workload.length]);
  assert.equal(res.ok, true, `warmup failed at ${i}: ${JSON.stringify(res)}`);
}
// Also warm up error paths so error-envelope buffers are covered.
const badJson = callRaw(encoder.encode("{broken"));
assert.equal(badJson.ok, false);
assert.equal(badJson.error.code, "INVALID_JSON");

const memAfterWarmup = memoryBytes();

const STRESS_CALLS = 10_000;
const t0 = performance.now();
for (let i = 0; i < STRESS_CALLS; i += 1) {
  if (i % 500 === 499) {
    const errRes = callRaw(encoder.encode("{not json"));
    assert.equal(errRes.ok, false);
    assert.equal(errRes.error.code, "INVALID_JSON");
  } else {
    const res = call(workload[i % workload.length]);
    assert.equal(res.ok, true, `stress call failed at ${i}: ${JSON.stringify(res)}`);
  }
  if ((i + 1) % 2500 === 0) {
    const memNow = memoryBytes();
    assert.equal(
      memNow,
      memAfterWarmup,
      `WASM linear memory grew at iteration ${i + 1}: warmup=${memAfterWarmup} now=${memNow}`,
    );
  }
}
const elapsedMs = (performance.now() - t0).toFixed(1);
const memAfterStress = memoryBytes();
assert.equal(
  memAfterStress,
  memAfterWarmup,
  `WASM linear memory grew after ${STRESS_CALLS} calls: warmup=${memAfterWarmup} after=${memAfterStress}`,
);

console.log(
  `WASM size gate: ${rawBytes} raw bytes (budget ${MAX_RAW_BYTES}) / ${gzipBytes} gzip bytes (budget ${MAX_GZIP_BYTES})`,
);
console.log(
  `WASM memory audit: ${STRESS_CALLS} quotient_call iterations flat (before_warmup=${memBeforeWarmup} B, after_warmup=${memAfterWarmup} B, after_10000=${memAfterStress} B, delta=${memAfterStress - memAfterWarmup} B, ${elapsedMs} ms)`,
);
