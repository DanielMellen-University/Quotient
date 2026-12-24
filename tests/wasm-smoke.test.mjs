import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const smoke = fileURLToPath(new URL("../scripts/check-wasm.mjs", import.meta.url));
const header = [0, 97, 115, 109, 1, 0, 0, 0];

function run(bytes) {
  const dir = mkdtempSync(join(tmpdir(), "quotient-wasm-negative-"));
  try {
    const file = join(dir, "fixture.wasm");
    writeFileSync(file, Uint8Array.from(bytes));
    return spawnSync(process.execPath, [smoke, file], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("WASM smoke refuses an otherwise valid module with a host import", () => {
  const fixture = [
    ...header,
    1, 4, 1, 0x60, 0, 0, // one () -> () function type
    2, 9, 1, 3, 101, 110, 118, 1, 102, 0, 0, // one function import: env.f
  ];
  const module = new WebAssembly.Module(Uint8Array.from(fixture));
  assert.deepEqual(WebAssembly.Module.imports(module), [{ module: "env", name: "f", kind: "function" }]);
  const result = run(fixture);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /must not import WASI or a host function/);
});

test("WASM smoke refuses invalid bytes", () => {
  const result = run([1, 2, 3, 4]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /WebAssembly\.Module/);
});
