import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readGoldens, runGoldens } from "./golden.mjs";
import { openEngine } from "./wasm-client.mjs";

if (process.argv.length !== 3) {
  throw new Error("usage: node engine/tests/run-goldens.mjs QUOTIENT_ENGINE.WASM");
}
const { call } = openEngine(readFileSync(process.argv[2]));
const directory = fileURLToPath(new URL("./goldens/", import.meta.url));
console.log(`Quotient goldens: ${runGoldens(call, readGoldens(directory))} passed (actual quotient_call)`);
