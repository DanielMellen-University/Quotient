import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readGoldens, runGoldens } from "./golden.mjs";
import { openEngine } from "./wasm-client.mjs";

if (process.argv.length !== 3) {
  throw new Error("usage: node engine/tests/run-goldens.mjs QUOTIENT_ENGINE.WASM");
}
const { call } = openEngine(readFileSync(process.argv[2]));
const directory = fileURLToPath(new URL("./goldens/", import.meta.url));
const cases = readGoldens(directory);
const graphCases = cases.filter(({ label, op }) => label.startsWith("classify.json#") && op === "classify");
if (graphCases.length < 20) throw new Error("classification golden coverage below 20 cases");
const count = runGoldens(call, cases);
console.log(`Quotient goldens: ${count} passed (actual quotient_call)`);
console.log(`Quotient classify.json: ${graphCases.length} passed (actual quotient_call)`);
