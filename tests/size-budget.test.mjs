// QT-124: tests for the shared size gates. Uses only local temporary files.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { BUDGET_PATH, loadBudgets, measureBinary, budgetFor } from "../scripts/size-budget.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const script = join(root, "scripts/size-report.mjs");

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "quotient-size-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const budgets = loadBudgets();
  const engine = join(dir, "engine");
  const web = join(dir, "web");
  mkdirSync(engine);
  mkdirSync(join(web, "packs"), { recursive: true });
  const budgetPath = join(dir, "budgets.json");
  const bytes = Buffer.from("quotient size gate fixture ".repeat(8));

  const save = () => writeFileSync(budgetPath, JSON.stringify(budgets));
  save();
  for (const pack of Object.values(budgets.packs)) {
    writeFileSync(join(engine, pack.file), bytes);
    writeFileSync(join(web, "packs", pack.file), bytes);
  }
  writeFileSync(join(engine, budgets.standalone.file), bytes);
  const webFile = (name, text) => writeFileSync(join(web, name), text);
  webFile("index.html", '<!doctype html><link rel="icon" href="data:image/svg+xml,abc"><link rel="stylesheet" href="app.css"><script type="module" src="app.js"><\/script>');
  webFile("app.css", "body { color: black; }");
  webFile("app.js", "import { loadEngine } from './engine.js'\nimport {\n  value,\n} from './shared.js'\nasync function boot() {\n  engine = await loadEngine()\n  await packs.load('core')\n}\n");
  webFile("engine.js", "export async function loadEngine(url = 'surface.wasm') {\n  return fetch(url)\n}\n");
  webFile("shared.js", "export { other } from './cycle.js'\n");
  webFile("cycle.js", "import { value } from './shared.js'\n");
  webFile("lazy.js", "export const lazy = true\n");
  webFile("surface.wasm", "surface runtime");

  const run = (...args) => {
    const result = spawnSync(process.execPath, [script, "--budget", budgetPath, ...args], { encoding: "utf8" });
    if (result.error) throw result.error;
    return { code: result.status, out: result.stdout, err: result.stderr, all: result.stdout + result.stderr };
  };
  const pack = (id = "core", path = join(engine, budgetFor(budgets, id).file)) => run("--pack", id, path);
  return { dir, budgets, engine, web, budgetPath, bytes, save, run, pack, webFile };
}

test("accepts every binary exactly at its raw and gzip caps", (t) => {
  const f = fixture(t);
  const gzip = gzipSync(f.bytes).length;
  for (const id of [...Object.keys(f.budgets.packs), "standalone"]) {
    const budget = budgetFor(f.budgets, id);
    budget.raw = f.bytes.length;
    budget.gzip = gzip;
  }
  f.save();
  const result = f.run("--engine", f.engine);
  assert.equal(result.code, 0, result.all);
  for (const id of [...Object.keys(f.budgets.packs), "standalone"]) assert.match(result.out, new RegExp("^  " + id + " ", "m"));
  assert.match(result.out, /0 headroom/);
});

test("fails when a pack is over its raw cap and names the overage", (t) => {
  const f = fixture(t);
  f.budgets.packs.algebra.raw = f.bytes.length - 7;
  f.save();
  const result = f.pack("algebra");
  assert.equal(result.code, 1, result.all);
  assert.match(result.err, /algebra pack is 7 raw bytes over budget/);
  assert.doesNotMatch(result.err, /gzip bytes over budget/);
  assert.equal(f.run("--engine", f.engine).code, 1);
});

test("fails when a pack is over its gzip cap and names the overage", (t) => {
  const f = fixture(t);
  f.budgets.packs.graph2d.gzip = gzipSync(f.bytes).length - 3;
  f.save();
  const result = f.pack("graph2d");
  assert.equal(result.code, 1, result.all);
  assert.match(result.err, /graph2d pack is 3 gzip bytes over budget/);
  assert.doesNotMatch(result.err, /raw bytes over budget/);
});

test("keeps enforcing the standalone engine caps", (t) => {
  const f = fixture(t);
  f.budgets.standalone.raw = f.bytes.length - 1;
  f.budgets.standalone.gzip = gzipSync(f.bytes).length - 2;
  f.save();
  const result = f.run("--engine", f.engine);
  assert.equal(result.code, 1, result.all);
  assert.match(result.err, /standalone engine is 1 raw bytes over budget/);
  assert.match(result.err, /standalone engine is 2 gzip bytes over budget/);
});

test("fails on a missing or empty pack", (t) => {
  const f = fixture(t);
  const path = join(f.engine, f.budgets.packs.calculus.file);
  unlinkSync(path);
  let result = f.run("--engine", f.engine);
  assert.equal(result.code, 1, result.all);
  assert.match(result.err, /Missing calculus pack/);
  assert.match(result.out, /core quotient_core\.wasm/);
  assert.equal(f.pack("calculus", path).code, 1);

  writeFileSync(path, "");
  result = f.pack("calculus", path);
  assert.equal(result.code, 1, result.all);
  assert.match(result.err, /Empty calculus pack/);

  const shipped = join(f.web, "packs", f.budgets.packs.core.file);
  unlinkSync(shipped);
  result = f.run("--web", f.web, join(f.engine, f.budgets.standalone.file));
  assert.equal(result.code, 1, result.all);
  assert.match(result.err, /Missing core pack/);
});

test("fails on malformed budget files", (t) => {
  const f = fixture(t);
  const original = readFileSync(BUDGET_PATH, "utf8");
  const change = (fn) => {
    const data = JSON.parse(original);
    fn(data);
    return JSON.stringify(data);
  };
  const cases = [
    "{",
    "[]",
    "null",
    "{}",
    change((d) => { d.packs.core.raw = "450000"; }),
    change((d) => { d.packs.core.gzip = 0; }),
    change((d) => { d.packs.core.raw = -1; }),
    change((d) => { d.packs.core.raw = 1.5; }),
    change((d) => { delete d.packs.core.gzip; }),
    change((d) => { delete d.packs.algebra; }),
    change((d) => { delete d.standalone; }),
    change((d) => { delete d.download.first_paint; }),
    change((d) => { d.packs.core.gizp = 10; }),
    change((d) => { d.extra = {}; }),
    change((d) => { d.gzip_method = "other"; }),
    change((d) => { d.download.first_paint.packs = ["missing"]; }),
    original.replace('"raw": 450000', '"raw": 1, "raw": 450000'),
  ];
  for (const text of cases) {
    writeFileSync(f.budgetPath, text);
    const result = f.run("--pack", "core", join(f.engine, "quotient_core.wasm"));
    assert.equal(result.code, 1, text + "\n" + result.all);
    assert.match(result.err, /Malformed budget file/, text);
  }
  unlinkSync(f.budgetPath);
  const missing = f.run("--engine", f.engine);
  assert.equal(missing.code, 1);
  assert.match(missing.err, /Cannot read budget file/);
});

test("fails on unknown packs", (t) => {
  const f = fixture(t);
  for (const id of ["unknown", "discrete", "toString", "__proto__"]) {
    const result = f.run("--pack", id, join(f.engine, "quotient_core.wasm"));
    assert.equal(result.code, 1, result.all);
    assert.match(result.err, /Unknown pack/);
  }
  writeFileSync(join(f.web, "packs", "quotient_extra.wasm"), f.bytes);
  const result = f.run("--web", f.web, join(f.engine, "quotient_engine.wasm"));
  assert.equal(result.code, 1, result.all);
  assert.match(result.err, /Unknown pack file .*quotient_extra\.wasm/);

  assert.throws(() => measureBinary(f.budgets, "constructor", f.bytes), /Unknown pack/);
});

function gzipTotal(dir, files) {
  return files.reduce((sum, name) => sum + execFileSync("gzip", ["-c", "--", join(dir, name)]).length, 0);
}

const initialFiles = ["index.html", "app.css", "app.js", "engine.js", "shared.js", "cycle.js", "surface.wasm", "packs/quotient_core.wasm"];

test("reports each pack and counts only first-paint downloads", (t) => {
  const f = fixture(t);
  const standalone = join(f.engine, "quotient_engine.wasm");
  const first = gzipTotal(f.web, initialFiles);
  const whole = first + gzipTotal(f.web, ["lazy.js", "packs/quotient_algebra.wasm", "packs/quotient_calculus.wasm", "packs/quotient_graph2d.wasm", "packs/quotient_linalg.wasm", "packs/quotient_rewrite.wasm"]);
  f.budgets.download.first_paint.gzip = first;
  f.budgets.download.web_bundle.gzip = whole;
  f.save();

  let result = f.run("--web", f.web, standalone);
  assert.equal(result.code, 0, result.all);
  for (const id of [...Object.keys(f.budgets.packs), "standalone"]) assert.match(result.out, new RegExp("^  " + id + " ", "m"));
  assert.ok(result.out.includes("First-paint download: " + first + " gzip bytes"), result.out);
  assert.ok(result.out.includes("Web bundle: " + whole + " gzip bytes"), result.out);
  assert.doesNotMatch(result.out, /^  lazy\.js:/m);

  f.budgets.download.first_paint.gzip = first - 5;
  f.budgets.download.web_bundle.gzip = whole - 9;
  f.save();
  result = f.run("--web", f.web, standalone);
  assert.equal(result.code, 1, result.all);
  assert.match(result.err, /first-paint download is 5 gzip bytes over budget/);
  assert.match(result.err, /web bundle is 9 gzip bytes over budget/);
});

test("first paint follows changed page dependencies and rejects missing ones", (t) => {
  const f = fixture(t);
  const standalone = join(f.engine, "quotient_engine.wasm");
  f.webFile("cycle.js", "import './lazy.js'\nexport const other = 1\n");
  let result = f.run("--web", f.web, standalone);
  assert.equal(result.code, 0, result.all);
  assert.ok(result.out.includes("First-paint download: " + gzipTotal(f.web, [...initialFiles, "lazy.js"]) + " gzip bytes"), result.out);

  unlinkSync(join(f.web, "lazy.js"));
  result = f.run("--web", f.web, standalone);
  assert.equal(result.code, 1, result.all);
  assert.match(result.err, /Missing first-paint file lazy\.js/);

  f.webFile("cycle.js", "export const other = 1\n");
  const app = readFileSync(join(f.web, "app.js"), "utf8");
  f.webFile("app.js", app.replace("await packs.load('core')", "await packs.load('core')\n  await packs.load('algebra')"));
  result = f.run("--web", f.web, standalone);
  assert.equal(result.code, 1, result.all);
  assert.match(result.err, /First-paint packs differ/);
});
