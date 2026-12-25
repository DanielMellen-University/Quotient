// Load case arrays in stable file order and compare complete protocol envelopes.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

function plainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

function validateExpected(expected, label) {
  assert.ok(plainObject(expected), `${label}: expected must be an envelope object`);
  assert.deepEqual(Object.keys(expected).sort(), ["error", "ok", "result", "steps", "v"],
    `${label}: expected must contain the complete v1 envelope`);
  assert.equal(expected.v, 1, `${label}: expected envelope must use v1`);
  assert.equal(typeof expected.ok, "boolean", `${label}: expected.ok must be boolean`);
  assert.ok(Array.isArray(expected.steps), `${label}: expected.steps must be an array`);
  if (expected.ok) {
    assert.ok(plainObject(expected.result) && expected.error === null,
      `${label}: a successful fixture needs a result object and null error`);
  } else {
    assert.ok(expected.result === null && plainObject(expected.error),
      `${label}: a rejected fixture needs null result and an error object`);
  }
}

export function readGoldens(directory) {
  const files = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map(({ name }) => name).sort();
  assert.ok(files.length > 0, `no golden JSON files in ${directory}`);
  return files.flatMap((file) => {
    let cases;
    try {
      cases = JSON.parse(utf8.decode(readFileSync(join(directory, file))));
    } catch (error) {
      throw new Error(`${file}: cannot read fixture JSON: ${error.message}`, { cause: error });
    }
    assert.ok(Array.isArray(cases) && cases.length > 0, `${file}: expected a nonempty array`);
    return cases.map((test, index) => {
      const label = `${file}#${index + 1}`;
      assert.ok(plainObject(test), `${label}: expected an object`);
      assert.deepEqual(Object.keys(test).sort(), ["expected", "input", "op"],
        `${label}: required fixture keys are input, op, expected`);
      if (test.op === "plot_explicit") {
        assert.ok(plainObject(test.input), `${label}: plot input must be an object`);
      } else {
        assert.equal(typeof test.input, "string", `${label}: input must be a string`);
      }
      assert.ok(typeof test.op === "string" && test.op.length > 0,
        `${label}: op must be a nonempty string`);
      validateExpected(test.expected, label);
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
