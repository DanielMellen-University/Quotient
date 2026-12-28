#!/usr/bin/env node
// QT-122: check the calculus WASM pack against the standalone engine.
// usage: node scripts/check-calculus-pack.mjs QUOTIENT_CALCULUS_WASM QUOTIENT_ENGINE_WASM QUOTIENT_CORE_WASM
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

if (process.argv.length !== 5) {
  throw new Error("usage: node scripts/check-calculus-pack.mjs QUOTIENT_CALCULUS_WASM QUOTIENT_ENGINE_WASM QUOTIENT_CORE_WASM");
}

const calculusPath = resolve(process.argv[2]);
const enginePath = resolve(process.argv[3]);
const corePath = resolve(process.argv[4]);
const calculusBytes = readFileSync(calculusPath);
const engineBytes = readFileSync(enginePath);
const coreBytes = readFileSync(corePath);
const budgets = JSON.parse(readFileSync(new URL("../packs/budgets.json", import.meta.url), "utf8"));

function sizes(bytes) {
  return { raw: bytes.length, gzip: gzipSync(bytes).length };
}

const calculusSize = sizes(calculusBytes);
const calculusBudget = budgets.packs.calculus;
console.log(`calculus pack quotient_calculus.wasm: ${calculusSize.raw} raw / ${calculusSize.gzip} gzip bytes (budget ${calculusBudget.raw} raw / ${calculusBudget.gzip} gzip, node zlib.gzipSync)`);
assert.ok(calculusSize.raw < calculusBudget.raw, `calculus pack is ${calculusSize.raw - calculusBudget.raw} raw bytes over budget`);
assert.ok(calculusSize.gzip < calculusBudget.gzip, `calculus pack is ${calculusSize.gzip - calculusBudget.gzip} gzip bytes over budget`);

const coreSize = sizes(coreBytes);
const coreBudget = budgets.packs.core;
console.log(`core pack quotient_core.wasm: ${coreSize.raw} raw / ${coreSize.gzip} gzip bytes (budget ${coreBudget.raw} raw / ${coreBudget.gzip} gzip, node zlib.gzipSync)`);
assert.ok(coreSize.raw < coreBudget.raw, "core pack is over its raw budget");
assert.ok(coreSize.gzip < coreBudget.gzip, "core pack is over its gzip budget");

const engineSize = sizes(engineBytes);
console.log(`standalone quotient_engine.wasm: ${engineSize.raw} raw / ${engineSize.gzip} gzip bytes (budget 955000 raw / 345000 gzip, node zlib.gzipSync)`);
assert.ok(engineSize.raw < 955000, "standalone engine is over its raw budget");
assert.ok(engineSize.gzip < 345000, "standalone engine is over its gzip budget");

const calculusModule = new WebAssembly.Module(calculusBytes);
assert.deepEqual(WebAssembly.Module.imports(calculusModule), [], "calculus pack must have no host imports");
const exportNames = new Set(WebAssembly.Module.exports(calculusModule).map(({ name }) => name));
for (const name of ["memory", "blood_alloc", "blood_free", "quotient_version", "quotient_call", "quotient_pack_info"]) {
  assert.ok(exportNames.has(name), `missing calculus pack export ${name}`);
}

// The core pack must not carry the calculus engines.
const coreText = coreBytes.toString("latin1");
for (const marker of ["stationary inflection", "Expected a single expression"]) {
  assert.ok(!coreText.includes(marker), `core pack links a calculus engine string: ${marker}`);
  assert.ok(calculusBytes.toString("latin1").includes(marker), `calculus pack is missing solver string: ${marker}`);
}

const { createPackLoader, packUrl } = await import(new URL("../ui/web/app/pack-loader.js", import.meta.url).href);
const base = "https://danielmellen-university.github.io/Quotient/app/pack-loader.js";
const expectedUrl = packUrl("calculus", base);
assert.equal(expectedUrl, "https://danielmellen-university.github.io/Quotient/app/packs/quotient_calculus.wasm");

const fetched = [];
const loader = createPackLoader({
  baseUrl: base,
  fetch: async (url) => {
    fetched.push(String(url));
    if (String(url) === expectedUrl) return new Response(calculusBytes, { status: 200, headers: { "content-type": "application/wasm" } });
    return new Response("missing", { status: 404 });
  },
});
const loaded = await loader.load("calculus");
assert.equal(loaded.status, "ready", "calculus pack did not load through the pack loader: " + JSON.stringify(loaded));
assert.deepEqual(fetched, [expectedUrl]);
assert.deepEqual(loaded.instance.packInfo, { pack: "calculus", version: "1.0.0", protocol: 1 });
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

// Calculus goldens: every quoted math input in the calculus golden suite, sent
// through each current calculus route.
const goldenSource = readFileSync(new URL("../engine/tests/golden_calculus_tests.blood", import.meta.url), "utf8");
const inputs = [];
for (const match of goldenSource.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
  const text = match[1];
  if (!/[0-9a-z]/i.test(text) || text.includes(" ") && !/[+\-*/^=<>]/.test(text)) continue;
  if (/^[a-z ]+$/i.test(text) && !/[+\-*/^=<>]/.test(text)) continue;
  if (!inputs.includes(text)) inputs.push(text);
}
assert.ok(inputs.length >= 40, `expected the calculus goldens to list calculus inputs, found ${inputs.length}`);

const ops = ["diff", "integrate", "definite_integral", "limit", "series", "tangent", "critical_points", "ode", "auto"];

// The auto route belongs to the calculus pack only when the input has
// calculus intent; other auto input is answered by the algebra pack, so the
// calculus pack reports UNKNOWN_OP for it. Mirror
// calculus_router.detect_calculus_intent for that split.
const CALCULUS_CALLS = new Set(["diff", "definite_integral", "int", "integrate", "lim", "limit", "taylor", "maclaurin", "series", "tangent", "critical_points", "ode"]);
function hasCalculusIntent(input) {
  const s = input.trim();
  if (!s) return false;
  if (/^(d|∂)\s*(\/|⁄)\s*(d|∂)/.test(s) || s.startsWith("int_")) return true;
  const call = /^([A-Za-z_]+)\s*\((.*)\)\s*$/s.exec(s);
  if (call && CALCULUS_CALLS.has(call[1])) return true;
  if (/\by\s*'/.test(s) || /\bdy\s*\/\s*dx\b/.test(s)) return true;
  return false;
}
let v1 = 0;
let v2 = 0;
let autoSkipped = 0;
for (const op of ops) {
  for (const input of inputs) {
    const request = JSON.stringify({ v: 1, op, input });
    const want = callText(engineExports, request);
    const got = callText(packExports, request);
    if (op === "auto" && !hasCalculusIntent(input)) {
      assert.equal(JSON.parse(got).error?.code, "UNKNOWN_OP", "auto " + JSON.stringify(input) + " without calculus intent was answered by the calculus pack");
      autoSkipped++;
      continue;
    }
    assert.equal(got, want, `v1 ${op} ${JSON.stringify(input)} differs from standalone`);
    v1++;

    const v2request = { v: 2, id: "p", op: "calculus." + op, input: { source: input } };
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

// Core pack still rejects calculus routes, so it does not answer calculus.
for (const op of ["diff", "integrate", "limit", "ode"]) {
  const response = JSON.parse(callText(coreExports, { v: 1, op, input: "x^2 - 1" }));
  assert.equal(response.error.code, "UNKNOWN_OP", `core pack answered ${op}`);
}

// A structured tree request goes through the loader, which serializes it.
const tree = { type: "row", children: [
  { type: "sup", base: { type: "row", children: [{ type: "token", kind: "identifier", value: "x" }] }, upper: { type: "row", children: [{ type: "token", kind: "number", value: "2" }] } },
  { type: "token", kind: "operator", value: "-" },
  { type: "token", kind: "number", value: "1" },
] };
const treeResponse = loaded.instance.call({ v: 2, id: "t", op: "calculus.diff", input: { tree } });
const sourceResponse = loaded.instance.call({ v: 2, id: "t", op: "calculus.diff", input: { source: "diff(x^2 - 1, x)" } });
assert.deepEqual(treeResponse, sourceResponse, "tree input through the loader differs from its source");

console.log(`calculus parity: ${v1} v1 responses and ${v2} v2 responses from ${inputs.length} golden inputs across ${ops.length} calculus routes match standalone; ${autoSkipped} auto inputs without calculus intent report UNKNOWN_OP`);
