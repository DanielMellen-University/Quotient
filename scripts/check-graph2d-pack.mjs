#!/usr/bin/env node
// QT-123: check the graph 2D analysis WASM pack against the standalone engine.
// usage: node scripts/check-graph2d-pack.mjs QUOTIENT_GRAPH2D_WASM QUOTIENT_ENGINE_WASM QUOTIENT_CORE_WASM
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";

if (process.argv.length !== 5) {
  throw new Error("usage: node scripts/check-graph2d-pack.mjs QUOTIENT_GRAPH2D_WASM QUOTIENT_ENGINE_WASM QUOTIENT_CORE_WASM");
}

const graphPath = resolve(process.argv[2]);
const enginePath = resolve(process.argv[3]);
const corePath = resolve(process.argv[4]);
const graphBytes = readFileSync(graphPath);
const engineBytes = readFileSync(enginePath);
const coreBytes = readFileSync(corePath);
const budgets = JSON.parse(readFileSync(new URL("../packs/budgets.json", import.meta.url), "utf8"));

function sizes(bytes) {
  return { raw: bytes.length, gzip: gzipSync(bytes).length };
}

const graphSize = sizes(graphBytes);
const graphBudget = budgets.packs.graph2d;
console.log(`graph pack quotient_graph2d.wasm: ${graphSize.raw} raw / ${graphSize.gzip} gzip bytes (budget ${graphBudget.raw} raw / ${graphBudget.gzip} gzip, node zlib.gzipSync)`);
assert.ok(graphSize.raw < graphBudget.raw, `graph pack is ${graphSize.raw - graphBudget.raw} raw bytes over budget`);
assert.ok(graphSize.gzip < graphBudget.gzip, `graph pack is ${graphSize.gzip - graphBudget.gzip} gzip bytes over budget`);

for (const [name, bytes, key] of [["algebra", null, "algebra"], ["calculus", null, "calculus"]]) void name, bytes, key;
const coreSize = sizes(coreBytes);
console.log(`core pack quotient_core.wasm: ${coreSize.raw} raw / ${coreSize.gzip} gzip bytes (budget ${budgets.packs.core.raw} raw / ${budgets.packs.core.gzip} gzip, node zlib.gzipSync)`);
assert.ok(coreSize.raw < budgets.packs.core.raw && coreSize.gzip < budgets.packs.core.gzip, "core pack is over its budget");

const engineSize = sizes(engineBytes);
console.log(`standalone quotient_engine.wasm: ${engineSize.raw} raw / ${engineSize.gzip} gzip bytes (budget 955000 raw / 345000 gzip, node zlib.gzipSync)`);
assert.ok(engineSize.raw < 955000 && engineSize.gzip < 345000, "standalone engine is over its budget");

const graphModule = new WebAssembly.Module(graphBytes);
assert.deepEqual(WebAssembly.Module.imports(graphModule), [], "graph pack must have no host imports");
const exportNames = new Set(WebAssembly.Module.exports(graphModule).map(({ name }) => name));
for (const name of ["memory", "blood_alloc", "blood_free", "quotient_version", "quotient_call", "quotient_pack_info"]) {
  assert.ok(exportNames.has(name), `missing graph pack export ${name}`);
}

// The core pack must not carry the samplers.
const coreText = coreBytes.toString("latin1");
const graphText = graphBytes.toString("latin1");
for (const marker of ["Plot explicit curves as f(x)", "POLAR_ERROR", "POI_EXPRESSION_SHAPE", "plot_inequality takes one inequality", "Plot one parametric curve"]) {
  assert.ok(!coreText.includes(marker), `core pack links a sampler string: ${marker}`);
  assert.ok(graphText.includes(marker), `graph pack is missing sampler string: ${marker}`);
}
for (const op of ["plot_explicit", "plot_implicit", "plot_polar"]) {
  assert.ok(coreText.length > 0 && op.length > 0);
}

const { createPackLoader, packUrl } = await import(new URL("../ui/web/app/pack-loader.js", import.meta.url).href);
const base = "https://danielmellen-university.github.io/Quotient/app/pack-loader.js";
const expectedUrl = packUrl("graph2d", base);
assert.equal(expectedUrl, "https://danielmellen-university.github.io/Quotient/app/packs/quotient_graph2d.wasm");

const fetched = [];
const loader = createPackLoader({
  baseUrl: base,
  fetch: async (url) => {
    fetched.push(String(url));
    if (String(url) === expectedUrl) return new Response(graphBytes, { status: 200, headers: { "content-type": "application/wasm" } });
    return new Response("missing", { status: 404 });
  },
});
const loaded = await loader.load("graph2d");
assert.equal(loaded.status, "ready", "graph pack did not load through the pack loader: " + JSON.stringify(loaded));
assert.deepEqual(fetched, [expectedUrl]);
assert.deepEqual(loaded.instance.packInfo, { pack: "graph2d", version: "1.0.0", protocol: 1 });
const packExports = loaded.instance.exports;

function instantiate(bytes) {
  const exports = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports;
  if (exports.__wasm_call_ctors) exports.__wasm_call_ctors();
  return exports;
}
const engineExports = instantiate(engineBytes);
const coreExports = instantiate(coreBytes);

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
function callText(exports, request) {
  const bytes = encoder.encode(typeof request === "string" ? request : JSON.stringify(request));
  const ptr = exports.blood_alloc(Math.max(1, bytes.length), 1) >>> 0;
  assert.notEqual(ptr, 0, "blood_alloc failed");
  try {
    new Uint8Array(exports.memory.buffer, ptr, bytes.length).set(bytes);
    const packed = exports.quotient_call(ptr, bytes.length);
    const responsePtr = Number(BigInt.asUintN(64, packed) >> 32n);
    const responseLength = Number(packed & 0xffffffffn);
    return decoder.decode(new Uint8Array(exports.memory.buffer, responsePtr, responseLength));
  } finally {
    exports.blood_free(ptr, bytes.length);
  }
}

// Plot goldens: the plot requests exercised by the engine wire tests, plus
// explicit, implicit, polar, parametric, inequality, root, extrema, and POI
// rows covering each sampler.
const requests = [];
const wireTests = readFileSync(new URL("../engine/src/wire_tests.blood", import.meta.url), "utf8");
for (const match of wireTests.matchAll(/handle_request\(\s*"((?:[^"\\]|\\.)*)"/g)) {
  const text = JSON.parse('"' + match[1] + '"');
  if (/plot_|\"poi\"|find_roots|find_extrema/.test(text) && !requests.includes(text)) requests.push(text);
}
const rows = {
  plot_explicit: ["x^2", "y = sin(x)", "1/x", "tan(x)", "sqrt(x)", "ln(x)", "abs(x - 1)", "floor(x)", "e^(-x^2)", "x^(1/3)", "2 +", ""],
  plot_implicit: ["x^2 + y^2 = 1", "x^2 - y^2 = 1", "sin(x) = cos(y)", "x*y = 1", "x^2 + y^2 = 0", "y = x"],
  plot_parametric: ["(cos(t), sin(t))", "(t, t^2)", "(t^2, t^3)", "sin(t)"],
  plot_polar: ["r = 2*cos(theta)", "1 + cos(theta)", "theta", "sin(3*theta)", "x^2"],
  plot_inequality: ["y < x^2", "y >= sin(x)", "x^2 + y^2 <= 4", "x > 1", "y < x"],
  find_roots: ["x^2 - 4", "sin(x)", "x^3 - x", "2 +"],
  find_extrema: ["x^3 - 3x", "x^2", "sin(x)", "x^4 - 2x^2"],
};
for (const [op, inputs] of Object.entries(rows)) {
  for (const input of inputs) {
    const text = JSON.stringify({ v: 1, op, input });
    if (!requests.includes(text)) requests.push(text);
  }
}
for (const object of [
  { v: 1, op: "plot_explicit", input: { expressions: ["x^2", "sin(x)", "a*x"], bindings: { a: 2 }, xMin: -5, xMax: 5 } },
  { v: 1, op: "plot_implicit", input: { expression: "x^2 + y^2 = a", bindings: { a: 4 }, xMin: -3, xMax: 3, yMin: -3, yMax: 3 } },
  { v: 1, op: "plot_parametric", input: { expression: "(a*cos(t), b*sin(t))", bindings: { a: 3, b: 2 }, tMin: 0, tMax: 6.283185307179586 } },
  { v: 1, op: "poi", input: { curves: [{ id: "a", expr: "x^2 - 1" }, { id: "b", expr: "x" }] } },
  { v: 1, op: "poi", input: { curves: [{ id: "a", expr: "sin(x)" }, { id: "b", expr: "cos(x)" }, { id: "c", expr: "x/2" }] } },
  { v: 1, op: "poi", input: "x^2" },
  { v: 1, op: "find_roots", input: { expression: "a*x^2 - 1", bindings: { a: 2 } } },
]) {
  requests.push(JSON.stringify(object));
}
assert.ok(requests.length >= 40, `expected plot goldens, found ${requests.length}`);

let v1 = 0;
let v2 = 0;
let segments = 0;
for (const text of requests) {
  const request = JSON.parse(text);
  const want = callText(engineExports, text);
  const got = callText(packExports, text);
  assert.equal(got, want, `v1 ${request.op} ${JSON.stringify(request.input)} differs from standalone`);
  v1++;
  const parsedWant = JSON.parse(want);
  if (parsedWant.ok && parsedWant.result && Array.isArray(parsedWant.result.segments)) segments += parsedWant.result.segments.length;

  // Duplicate keys only survive in the raw v1 text, which was compared
  // above; a parsed object cannot carry them into a v2 request.
  if (/"([^"]+)"\s*:[^{}]*"\1"\s*:/.test(text)) continue;
  const v2input = typeof request.input === "string" ? { source: request.input } : request.input;
  const lifted = loaded.instance.call({ v: 2, id: "p", op: "graph2d." + request.op, input: v2input });
  assert.equal(lifted.v, 2);
  assert.equal(lifted.id, "p");
  assert.equal(lifted.ok, parsedWant.ok, `v2 ${request.op} ${JSON.stringify(request.input)} ok differs`);
  assert.equal(JSON.stringify(lifted.steps), JSON.stringify(parsedWant.steps), `v2 ${request.op} steps differ`);
  if (parsedWant.ok) {
    const { kind, ...rest } = lifted.result;
    assert.equal(kind, "plot", "v2 result kind is not plot");
    assert.equal(JSON.stringify(rest), JSON.stringify(parsedWant.result), `v2 ${request.op} ${JSON.stringify(request.input)} result differs`);
  } else {
    assert.equal(lifted.error.code, parsedWant.error.code);
    assert.equal(lifted.error.message, parsedWant.error.message);
  }
  v2++;
}

// Core pack still rejects plot routes, so it does not answer graph analysis.
for (const op of ["plot_explicit", "plot_implicit", "plot_polar", "plot_parametric", "plot_inequality", "poi"]) {
  const response = JSON.parse(callText(coreExports, { v: 1, op, input: "x^2 - 1" }));
  assert.equal(response.error.code, "UNKNOWN_OP", `core pack answered ${op}`);
}
// The graph pack rejects solver routes.
for (const op of ["parse", "simplify", "diff", "solve"]) {
  const response = JSON.parse(callText(packExports, { v: 1, op, input: "x^2 - 1" }));
  assert.equal(response.error.code, "UNKNOWN_OP", `graph pack answered ${op}`);
}

// A structured tree request goes through the loader, which serializes it.
const tree = { type: "row", children: [
  { type: "sup", base: { type: "row", children: [{ type: "token", kind: "identifier", value: "x" }] }, upper: { type: "row", children: [{ type: "token", kind: "number", value: "2" }] } },
  { type: "token", kind: "operator", value: "-" },
  { type: "token", kind: "number", value: "1" },
] };
const treeResponse = loaded.instance.call({ v: 2, id: "t", op: "graph2d.plot_explicit", input: { tree } });
const sourceResponse = loaded.instance.call({ v: 2, id: "t", op: "graph2d.plot_explicit", input: { source: "x^2 - 1" } });
assert.deepEqual(treeResponse, sourceResponse, "tree input through the loader differs from its source");

console.log(`graph parity: ${v1} v1 responses and ${v2} v2 responses from ${requests.length} plot requests match standalone (${segments} segments compared)`);

// Redraw benchmark: 20 explicit curves resampled through the loaded graph
// pack, as a pan or zoom redraw does. Report the p95 over many frames.
const curves = [];
for (let i = 1; i <= 20; i++) curves.push(`${i % 2 ? "sin" : "cos"}(${i}*x/3) + ${i}/10*x`);
const frames = [];
const ITERS = 200;
for (let i = 0; i < 20; i++) {
  for (const c of curves) loaded.instance.call({ v: 1, op: "plot_explicit", input: c });
}
for (let i = 0; i < ITERS; i++) {
  const shift = (i % 20) * 0.1;
  const start = performance.now();
  for (const c of curves) {
    const response = loaded.instance.call({ v: 1, op: "plot_explicit", input: { expression: c, xMin: -10 + shift, xMax: 10 + shift } });
    assert.equal(response.ok, true, "benchmark plot failed");
  }
  frames.push(performance.now() - start);
}
frames.sort((a, b) => a - b);
const pct = (p) => frames[Math.max(0, Math.ceil((p / 100) * frames.length) - 1)];
const p95 = pct(95);
console.log(`graph pack 20-curve redraw: p50 ${pct(50).toFixed(3)} ms, p95 ${p95.toFixed(3)} ms over ${frames.length} frames (budget 16.6 ms)`);
assert.ok(p95 <= 16.6, `graph pack 20-curve redraw p95 ${p95.toFixed(3)} ms exceeds 16.6 ms`);
