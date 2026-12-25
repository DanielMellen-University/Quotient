import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import { performance } from "node:perf_hooks";

const path = process.argv[2];
if (!path || process.argv.length !== 3) {
  throw new Error("usage: node scripts/check-batch-wasm.mjs QUOTIENT_ENGINE.WASM");
}

const module = new WebAssembly.Module(readFileSync(path));
assert.deepEqual(WebAssembly.Module.imports(module), []);
const engine = new WebAssembly.Instance(module, {}).exports;
engine.__wasm_call_ctors?.();
assert.equal(typeof engine.quotient_eval_batch, "function");
for (const { name } of WebAssembly.Module.exports(module)) {
  assert.ok(!name.startsWith("quotient_batch_"), "C memory shims must stay private");
}

const encoder = new TextEncoder();
const view = () => new DataView(engine.memory.buffer);

function withBatch(source, xs, action) {
  const code = typeof source === "string" ? encoder.encode(source) : source;
  const allocated = [];
  const allocate = (length, alignment) => {
    const ptr = engine.blood_alloc(length, alignment) >>> 0;
    assert.ok(ptr, "WASM host allocation failed");
    allocated.push([ptr, length]);
    return ptr;
  };
  const bytes = xs.length * 8;
  try {
    const expr = allocate(code.length, 1);
    const input = allocate(bytes, 8);
    const out = allocate(bytes, 8);
    new Uint8Array(engine.memory.buffer, expr, code.length).set(code);
    for (let i = 0; i < xs.length; i++) {
      view().setFloat64(input + 8 * i, xs[i], true);
      view().setFloat64(out + 8 * i, 363.125, true);
    }
    return action({
      expr, input, out, codeLength: code.length, count: xs.length,
      run: () => engine.quotient_eval_batch(expr, code.length, input, xs.length, out),
      read: index => view().getFloat64(out + 8 * index, true),
    });
  } finally {
    for (const [ptr, length] of allocated.reverse()) engine.blood_free(ptr, length);
  }
}

const N = 10_000;
const samples = Float64Array.from({ length: N }, (_, i) => -4 + i * (8 / (N - 1)));
withBatch("x^3 - 2x + 1", samples, ({ run, read }) => {
  assert.equal(run(), 0, "valid flat batch returned an error");
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const expected = (x * x) * x - 2 * x + 1;
    assert.ok(Math.abs(read(i) - expected) <= 1e-12, "cubic ordinate mismatch at index " + i);
  }
});
console.log("Quotient flat f64 WASM batch: 10,000 cubic points within 1e-12, zero host imports");

function balancedNegativeSum(leaves) {
  if (leaves === 1) return "-x";
  const left = Math.floor(leaves / 2);
  return "(" + balancedNegativeSum(left) + "+" + balancedNegativeSum(leaves - left) + ")";
}

for (const [source, input, code] of [
  ["x + )", [0, 1], -2],
  [Uint8Array.of(120, 0xff), [0, 1], -2],
  ["x=2", [0, 1], -2],
  ["x, 2", [0, 1], -2],
  ["unknown(x)", [0, 1], -3],
  ["y + 1", [0, 1], -3],
  ["sin(x, 2)", [0, 1], -3],
  ["x", [0, Number.NaN], -4],
  ["x", [0, Number.POSITIVE_INFINITY], -4],
  [balancedNegativeSum(180), [0, 1], -5],
]) {
  withBatch(source, input, ({ run, read, count }) => {
    assert.equal(run(), code, "expected a classified input/program error");
    for (let i = 0; i < count; i++) assert.equal(read(i), 363.125, "an error wrote output");
  });
}
withBatch("1/x", [-2, 0, 2], ({ run, read }) => {
  assert.equal(run(), 0);
  assert.deepEqual([read(0), read(1), read(2)], [-0.5, Infinity, 0.5]);
});
console.log("Quotient flat f64 WASM status: malformed, unsupported, nonfinite, and budget guards; output unchanged");

withBatch("2x", [0, 1], ({ expr, input, out, codeLength, count, read }) => {
  const outside = engine.memory.buffer.byteLength;
  const run = (...args) => assert.equal(engine.quotient_eval_batch(...args), -1);
  run(0, codeLength, input, count, out);
  run(expr, 0, input, count, out);
  run(expr, 8193, input, count, out);
  run(expr, codeLength, input, 0, out);
  run(expr, codeLength, input, 16_385, out);
  run(expr, codeLength, input + 1, count, out);
  run(expr, codeLength, input, count, out + 1);
  run(expr, codeLength, input, count, input);
  run(input, codeLength, input, count, out);
  run(out, codeLength, input, count, out);
  run(outside, codeLength, input, count, out);
  run(expr, codeLength, outside - 8, count, out);
  run(expr, codeLength, input, count, outside - 8);
  run(expr, codeLength, input, count, -8);
  run(expr, codeLength, input, -1, out);
  assert.equal(read(0), 363.125);
  assert.equal(read(1), 363.125);
});
console.log("Quotient flat f64 WASM buffers: null, length, alignment, alias and range guards passed");


withBatch("x^3 - 2x + 1", samples, ({ run }) => {
  // Includes the export call, UTF-8/parse, bounds validation, input and output
  // copies, and the evaluation. Excludes instantiation and host buffer setup.
  // The median is the budget gate; max/p95 remain visible under runner jitter.
  const warmups = 30;
  const measurements = 35;
  for (let i = 0; i < warmups; i++) assert.equal(run(), 0);
  const elapsed = [];
  for (let i = 0; i < measurements; i++) {
    const start = performance.now();
    const status = run();
    elapsed.push(performance.now() - start);
    assert.equal(status, 0);
  }
  elapsed.sort((a, b) => a - b);
  const median = elapsed[Math.floor(measurements / 2)];
  const p95 = elapsed[Math.ceil(measurements * 0.95) - 1];
  const host = cpus()[0]?.model ?? process.arch;
  console.log("Quotient batch timing: " + JSON.stringify({
    samples: N, warmups, measurements, node: process.version, host,
    medianMs: median, p95Ms: p95, maxMs: elapsed.at(-1),
  }));
  assert.ok(median < 2, "10,000 point warmed WASM median must be under 2 ms");
});
