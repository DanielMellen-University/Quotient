// Exercise the quotient_engine.wasm JSON ABI end to end with no host imports.
//
// Usage: node scripts/check-engine-api-wasm.mjs QUOTIENT_ENGINE.WASM
//
// The host allocates each request with blood_alloc, calls quotient_call,
// converts the packed u64 BigInt return with Number(), reads the response,
// and frees both buffers with blood_free. Malformed JSON must come back as
// an INVALID_JSON error envelope, never a trap. The gzipped module must
// stay at or below the 120,000 byte budget (docs/ENGINE_API.md).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { openEngine } from "../engine/tests/wasm-client.mjs";

const path = process.argv[2];
if (!path || process.argv.length !== 3) {
  throw new Error("usage: node scripts/check-engine-api-wasm.mjs QUOTIENT_ENGINE.WASM");
}

const bytes = readFileSync(path);
const gzipped = gzipSync(bytes).length;
assert.ok(
  gzipped <= 120_000,
  `gzipped quotient_engine.wasm is ${gzipped} bytes, over the 120000 byte budget`,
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

const plotted = call({
  v: 1, op: "plot_explicit",
  input: { expressions: ["a*x", "x+a"], bindings: { a: 2 }, xMin: -1, xMax: 1 },
});
assert.equal(plotted.ok, true, JSON.stringify(plotted));
assert.equal(plotted.result.pointCount, 98);
assert.equal(plotted.result.segments.length, 2);
for (const [x, y] of plotted.result.segments[0]) assert.equal(y, 2 * x);
for (const [x, y] of plotted.result.segments[1]) assert.equal(y, x + 2);

const acrossPole = call({
  v: 1, op: "plot_explicit",
  input: { expressions: ["1/x"], xMin: -1, xMax: 1 },
});
assert.equal(acrossPole.ok, true, JSON.stringify(acrossPole));
assert.equal(acrossPole.result.segments.length, 2);
assert.ok(acrossPole.result.segments[0].every(([x, y]) => x < 0 && Number.isFinite(y)));
assert.ok(acrossPole.result.segments[1].every(([x, y]) => x > 0 && Number.isFinite(y)));

const expressions = Array.from({ length: 20 }, (_, i) => "x + " + i);
const many = call({
  v: 1, op: "plot_explicit",
  input: { expressions, xMin: -1, xMax: 1 },
});
assert.equal(many.ok, true, JSON.stringify(many));
assert.equal(many.result.pointCount, 980);
assert.equal(many.result.segments.length, 20);
for (let i = 0; i < expressions.length; i++) {
  for (const [x, y] of many.result.segments[i]) assert.equal(y, x + i);
}
const tooMany = call({
  v: 1, op: "plot_explicit",
  input: { expressions: [...expressions, "x"], xMin: -1, xMax: 1 },
});
assert.equal(tooMany.ok, false);
assert.equal(tooMany.error.code, "PLOT_EXPRESSION_LIMIT");

const malformed = callRaw(encoder.encode("{not json"));
assert.equal(malformed.ok, false);
assert.equal(malformed.error.code, "INVALID_JSON");

const invalidUtf8 = callRaw(Uint8Array.from([123, 255, 125]));
assert.equal(invalidUtf8.ok, false);
assert.equal(invalidUtf8.error.code, "INVALID_JSON");

const unsupported = call({ v: 2, op: "version", input: "" });
assert.equal(unsupported.ok, false);
assert.equal(unsupported.error.code, "UNSUPPORTED_VERSION");

const unknown = call({ v: 1, op: "solve", input: "x" });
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

console.log(
  `WASM engine API smoke: protocol 1, parse/format/version, INVALID_JSON on malformed input, ` +
    `${bytes.length} raw / ${gzipped} gzip bytes (budget 120000), zero host imports`,
);
