import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBudgets } from "../scripts/size-budget.mjs";
import { PACKS, SHIPPED } from "../ui/web/app/pack-loader.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");
const tick = String.fromCharCode(96);
const names = {
  "Core": "core",
  "Algebra": "algebra",
  "Calculus": "calculus",
  "Linear algebra": "linalg",
  "Rewrite": "rewrite",
  "Discrete and stats": "discrete",
  "Graph 2D analysis": "graph2d",
  "Graph 3D meshing": "graph3d",
};

function section(doc, start, end) {
  const a = doc.indexOf(start);
  const b = doc.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, "docs/V2_ARCHITECTURE.md is missing " + start);
  return doc.slice(a, b);
}

function number(text) {
  assert.match(text, /^(?:\d+|\d{1,3}(?:,\d{3})+)$/, "invalid documented size " + text);
  return Number(text.replaceAll(",", ""));
}

function documented(doc) {
  const text = section(doc, "## 10. Tiered size budgets", "## 11.");
  const rows = text.split("\n").filter((l) => l.startsWith("|")).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
  const result = { packs: {}, standalone: null, download: {} };
  const put = (object, key, value) => {
    assert.ok(!Object.hasOwn(object, key), "docs/V2_ARCHITECTURE.md repeats " + key);
    object[key] = value;
  };
  for (const row of rows) {
    if (Object.hasOwn(names, row[0])) {
      put(result.packs, names[row[0]], { raw: number(row[1]), gzip: number(row[2]) });
    } else if (row[0] === tick + "quotient_engine.wasm" + tick) {
      assert.equal(result.standalone, null, "docs/V2_ARCHITECTURE.md repeats the standalone budget");
      result.standalone = { file: "quotient_engine.wasm", raw: number(row[1]), gzip: number(row[2]) };
    } else if (row[0] === "First-paint ceiling for v2") {
      put(result.download, "first_paint", number(row[1]));
    } else if (row[0] === "Whole web bundle ceiling (unchanged)") {
      put(result.download, "web_bundle", number(row[1]));
    } else if (row.length === 4 && !["Pack"].includes(row[0]) && !row[0].startsWith("---")) {
      assert.fail("docs/V2_ARCHITECTURE.md lists an unknown pack: " + row[0]);
    }
  }
  return result;
}

function assertAgreement(doc, budgets) {
  const packs = Object.fromEntries(
    [...Object.entries(budgets.packs), ...Object.entries(budgets.planned_packs)]
      .map(([id, b]) => [id, { raw: b.raw, gzip: b.gzip }]));
  assert.deepEqual(documented(doc), {
    packs,
    standalone: budgets.standalone,
    download: {
      first_paint: budgets.download.first_paint.gzip,
      web_bundle: budgets.download.web_bundle.gzip,
    },
  }, "docs/V2_ARCHITECTURE.md section 10 differs from packs/budgets.json");
}

test("architecture document and budget file list the same ceilings", () => {
  assertAgreement(read("docs/V2_ARCHITECTURE.md"), loadBudgets());
});

test("drift check detects a changed documented or configured ceiling", () => {
  const doc = read("docs/V2_ARCHITECTURE.md");
  const budgets = loadBudgets();
  budgets.packs.core.raw += 1;
  assert.throws(() => assertAgreement(doc, budgets), /differs from packs/);
  const changed = doc.replace("| First-paint ceiling for v2 |", "| First-paint ceiling removed |");
  assert.notEqual(changed, doc);
  assert.throws(() => assertAgreement(changed, loadBudgets()), /differs from packs/);
});

test("budget entries match the pack loader and pack directories", () => {
  const budgets = loadBudgets();
  assert.deepEqual(Object.keys(budgets.packs).sort(), [...SHIPPED].sort());
  const all = { ...budgets.packs, ...budgets.planned_packs };
  assert.deepEqual(Object.keys(all).sort(), Object.keys(PACKS).sort());
  for (const [id, entry] of Object.entries(all)) assert.equal(entry.file, PACKS[id].file, id);
  const dirs = readdirSync(join(root, "packs"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.deepEqual(dirs.sort(), Object.keys(budgets.packs).sort());
});

test("size check scripts do not carry their own ceiling values", () => {
  const budgets = loadBudgets();
  const values = new Set();
  for (const b of [...Object.values(budgets.packs), ...Object.values(budgets.planned_packs), budgets.standalone]) {
    values.add(b.raw);
    values.add(b.gzip);
  }
  values.add(budgets.download.first_paint.gzip);
  values.add(budgets.download.web_bundle.gzip);
  // Also catch the ceilings in force when the checks were unified.
  for (const v of [450, 170, 600, 230, 175, 955, 345]) values.add(v * 1000);
  values.add(4 * 1024 * 1024);

  const consumers = [
    "scripts/size-budget.mjs", "scripts/size-report.mjs", "scripts/first-paint.mjs",
    "scripts/web-size.mjs", "scripts/build-ui-web.sh",
    "scripts/check-core-pack.mjs", "scripts/check-algebra-pack.mjs",
    "scripts/check-calculus-pack.mjs", "scripts/check-graph2d-pack.mjs",
    "scripts/check-engine-api-wasm.mjs", "scripts/check-wasm-memory-audit.mjs",
  ];
  for (const file of consumers) {
    const text = read(file);
    for (const m of text.matchAll(/\b\d[\d_,]*\d\b/g)) {
      const value = Number(m[0].replace(/[_,]/g, ""));
      assert.ok(!values.has(value), file + " contains its own size ceiling " + m[0]);
    }
  }
});
