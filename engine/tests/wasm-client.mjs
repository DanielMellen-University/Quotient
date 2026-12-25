// Test-only client for the shipped WASM ABI; never compiled into the engine.
import assert from "node:assert/strict";

export function openEngine(bytes) {
  const module = new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module), [], "engine must have no host imports");
  const names = new Set(WebAssembly.Module.exports(module).map(({ name }) => name));
  for (const name of ["memory", "blood_alloc", "blood_free", "quotient_version", "quotient_call"]) {
    assert.ok(names.has(name), `missing WASM export ${name}`);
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
      const responsePtr = Number(BigInt.asUintN(64, packed) >> 32n);
      const responseLength = Number(packed & 0xffffffffn);
      assert.notEqual(responsePtr, 0, "quotient_call could not allocate the response");
      try {
        // A WASM call can grow memory, so acquire the view after the call.
        const view = new Uint8Array(engine.memory.buffer, responsePtr, responseLength);
        return JSON.parse(decoder.decode(view));
      } finally {
        engine.blood_free(responsePtr, responseLength);
      }
    } finally {
      engine.blood_free(requestPtr, requestBytes.length);
    }
  }

  return { callRaw, call: (request) => callRaw(encoder.encode(JSON.stringify(request))),
    memoryBytes: () => engine.memory.buffer.byteLength };
}
