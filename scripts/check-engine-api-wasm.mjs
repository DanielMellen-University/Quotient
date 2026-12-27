// Exercise the quotient_engine.wasm JSON ABI end to end with no host imports.
//
// Usage: node scripts/check-engine-api-wasm.mjs QUOTIENT_ENGINE.WASM
//
// The host allocates each request with blood_alloc, calls quotient_call,
// converts the packed u64 BigInt return with Number(), reads the response,
// and frees both buffers with blood_free. Malformed JSON must come back as
// an INVALID_JSON error envelope, never a trap. The gzipped module must
// stay at or below the 955,000 raw / 345,000 gzip byte budget (docs/ENGINE_API.md).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { openEngine } from "../engine/tests/wasm-client.mjs";

const path = process.argv[2];
if (!path || process.argv.length !== 3) {
  throw new Error("usage: node scripts/check-engine-api-wasm.mjs QUOTIENT_ENGINE.WASM");
}

const MAX_RAW_BYTES = 955_000;
const MAX_GZIP_BYTES = 345_000;
const bytes = readFileSync(path);
const gzipped = gzipSync(bytes).length;
assert.ok(
  bytes.length <= MAX_RAW_BYTES,
  `raw quotient_engine.wasm is ${bytes.length} bytes, over the ${MAX_RAW_BYTES} byte budget`,
);
assert.ok(
  gzipped <= MAX_GZIP_BYTES,
  `gzipped quotient_engine.wasm is ${gzipped} bytes, over the ${MAX_GZIP_BYTES} byte budget`,
);

const { call, callRaw, memoryBytes } = openEngine(bytes);
const encoder = new TextEncoder();

const version = call({ v: 1, op: "version", input: "" });
assert.equal(version.v, 1);
assert.equal(version.ok, true);
assert.deepEqual(version.result, { engine: "0.1.0-dev", protocol: 1 });
assert.deepEqual(version.steps, []);
assert.equal(version.error, null);

const parsed = call({ v: 1, op: "parse", input: "2x^2 + 1/3" });
assert.equal(parsed.ok, true, JSON.stringify(parsed));
assert.equal(parsed.result.statements, 1);
assert.equal(parsed.result.text, "2 * x^2 + 1 / 3");
assert.match(parsed.result.latex, /\\frac\{1\}\{3\}/);

const formatted = call({ v: 1, op: "format", input: "(x+1)/2" });
assert.equal(formatted.ok, true, JSON.stringify(formatted));
assert.equal(formatted.result.text, "(x + 1) / 2");

const malformed = callRaw(encoder.encode("{not json"));
assert.equal(malformed.ok, false);
assert.equal(malformed.error.code, "INVALID_JSON");

const invalidUtf8 = callRaw(Uint8Array.from([123, 255, 125]));
assert.equal(invalidUtf8.ok, false);
assert.equal(invalidUtf8.error.code, "INVALID_JSON");

const unsupported = call({ v: 2, op: "version", input: "" });
assert.equal(unsupported.ok, false);
assert.equal(unsupported.error.code, "UNSUPPORTED_VERSION");

const unknown = call({ v: 1, op: "unknown_op", input: "x" });
assert.equal(unknown.ok, false);
assert.equal(unknown.error.code, "UNKNOWN_OP");

const syntax = call({ v: 1, op: "parse", input: "2 + * 3" });
assert.equal(syntax.ok, false);
assert.equal(syntax.error.code, "PARSE_ERROR");
assert.equal(syntax.error.kind, "UnexpectedToken");
assert.equal(syntax.error.start, 4);
assert.equal(syntax.error.end, 5);

const oversized = call({ v: 1, op: "parse", input: "x".repeat(40_000) });
assert.equal(oversized.ok, false);
assert.equal(oversized.error.code, "REQUEST_TOO_LARGE");

// Repeated alloc/call/free cycles must stay stable and leak-free enough
// that memory does not grow without bound.
const memoryBefore = memoryBytes();
for (let index = 0; index < 200; index += 1) {
  const response = call({ v: 1, op: "parse", input: `x^${index % 40} + ${index}` });
  assert.equal(response.ok, true, JSON.stringify(response));
}
assert.ok(
  memoryBytes() <= memoryBefore + 1_048_576,
  "repeated calls grew WASM memory by more than 1 MiB",
);

// QT-059: exercise simplify, expand, factor, solve, system, inequality, and auto end-to-end in WASM.
const simpConst = call({ v: 1, op: "simplify", input: "2 + 3 * 4" });
assert.equal(simpConst.ok, true, JSON.stringify(simpConst));
assert.equal(simpConst.result.op, "simplify");
assert.equal(simpConst.result.text, "14");
assert.deepEqual(simpConst.result.numeric, [14]);
assert.deepEqual(simpConst.result.intervals, []);
assert.equal(simpConst.result.verified, true);
assert.ok(Array.isArray(simpConst.steps));

const simpSym = call({ v: 1, op: "simplify", input: "2x + 3x - x" });
assert.equal(simpSym.ok, true, JSON.stringify(simpSym));
assert.equal(simpSym.result.text, "4 * x");
assert.equal(simpSym.result.verified, true);

const expanded = call({ v: 1, op: "expand", input: "(x + 1)^2" });
assert.equal(expanded.ok, true, JSON.stringify(expanded));
assert.equal(expanded.result.op, "expand");
assert.match(expanded.result.text, /x\^2/);
assert.equal(expanded.result.verified, true);

const factored = call({ v: 1, op: "factor", input: "x^2 - 9" });
assert.equal(factored.ok, true, JSON.stringify(factored));
assert.equal(factored.result.op, "factor");
assert.equal(factored.result.verified, true);

const solvedLinear = call({ v: 1, op: "solve", input: "2x + 3 = 7" });
assert.equal(solvedLinear.ok, true, JSON.stringify(solvedLinear));
assert.equal(solvedLinear.result.op, "solve");
assert.equal(solvedLinear.result.text, "x = 2");
assert.deepEqual(solvedLinear.result.numeric, [2]);
assert.equal(solvedLinear.result.verified, true);

const solvedQuad = call({ v: 1, op: "solve", input: "x^2 - 5x + 6 = 0" });
assert.equal(solvedQuad.ok, true, JSON.stringify(solvedQuad));
assert.equal(solvedQuad.result.verified, true);
assert.ok(solvedQuad.result.numeric.some((n) => Math.abs(n - 2) < 1e-6));
assert.ok(solvedQuad.result.numeric.some((n) => Math.abs(n - 3) < 1e-6));

const solvedTrans = call({ v: 1, op: "solve", input: "cos(x) = x" });
assert.equal(solvedTrans.ok, true, JSON.stringify(solvedTrans));
assert.equal(solvedTrans.result.verified, true);
assert.ok(solvedTrans.result.numeric.some((n) => Math.abs(n - 0.739085) < 1e-3));

const sysComma = call({ v: 1, op: "system", input: "x + y = 3, x - y = 1" });
assert.equal(sysComma.ok, true, JSON.stringify(sysComma));
assert.equal(sysComma.result.op, "system");
assert.deepEqual(sysComma.result.numeric, [2, 1]);
assert.equal(sysComma.result.verified, true);

const sysSemi = call({ v: 1, op: "system", input: "2x + y = 5; x - y = 1" });
assert.equal(sysSemi.ok, true, JSON.stringify(sysSemi));
assert.equal(sysSemi.result.op, "system");
assert.deepEqual(sysSemi.result.numeric, [2, 1]);
assert.equal(sysSemi.result.verified, true);

const ineqLin = call({ v: 1, op: "inequality", input: "2x + 3 < 7" });
assert.equal(ineqLin.ok, true, JSON.stringify(ineqLin));
assert.equal(ineqLin.result.op, "inequality");
assert.equal(ineqLin.result.intervals.length, 1);
assert.equal(ineqLin.result.intervals[0].lower, "-inf");
assert.equal(ineqLin.result.intervals[0].upper, "2");
assert.equal(ineqLin.result.intervals[0].upper_closed, false);
assert.equal(ineqLin.result.verified, true);

const ineqQuad = call({ v: 1, op: "inequality", input: "x^2 - 4 > 0" });
assert.equal(ineqQuad.ok, true, JSON.stringify(ineqQuad));
assert.equal(ineqQuad.result.intervals.length, 2);
assert.equal(ineqQuad.result.verified, true);

const autoEq = call({ v: 1, op: "auto", input: "3x - 9 = 0" });
assert.equal(autoEq.ok, true, JSON.stringify(autoEq));
assert.equal(autoEq.result.op, "solve");
assert.deepEqual(autoEq.result.numeric, [3]);
assert.equal(autoEq.result.verified, true);

const autoSys = call({ v: 1, op: "auto", input: "x + y = 5; x - y = 1" });
assert.equal(autoSys.ok, true, JSON.stringify(autoSys));
assert.equal(autoSys.result.op, "system");
assert.equal(autoSys.result.verified, true);

const autoIneq = call({ v: 1, op: "auto", input: "x^2 - 4 <= 0" });
assert.equal(autoIneq.ok, true, JSON.stringify(autoIneq));
assert.equal(autoIneq.result.op, "inequality");
assert.equal(autoIneq.result.intervals.length, 1);
assert.equal(autoIneq.result.verified, true);

const autoExpr = call({ v: 1, op: "auto", input: "4 + 5 * 2" });
assert.equal(autoExpr.ok, true, JSON.stringify(autoExpr));
assert.equal(autoExpr.result.op, "simplify");
assert.equal(autoExpr.result.text, "14");
assert.equal(autoExpr.result.verified, true);

const autoEmpty = call({ v: 1, op: "auto", input: "   " });
assert.equal(autoEmpty.ok, false);
assert.equal(autoEmpty.error.code, "INVALID_REQUEST");


// QT-079: exercise diff, integrate, definite_integral, limit, series, tangent, critical_points, ode, and calculus auto end-to-end in WASM.
const calcDiff = call({ v: 1, op: "diff", input: "d/dx(x^3 + 2*x)" });
assert.equal(calcDiff.ok, true, JSON.stringify(calcDiff));
assert.equal(calcDiff.result.op, "diff");
assert.equal(calcDiff.result.text, "3 * x^2 + 2");
assert.equal(calcDiff.result.verified, true);
assert.ok(Array.isArray(calcDiff.steps));

const calcDiff2 = call({ v: 1, op: "diff", input: "d^2/dx^2(x^4)" });
assert.equal(calcDiff2.ok, true, JSON.stringify(calcDiff2));
assert.equal(calcDiff2.result.text, "12 * x^2");

const calcDiffImp = call({ v: 1, op: "diff", input: "x^2 + y^2 = 1" });
assert.equal(calcDiffImp.ok, true, JSON.stringify(calcDiffImp));
assert.equal(calcDiffImp.result.op, "diff");
assert.equal(calcDiffImp.result.verified, true);

const calcInt = call({ v: 1, op: "integrate", input: "int(sin(x) dx)" });
assert.equal(calcInt.ok, true, JSON.stringify(calcInt));
assert.equal(calcInt.result.op, "integrate");
assert.equal(calcInt.result.text, "-cos(x) + C");
assert.equal(calcInt.result.verified, true);

const calcDef = call({ v: 1, op: "definite_integral", input: "int(x^2, x, 0, 3)" });
assert.equal(calcDef.ok, true, JSON.stringify(calcDef));
assert.equal(calcDef.result.op, "definite_integral");
assert.ok(Math.abs(calcDef.result.numeric[0] - 9) < 1e-6);
assert.equal(calcDef.result.verified, true);

const calcDefSub = call({ v: 1, op: "definite_integral", input: "int_0^3(x^2 dx)" });
assert.equal(calcDefSub.ok, true, JSON.stringify(calcDefSub));
assert.ok(Math.abs(calcDefSub.result.numeric[0] - 9) < 1e-6);

const calcLim = call({ v: 1, op: "limit", input: "lim(sin(x)/x, x -> 0)" });
assert.equal(calcLim.ok, true, JSON.stringify(calcLim));
assert.equal(calcLim.result.op, "limit");
assert.ok(Math.abs(calcLim.result.numeric[0] - 1) < 1e-6);
assert.equal(calcLim.result.verified, true);

const calcLimOneSide = call({ v: 1, op: "limit", input: "lim(1/x, x -> 0+)" });
assert.equal(calcLimOneSide.ok, true, JSON.stringify(calcLimOneSide));
assert.equal(calcLimOneSide.result.text, "+inf");

const calcSeries = call({ v: 1, op: "series", input: "taylor(exp(x), x, 0, 3)" });
assert.equal(calcSeries.ok, true, JSON.stringify(calcSeries));
assert.equal(calcSeries.result.op, "series");
assert.match(calcSeries.result.text, /1 \+ x/);
assert.equal(calcSeries.result.verified, true);

const calcTan = call({ v: 1, op: "tangent", input: "tangent(x^2, x = 2)" });
assert.equal(calcTan.ok, true, JSON.stringify(calcTan));
assert.equal(calcTan.result.op, "tangent");
assert.equal(calcTan.result.text, "y = 4*x - 4");
assert.deepEqual(calcTan.result.numeric, [2, 4, 4]);

const calcTanImp = call({ v: 1, op: "tangent", input: "tangent(x^2 + y^2 = 25, (3, 4))" });
assert.equal(calcTanImp.ok, true, JSON.stringify(calcTanImp));
assert.ok(Math.abs(calcTanImp.result.numeric[2] + 0.75) < 1e-6);

const calcCrit = call({ v: 1, op: "critical_points", input: "critical_points(x^3 - 3*x, x)" });
assert.equal(calcCrit.ok, true, JSON.stringify(calcCrit));
assert.equal(calcCrit.result.op, "critical_points");
assert.equal(calcCrit.result.numeric.length, 2);
assert.ok(Math.abs(calcCrit.result.numeric[0] + 1) < 1e-5);
assert.ok(Math.abs(calcCrit.result.numeric[1] - 1) < 1e-5);

const calcOde = call({ v: 1, op: "ode", input: "y' = y, y(0) = 1" });
assert.equal(calcOde.ok, true, JSON.stringify(calcOde));
assert.equal(calcOde.result.op, "ode");
assert.equal(calcOde.result.text, "y = e^x");
assert.equal(calcOde.result.verified, true);

const autoDiff = call({ v: 1, op: "auto", input: "d/dx(x^3)" });
assert.equal(autoDiff.ok, true, JSON.stringify(autoDiff));
assert.equal(autoDiff.result.op, "diff");
assert.equal(autoDiff.result.text, "3 * x^2");

const autoInt = call({ v: 1, op: "auto", input: "int(x^2, x)" });
assert.equal(autoInt.ok, true, JSON.stringify(autoInt));
assert.equal(autoInt.result.op, "integrate");

const autoDef = call({ v: 1, op: "auto", input: "int(x^2, x, 0, 3)" });
assert.equal(autoDef.ok, true, JSON.stringify(autoDef));
assert.equal(autoDef.result.op, "definite_integral");
assert.ok(Math.abs(autoDef.result.numeric[0] - 9) < 1e-6);

const autoLim = call({ v: 1, op: "auto", input: "lim(sin(x)/x, x -> 0)" });
assert.equal(autoLim.ok, true, JSON.stringify(autoLim));
assert.equal(autoLim.result.op, "limit");
assert.ok(Math.abs(autoLim.result.numeric[0] - 1) < 1e-6);

const autoSeries = call({ v: 1, op: "auto", input: "taylor(exp(x), x, 0, 3)" });
assert.equal(autoSeries.ok, true, JSON.stringify(autoSeries));
assert.equal(autoSeries.result.op, "series");

const autoOde = call({ v: 1, op: "auto", input: "y' = 2*x" });
assert.equal(autoOde.ok, true, JSON.stringify(autoOde));
assert.equal(autoOde.result.op, "ode");

console.log(
  `WASM engine API smoke: protocol 1, parse/format/version, INVALID_JSON on malformed input, ` +
    `${bytes.length} raw (budget ${MAX_RAW_BYTES}) / ${gzipped} gzip bytes (budget ${MAX_GZIP_BYTES}), zero host imports`,
);
