// Instantiate the artifact without any host environment, then exercise its ABI.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const path = process.argv[2];
if (!path || process.argv.length !== 3) {
  throw new Error("usage: node scripts/check-wasm.mjs QUOTIENT.WASM");
}
const module = new WebAssembly.Module(readFileSync(path));
assert.deepEqual(WebAssembly.Module.imports(module), [], "engine must not import WASI or a host function");
const engine = new WebAssembly.Instance(module, {}).exports;
const expected = "0.1.0-dev";
const length = engine.quotient_engine_version_length();
assert.equal(length, expected.length, "unexpected WASM version length");
const bytes = Uint8Array.from({ length }, (_, index) => {
  const byte = engine.quotient_engine_version_byte(index);
  assert.ok(byte >= 0 && byte <= 255, "valid offset must return a byte");
  return byte;
});
assert.equal(new TextDecoder("utf-8", { fatal: true }).decode(bytes), expected);
assert.equal(engine.quotient_engine_version_byte(length), 256);
assert.equal(engine.quotient_engine_version_byte(-1), 256, "all-ones unsigned offset must be rejected");
console.log(`WASM engine smoke: ${expected}; zero host imports`);
