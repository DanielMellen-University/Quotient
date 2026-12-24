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

const module = new WebAssembly.Module(bytes);
assert.deepEqual(
  WebAssembly.Module.imports(module),
  [],
  "engine must not import WASI or a host function",
);
const exported = new Set(WebAssembly.Module.exports(module).map((entry) => entry.name));
for (const name of ["memory", "blood_alloc", "blood_free", "quotient_version", "quotient_call"]) {
  assert.ok(exported.has(name), `missing WASM export ${name}`);
}

const engine = new WebAssembly.Instance(module, {}).exports;
if (engine.__wasm_call_ctors) engine.__wasm_call_ctors();
assert.equal(engine.quotient_version(), 1, "protocol version must be 1");

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function callRaw(requestBytes) {
  const requestPtr = engine.blood_alloc(requestBytes.length, 1) >>> 0;
  assert.notEqual(requestPtr, 0, "blood_alloc failed for the request buffer");
  try {
    new Uint8Array(engine.memory.buffer).set(requestBytes, requestPtr);
    const packed = engine.quotient_call(requestPtr, requestBytes.length);
    assert.equal(typeof packed, "bigint", "quotient_call must return a u64 BigInt");
    const responsePtr = Number(packed >> 32n);
    const responseLength = Number(packed & 0xffffffffn);
    assert.notEqual(responsePtr, 0, "quotient_call could not allocate the response");
    try {
      // Rebuild the view after the call: allocation may have grown memory.
      const response = new Uint8Array(engine.memory.buffer).slice(
        responsePtr,
        responsePtr + responseLength,
      );
      return JSON.parse(decoder.decode(response));
    } finally {
      engine.blood_free(responsePtr, responseLength);
    }
  } finally {
    engine.blood_free(requestPtr, requestBytes.length);
  }
}

function call(request) {
  return callRaw(encoder.encode(JSON.stringify(request)));
}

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
const memoryBefore = engine.memory.buffer.byteLength;
for (let index = 0; index < 200; index += 1) {
  const response = call({ v: 1, op: "parse", input: `x^${index % 40} + ${index}` });
  assert.equal(response.ok, true, JSON.stringify(response));
}
assert.ok(
  engine.memory.buffer.byteLength <= memoryBefore + 1_048_576,
  "repeated calls grew WASM memory by more than 1 MiB",
);

console.log(
  `WASM engine API smoke: protocol 1, parse/format/version, INVALID_JSON on malformed input, ` +
    `${bytes.length} raw / ${gzipped} gzip bytes (budget 120000), zero host imports`,
);
