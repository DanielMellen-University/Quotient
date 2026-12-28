#!/usr/bin/env node
// QT-121: check the algebra WASM pack against the standalone engine.
// usage: node scripts/check-algebra-pack.mjs QUOTIENT_ALGEBRA_WASM QUOTIENT_ENGINE_WASM QUOTIENT_CORE_WASM
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

if (process.argv.length !== 5) {
  throw new Error("usage: node scripts/check-algebra-pack.mjs QUOTIENT_ALGEBRA_WASM QUOTIENT_ENGINE_WASM QUOTIENT_CORE_WASM");
}

const algebraPath = resolve(process.argv[2]);
const enginePath = resolve(process.argv[3]);
const corePath = resolve(process.argv[4]);
const algebraBytes = readFileSync(algebraPath);
const engineBytes = readFileSync(enginePath);
const coreBytes = readFileSync(corePath);
const budgets = JSON.parse(readFileSync(new URL("../packs/budgets.json", import.meta.url), "utf8"));

function sizes(bytes) {
  return { raw: bytes.length, gzip: gzipSync(bytes).length };
}

const algebraSize = sizes(algebraBytes);
const algebraBudget = budgets.packs.algebra;
console.log(`algebra pack quotient_algebra.wasm: ${algebraSize.raw} raw / ${algebraSize.gzip} gzip bytes (budget ${algebraBudget.raw} raw / ${algebraBudget.gzip} gzip, node zlib.gzipSync)`);
assert.ok(algebraSize.raw < algebraBudget.raw, `algebra pack is ${algebraSize.raw - algebraBudget.raw} raw bytes over budget`);
assert.ok(algebraSize.gzip < algebraBudget.gzip, `algebra pack is ${algebraSize.gzip - algebraBudget.gzip} gzip bytes over budget`);

const coreSize = sizes(coreBytes);
const coreBudget = budgets.packs.core;
console.log(`core pack quotient_core.wasm: ${coreSize.raw} raw / ${coreSize.gzip} gzip bytes (budget ${coreBudget.raw} raw / ${coreBudget.gzip} gzip, node zlib.gzipSync)`);
assert.ok(coreSize.raw < coreBudget.raw, "core pack is over its raw budget");
assert.ok(coreSize.gzip < coreBudget.gzip, "core pack is over its gzip budget");

const engineSize = sizes(engineBytes);
console.log(`standalone quotient_engine.wasm: ${engineSize.raw} raw / ${engineSize.gzip} gzip bytes (budget 955000 raw / 345000 gzip, node zlib.gzipSync)`);
assert.ok(engineSize.raw < 955000, "standalone engine is over its raw budget");
assert.ok(engineSize.gzip < 345000, "standalone engine is over its gzip budget");

const algebraModule = new WebAssembly.Module(algebraBytes);
assert.deepEqual(WebAssembly.Module.imports(algebraModule), [], "algebra pack must have no host imports");
const exportNames = new Set(WebAssembly.Module.exports(algebraModule).map(({ name }) => name));
for (const name of ["memory", "blood_alloc", "blood_free", "quotient_version", "quotient_call", "quotient_pack_info"]) {
  assert.ok(exportNames.has(name), `missing algebra pack export ${name}`);
}

// The core pack must not carry the algebra solvers.
const coreText = coreBytes.toString("latin1");
for (const marker of ["Use one equation with a single equals sign", "The equation is not linear in the unknown"]) {
  assert.ok(!coreText.includes(marker), `core pack links an algebra solver string: ${marker}`);
  assert.ok(algebraBytes.toString("latin1").includes(marker), `algebra pack is missing solver string: ${marker}`);
}

const { createPackLoader, packUrl } = await import(new URL("../ui/web/app/pack-loader.js", import.meta.url).href);
const base = "https://danielmellen-university.github.io/Quotient/app/pack-loader.js";
const expectedUrl = packUrl("algebra", base);
assert.equal(expectedUrl, "https://danielmellen-university.github.io/Quotient/app/packs/quotient_algebra.wasm");

const fetched = [];
const loader = createPackLoader({
  baseUrl: base,
  fetch: async (url) => {
    fetched.push(String(url));
    if (String(url) === expectedUrl) return new Response(algebraBytes, { status: 200, headers: { "content-type": "application/wasm" } });
    return new Response("missing", { status: 404 });
  },
});
const loaded = await loader.load("algebra");
assert.equal(loaded.status, "ready", "algebra pack did not load through the pack loader: " + JSON.stringify(loaded));
assert.deepEqual(fetched, [expectedUrl]);
assert.deepEqual(loaded.instance.packInfo, { pack: "algebra", version: "1.0.0", protocol: 1 });
const packExports = loaded.instance.exports;

const engineModule = new WebAssembly.Module(engineBytes);
const engineExports = new WebAssembly.Instance(engineModule, {}).exports;
if (engineExports.__wasm_call_ctors) engineExports.__wasm_call_ctors();
const coreModule = new WebAssembly.Module(coreBytes);
const coreExports = new WebAssembly.Instance(coreModule, {}).exports;
if (coreExports.__wasm_call_ctors) coreExports.__wasm_call_ctors();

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

// Solve goldens: every quoted math input in the algebra golden suite, sent
// through each current solve route.
const goldenSource = readFileSync(new URL("../engine/tests/golden_algebra_tests.blood", import.meta.url), "utf8");
const inputs = [];
for (const match of goldenSource.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
  const text = match[1];
  if (!/[0-9a-z]/i.test(text) || text.includes(" ") && !/[+\-*/^=<>]/.test(text)) continue;
  if (/^[a-z ]+$/i.test(text) && !/[+\-*/^=<>]/.test(text)) continue;
  if (!inputs.includes(text)) inputs.push(text);
}
assert.ok(inputs.length >= 40, `expected the algebra goldens to list solve inputs, found ${inputs.length}`);

const ops = ["simplify", "expand", "factor", "solve", "system", "inequality", "auto", "solve_linear", "solve_quadratic"];
let v1 = 0;
let v2 = 0;
for (const op of ops) {
  for (const input of inputs) {
    const request = JSON.stringify({ v: 1, op, input });
    const want = callText(engineExports, request);
    const got = callText(packExports, request);
    assert.equal(got, want, `v1 ${op} ${JSON.stringify(input)} differs from standalone`);
    v1++;

    const v2request = { v: 2, id: "p", op: "algebra." + op, input: { source: input } };
    const lifted = loaded.instance.call(v2request);
    const baseResponse = JSON.parse(want);
    assert.equal(lifted.v, 2);
    assert.equal(lifted.id, "p");
    assert.equal(lifted.ok, baseResponse.ok, `v2 ${op} ${JSON.stringify(input)} ok differs`);
    assert.equal(JSON.stringify(lifted.steps), JSON.stringify(baseResponse.steps), `v2 ${op} ${JSON.stringify(input)} steps differ`);
    if (baseResponse.ok) {
      const { kind, ...rest } = lifted.result;
      assert.ok(typeof kind === "string" && kind.length > 0, "v2 result has no kind");
      assert.equal(JSON.stringify(rest), JSON.stringify(baseResponse.result), `v2 ${op} ${JSON.stringify(input)} result differs`);
    } else {
      assert.equal(lifted.error.code, baseResponse.error.code);
      assert.equal(lifted.error.message, baseResponse.error.message);
    }
    v2++;
  }
}

// Core pack still rejects solve routes, so it does not answer algebra.
for (const op of ["simplify", "solve", "system", "inequality"]) {
  const response = JSON.parse(callText(coreExports, { v: 1, op, input: "x^2 - 1" }));
  assert.equal(response.error.code, "UNKNOWN_OP", `core pack answered ${op}`);
}

// A structured tree request goes through the loader, which serializes it.
const tree = { type: "row", children: [
  { type: "sup", base: { type: "row", children: [{ type: "token", kind: "identifier", value: "x" }] }, upper: { type: "row", children: [{ type: "token", kind: "number", value: "2" }] } },
  { type: "token", kind: "operator", value: "-" },
  { type: "token", kind: "number", value: "1" },
] };
const treeResponse = loaded.instance.call({ v: 2, id: "t", op: "algebra.factor", input: { tree } });
const sourceResponse = loaded.instance.call({ v: 2, id: "t", op: "algebra.factor", input: { source: "x^2 - 1" } });
assert.deepEqual(treeResponse, sourceResponse, "tree input through the loader differs from its source");

console.log(`algebra parity: ${v1} v1 responses and ${v2} v2 responses from ${inputs.length} golden inputs across ${ops.length} solve routes match standalone`);
