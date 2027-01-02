// QT-119: check the core WASM pack against the standalone engine.
// usage: node scripts/check-core-pack.mjs QUOTIENT_CORE_WASM QUOTIENT_ENGINE_WASM
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { loadBudgets, readBinary, checkBinary } from "./size-budget.mjs";
import { readGoldens } from "../engine/tests/golden.mjs";
import { CASE_COUNT, parserCorpus } from "../engine/tests/parser-corpus.mjs";
import { openEngine } from "../engine/tests/wasm-client.mjs";
import { checkCoreAngles } from "./angle-pack-parity.mjs";

if (process.argv.length !== 4) {
  throw new Error("usage: node scripts/check-core-pack.mjs QUOTIENT_CORE_WASM QUOTIENT_ENGINE_WASM");
}

const budgets = loadBudgets();
const coreBytes = readBinary(budgets, "core", process.argv[2]);
const engineBytes = readBinary(budgets, "standalone", process.argv[3]);
checkBinary(budgets, "core", coreBytes);

// ABI: the pack ABI exports, and no host imports.
const coreModule = new WebAssembly.Module(coreBytes);
assert.deepEqual(WebAssembly.Module.imports(coreModule), [], "core pack must have no host imports");
const exportNames = new Set(WebAssembly.Module.exports(coreModule).map(({ name }) => name));
for (const name of ["memory", "blood_alloc", "blood_free", "quotient_version", "quotient_call",
  "quotient_pack_info", "quotient_eval_batch"]) {
  assert.ok(exportNames.has(name), `missing core pack export ${name}`);
}

const coreInstance = new WebAssembly.Instance(coreModule, {}).exports;
if (coreInstance.__wasm_call_ctors) coreInstance.__wasm_call_ctors();
const decoder = new TextDecoder("utf-8", { fatal: true });

function readPacked(instance, packed) {
  const ptr = Number(BigInt.asUintN(64, packed) >> 32n);
  const len = Number(packed & 0xffffffffn);
  assert.notEqual(ptr, 0, "packed buffer pointer is null");
  try {
    return decoder.decode(new Uint8Array(instance.memory.buffer, ptr, len));
  } finally {
    instance.blood_free(ptr, len);
  }
}

const info = JSON.parse(readPacked(coreInstance, coreInstance.quotient_pack_info()));
assert.deepEqual(info, { pack: "core", version: "1.0.0", protocol: 1 });
assert.equal(coreInstance.quotient_version(), info.protocol, "quotient_version must match pack info");
console.log(`core pack info: ${JSON.stringify(info)}`);

const core = openEngine(coreBytes);
const engine = openEngine(engineBytes);
const coreOps = new Set(["version", "parse", "format", "classify", "record_steps"]);

function rawText(client, text) {
  return JSON.stringify(client.callRaw(new TextEncoder().encode(text)));
}

// Goldens: every core operation golden must match its expected envelope, and
// the core pack must answer byte for byte like the standalone engine.
const directory = fileURLToPath(new URL("../engine/tests/goldens/", import.meta.url));
const goldens = readGoldens(directory).filter(({ op }) => coreOps.has(op));
assert.ok(goldens.length >= 20, `core golden coverage below 20 cases: ${goldens.length}`);
for (const { label, op, input, expected } of goldens) {
  const request = { v: 1, op, input };
  try {
    assert.deepEqual(core.call(request), expected);
    assert.equal(rawText(core, JSON.stringify(request)), rawText(engine, JSON.stringify(request)));
  } catch (error) {
    throw new Error(`${label} ${op} ${JSON.stringify(input)}: ${error.message}`, { cause: error });
  }
}
console.log("core pack goldens: " + goldens.length + " passed (parse, format, classify, version, record_steps)");

// Matrix moved to the linalg pack. Core rejects the matrix operation, and
// the standalone engine still answers it.
const matrixGoldens = readGoldens(directory).filter(({ op }) => op === "matrix");
assert.ok(matrixGoldens.length >= 10, "matrix golden coverage below 10 cases: " + matrixGoldens.length);
for (const { label, input } of matrixGoldens) {
  const request = { v: 1, op: "matrix", input };
  const answer = core.call(request);
  if (answer.ok !== false || !answer.error || answer.error.code !== "UNKNOWN_OP") {
    throw new Error(label + " matrix " + JSON.stringify(input) + ": core still answers matrix");
  }
  engine.call(request);
}
console.log("core rejects matrix: " + matrixGoldens.length + " goldens");

// Parser corpus: 5,000 generated inputs, accepted and rejected, through parse
// and format. The core pack must match the standalone engine byte for byte.
let compared = 0;
let accepted = 0;
for (const { index, family, input } of parserCorpus()) {
  for (const op of ["parse", "format"]) {
    const text = JSON.stringify({ v: 1, op, input });
    const fromCore = rawText(core, text);
    const fromEngine = rawText(engine, text);
    if (fromCore !== fromEngine) {
      throw new Error(`corpus case ${index} (${family}) ${op} ${JSON.stringify(input)}:
core:   ${fromCore}
engine: ${fromEngine}`);
    }
    if (op === "parse" && JSON.parse(fromCore).ok) accepted++;
    compared++;
  }
}
assert.equal(compared, CASE_COUNT * 2);
console.log(`core pack parser corpus: ${compared} parse/format responses match the standalone engine (${accepted} accepted parses)`);

// Classification: every accepted corpus input is classified by the core pack
// and compared byte for byte with the standalone engine.
let classified = 0;
for (const { index, family, input, expected } of parserCorpus()) {
  if (!("statements" in expected)) continue;
  const text = JSON.stringify({ v: 1, op: "classify", input });
  const fromCore = rawText(core, text);
  const fromEngine = rawText(engine, text);
  if (fromCore !== fromEngine) {
    throw new Error(`corpus case ${index} (${family}) classify ${JSON.stringify(input)}:
core:   ${fromCore}
engine: ${fromEngine}`);
  }
  classified++;
}
console.log(`core pack classify corpus: ${classified} responses match the standalone engine`);

// Domain operations stay with their domain packs; the core reports UNKNOWN_OP.
for (const op of ["plot_explicit", "plot_implicit", "solve_linear", "solve_quadratic", "auto"]) {
  const response = core.call({ v: 1, op, input: "x" });
  assert.equal(response.ok, false);
  assert.equal(response.error.code, "UNKNOWN_OP");
}

// Protocol edges: malformed envelopes, unsupported versions (version 2 is
// answered by the v2 handler since QT-133 and is checked separately), object inputs,
// invalid UTF-8, and the request size limit give the standalone engine's
// error envelopes.
const encoder = new TextEncoder();
const edges = [
  "{", "[]", "null", "", "   ", "not json",
'{"v":-1,"op":"parse","input":"x"}',
  '{"v":1.0,"op":"parse","input":"x"}', '{"v":"1","op":"parse","input":"x"}',
  '{"v":1,"op":"parse"}', '{"op":"parse","input":"x"}',
  '{"v":1,"op":"parse","input":"x","extra":1}', '{"v":1,"v":1,"op":"parse","input":"x"}',
  '{"v":1,"op":"parse","input":5}', '{"v":1,"op":"parse","input":{"expressions":["x"]}}',
  '{"v":1,"op":"classify","input":{"curves":[]}}', '{"v":1,"op":"version","input":{}}',
  '{"v":1,"op":"record_steps","input":"{}"}', '{"v":1,"op":"format","input":"x"} trailing',
  '  { "v" : 1 , "op" : "format" , "input" : "(x+1)/2" }  ',
  '{"v":1,"op":"parse","input":"x"}' + " ".repeat(32768),
  " ".repeat(32769),
];
for (const text of edges) {
  const bytes = encoder.encode(text);
  const fromCore = JSON.stringify(core.callRaw(bytes));
  const fromEngine = JSON.stringify(engine.callRaw(bytes));
  if (fromCore !== fromEngine) {
    throw new Error(`protocol edge ${JSON.stringify(text.slice(0, 80))}:
core:   ${fromCore}
engine: ${fromEngine}`);
  }
}
const badUtf8 = Uint8Array.from([123, 34, 118, 34, 58, 49, 44, 255, 125]);
assert.equal(JSON.stringify(core.callRaw(badUtf8)), JSON.stringify(engine.callRaw(badUtf8)));
console.log(`core pack protocol edges: ${edges.length + 1} requests match the standalone engine`);

// Numeric evaluation: quotient_eval_batch agrees with the standalone engine.
function evalBatch(bytes, source, xs) {
  const module = new WebAssembly.Module(bytes);
  const ex = new WebAssembly.Instance(module, {}).exports;
  if (ex.__wasm_call_ctors) ex.__wasm_call_ctors();
  const expr = new TextEncoder().encode(source);
  const exprPtr = ex.blood_alloc(Math.max(expr.length, 1), 1) >>> 0;
  new Uint8Array(ex.memory.buffer).set(expr, exprPtr);
  const xsPtr = ex.blood_alloc(Math.max(xs.length * 8, 8), 8) >>> 0;
  new Float64Array(ex.memory.buffer, xsPtr, xs.length).set(xs);
  const outPtr = ex.blood_alloc(Math.max(xs.length * 8, 8), 8) >>> 0;
  const rc = ex.quotient_eval_batch(exprPtr, expr.length, xsPtr, xs.length, outPtr);
  const values = Array.from(new Float64Array(ex.memory.buffer.slice(outPtr, outPtr + xs.length * 8)));
  return { rc, values };
}

const xs = [-3, -1, -0.25, 0, 0.5, 1, 2.5, 10];
let batchCases = 0;
for (const source of ["x^2 + 1", "y = sin(x)", "x^2 = y", "1/x", "sqrt(x)", "ln(x)", "y = x {x > 0}",
  "x + * 2", "", "y = x + y", "(1, 2)", "2^x", "x!", "|x|", "tan(x)"]) {
  const a = evalBatch(coreBytes, source, xs);
  const b = evalBatch(engineBytes, source, xs);
  assert.equal(a.rc, b.rc, `eval_batch status differs for ${JSON.stringify(source)}`);
  if (a.rc === 0) {
    for (let i = 0; i < xs.length; i++) {
      assert.ok(Object.is(a.values[i], b.values[i]) || (Number.isNaN(a.values[i]) && Number.isNaN(b.values[i])),
        `eval_batch value differs for ${JSON.stringify(source)} at x=${xs[i]}`);
    }
  }
  batchCases++;
}
console.log(`core pack eval_batch: ${batchCases} expressions match the standalone engine`);

checkCoreAngles(coreBytes, engineBytes);
