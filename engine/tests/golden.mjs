// Load case arrays in stable file order and compare complete protocol envelopes.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

function plainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function readGoldens(directory) {
  const files = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map(({ name }) => name).sort();
  assert.ok(files.length > 0, `no golden JSON files in ${directory}`);
  return files.flatMap((file) => {
    let cases;
    try {
      cases = JSON.parse(readFileSync(join(directory, file), "utf-8"));
    } catch (error) {
      throw new Error(`${file}: cannot read fixture JSON: ${error.message}`, { cause: error });
    }
    assert.ok(Array.isArray(cases) && cases.length > 0, `${file}: expected a nonempty array`);
    return cases.map((test, index) => {
      const label = `${file}#${index + 1}`;
      assert.ok(plainObject(test), `${label}: expected an object`);
      assert.deepEqual(Object.keys(test).sort(), ["expected", "input", "op"],
        `${label}: required fixture keys are input, op, expected`);
      assert.equal(typeof test.input, "string", `${label}: input must be a string`);
      assert.ok(typeof test.op === "string" && test.op.length > 0,
        `${label}: op must be a nonempty string`);
      assert.ok(plainObject(test.expected), `${label}: expected must be an envelope object`);
      return { label, ...test };
    });
  });
}

export function runGoldens(call, cases) {
  assert.ok(cases.length > 0, "golden suite has no cases");
  for (const { label, op, input, expected } of cases) {
    const context = `${label} ${op} ${JSON.stringify(input)}`;
    let actual;
    try {
      actual = call({ v: 1, op, input });
    } catch (error) {
      throw new Error(`${context}: engine call failed: ${error.message}`, { cause: error });
    }
    // Let strict assertion produce an actual/expected diff, with fixture context.
    try {
      assert.deepEqual(actual, expected);
    } catch (error) {
      throw new Error(`${context}:\n${error.message}`, { cause: error });
    }
  }
  return cases.length;
}
