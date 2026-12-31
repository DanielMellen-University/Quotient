// QT-265: check the linalg WASM pack against the standalone engine.
// usage: node scripts/check-linalg-pack.mjs QUOTIENT_LINALG_WASM QUOTIENT_ENGINE_WASM QUOTIENT_CORE_WASM
import assert from "node:assert/strict";
import { loadBudgets, readBinary, checkBinary } from "./size-budget.mjs";
import { readGoldens } from "../engine/tests/golden.mjs";
import { fileURLToPath } from "node:url";

if (process.argv.length !== 5) {
  throw new Error("usage: node scripts/check-linalg-pack.mjs QUOTIENT_LINALG_WASM QUOTIENT_ENGINE_WASM QUOTIENT_CORE_WASM");
}

const budgets = loadBudgets();
const linalgBytes = readBinary(budgets, "linalg", process.argv[2]);
const engineBytes = readBinary(budgets, "standalone", process.argv[3]);
const coreBytes = readBinary(budgets, "core", process.argv[4]);
checkBinary(budgets, "linalg", linalgBytes);
checkBinary(budgets, "core", coreBytes);
checkBinary(budgets, "standalone", engineBytes);

const linalgModule = new WebAssembly.Module(linalgBytes);
assert.deepEqual(WebAssembly.Module.imports(linalgModule), [], "linalg pack must have no host imports");
const exportNames = new Set(WebAssembly.Module.exports(linalgModule).map(({ name }) => name));
for (const name of ["memory", "blood_alloc", "blood_free", "quotient_version", "quotient_call", "quotient_pack_info"]) {
  assert.ok(exportNames.has(name), "missing linalg pack export " + name);
}

const { createPackLoader, packUrl, packForSolve, SHIPPED } = await import(new URL("../ui/web/app/pack-loader.js", import.meta.url).href);
assert.ok(SHIPPED.includes("linalg"), "linalg pack is not shipped");
assert.equal(packForSolve("det([[1, 2], [3, 4]])"), "linalg");
assert.equal(packForSolve("[[1, 2], [3, 4]]"), "linalg");
const base = "https://danielmellen-university.github.io/Quotient/app/pack-loader.js";
const expectedUrl = packUrl("linalg", base);
assert.equal(expectedUrl, "https://danielmellen-university.github.io/Quotient/app/packs/quotient_linalg.wasm");

const fetched = [];
const loader = createPackLoader({
  baseUrl: base,
  fetch: async (url) => {
    fetched.push(String(url));
    if (String(url) === expectedUrl) return new Response(linalgBytes, { status: 200, headers: { "content-type": "application/wasm" } });
    return new Response("missing", { status: 404 });
  },
});
const loaded = await loader.load("linalg");
assert.equal(loaded.status, "ready", "linalg pack did not load through the pack loader: " + JSON.stringify(loaded));
assert.deepEqual(fetched, [expectedUrl]);
assert.deepEqual(loaded.instance.packInfo, { pack: "linalg", version: "1.0.0", protocol: 1 });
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

const directory = fileURLToPath(new URL("../engine/tests/goldens/", import.meta.url));
const goldens = readGoldens(directory).filter(({ op }) => op === "matrix");
assert.ok(goldens.length >= 10, "matrix golden coverage below 10 cases: " + goldens.length);
let matched = 0;
for (const { label, input } of goldens) {
  const request = JSON.stringify({ v: 1, op: "matrix", input });
  const want = callText(engineExports, request);
  const got = callText(packExports, request);
  assert.equal(got, want, label + " matrix " + JSON.stringify(input) + " differs from standalone");
  const core = JSON.parse(callText(coreExports, request));
  assert.equal(core.error && core.error.code, "UNKNOWN_OP", label + " core still answers matrix");
  matched++;
}

const v2 = loaded.instance.call({ v: 2, id: "m1", op: "linalg.matrix", input: { source: "[[1, 2, 3]]^T" } });
assert.equal(v2.v, 2);
assert.equal(v2.id, "m1");
assert.equal(v2.ok, true);
assert.equal(v2.result.kind, "matrix");
assert.equal(v2.result.rows, 3);

const tree = { type: "row", children: [
  { type: "matrix", rows: 1, cols: 2, cells: [[
    { type: "row", children: [{ type: "token", kind: "number", value: "1" }] },
    { type: "row", children: [{ type: "token", kind: "number", value: "2" }] },
  ]] },
  { type: "sup", base: { type: "row", children: [{ type: "token", kind: "identifier", value: "" }] }, upper: { type: "row", children: [{ type: "token", kind: "identifier", value: "T" }] } },
] };
const treeResponse = loaded.instance.call({ v: 2, id: "t", op: "linalg.matrix", input: { tree } });
assert.equal(treeResponse.ok, true, "tree matrix input failed: " + JSON.stringify(treeResponse));

console.log("linalg parity: " + matched + " matrix goldens match standalone, and core rejects matrix");
