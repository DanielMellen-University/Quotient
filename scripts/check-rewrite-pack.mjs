// QT-152: check the rewrite topic pack size, ABI, lazy loading, and exponent rule answers.
// usage: node scripts/check-rewrite-pack.mjs QUOTIENT_REWRITE_WASM QUOTIENT_ENGINE_WASM QUOTIENT_CORE_WASM
import assert from "node:assert/strict";
import { loadBudgets, readBinary, checkBinary } from "./size-budget.mjs";

if (process.argv.length !== 5) {
  throw new Error("usage: node scripts/check-rewrite-pack.mjs QUOTIENT_REWRITE_WASM QUOTIENT_ENGINE_WASM QUOTIENT_CORE_WASM");
}

const budgets = loadBudgets();
const rewriteBytes = readBinary(budgets, "rewrite", process.argv[2]);
const engineBytes = readBinary(budgets, "standalone", process.argv[3]);
const coreBytes = readBinary(budgets, "core", process.argv[4]);
checkBinary(budgets, "rewrite", rewriteBytes);
checkBinary(budgets, "core", coreBytes);
checkBinary(budgets, "standalone", engineBytes);

const rewriteModule = new WebAssembly.Module(rewriteBytes);
assert.deepEqual(WebAssembly.Module.imports(rewriteModule), [], "rewrite pack must have no host imports");
const exportNames = new Set(WebAssembly.Module.exports(rewriteModule).map(({ name }) => name));
for (const name of ["memory", "blood_alloc", "blood_free", "quotient_version", "quotient_call", "quotient_pack_info"]) {
  assert.ok(exportNames.has(name), "missing rewrite pack export " + name);
}

const { createPackLoader, packUrl, packForSolve, SHIPPED } = await import(new URL("../ui/web/app/pack-loader.js", import.meta.url).href);
assert.ok(SHIPPED.includes("rewrite"), "rewrite pack is not shipped");
assert.equal(packForSolve("scientific(12300)"), "rewrite");
assert.equal(packForSolve("exponents(x^2 * x^3)"), "rewrite");
const base = "https://danielmellen-university.github.io/Quotient/app/pack-loader.js";
const expectedUrl = packUrl("rewrite", base);
assert.equal(expectedUrl, "https://danielmellen-university.github.io/Quotient/app/packs/quotient_rewrite.wasm");

const fetched = [];
const loader = createPackLoader({
  baseUrl: base,
  fetch: async (url) => {
    fetched.push(String(url));
    if (String(url) === expectedUrl) return new Response(rewriteBytes, { status: 200, headers: { "content-type": "application/wasm" } });
    return new Response("missing", { status: 404 });
  },
});
assert.deepEqual(fetched, [], "rewrite pack loaded before it was requested");
const loaded = await loader.load("rewrite");
assert.equal(loaded.status, "ready", "rewrite pack did not load through the pack loader: " + JSON.stringify(loaded));
assert.deepEqual(fetched, [expectedUrl]);
assert.deepEqual(loaded.instance.packInfo, { pack: "rewrite", version: "1.0.0", protocol: 1 });

const cases = [
  ["x^2 * x^3", "x^5"],
  ["x^5 / x^2", "x^3"],
  ["(x^2)^3", "x^6"],
  ["x^0", "1"],
  ["x^-2", "1 / x^2"],
  ["(2x)^3", "2^3 * x^3"],
  ["sqrt(x)", "x^(1 / 2)"],
  ["x^(1/2)", "sqrt(x)"],
  ["scientific(12300)", "1.23 * 10^4"],
  ["scientific(0.0045)", "4.5 * 10^-3"],
  ["4.5 * 10^3", "4500"],
];
for (const [input, want] of cases) {
  const got = loaded.instance.call({ v: 2, id: "e", op: "rewrite.exponent_rules", input: { source: input } });
  assert.equal(got.ok, true, input + " failed: " + JSON.stringify(got));
  assert.equal(got.id, "e");
  assert.equal(got.result.text, want, input);
  assert.ok(Array.isArray(got.steps) && got.steps.length >= 1, input + " recorded no steps");
}
const zero = loaded.instance.call({ v: 1, op: "exponent_rules", input: "0^0" });
assert.equal(zero.ok, false);
assert.equal(zero.error.code, "UNDEFINED");

// The standalone engine does not carry the new solver. It answers with a
// clear message instead of an unknown-operation error.
const engineExports = new WebAssembly.Instance(new WebAssembly.Module(engineBytes), {}).exports;
if (engineExports.__wasm_call_ctors) engineExports.__wasm_call_ctors();
const encoder = new TextEncoder();
const decoder = new TextDecoder();
function callText(exports, request) {
  const bytes = encoder.encode(request);
  const ptr = exports.blood_alloc(Math.max(1, bytes.length), 1) >>> 0;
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
for (const request of [
  JSON.stringify({ v: 1, op: "exponent_rules", input: "x^2 * x^3" }),
]) {
  const answer = JSON.parse(callText(engineExports, request));
  assert.equal(answer.ok, false, request);
  assert.equal(answer.error.code, "UNSUPPORTED", request);
  assert.match(answer.error.message, /rewrite pack/, request);
}

console.log("rewrite pack: " + cases.length + " exponent cases with steps, lazy load on request, standalone reports the rewrite pack");
