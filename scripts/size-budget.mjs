// Shared size budgets and gates (docs/V2_ARCHITECTURE.md sections 10 and 21).
// packs/budgets.json is the only place the ceiling values are set for scripts.
import assert from "node:assert/strict";
import { readFileSync, statSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

export const BUDGET_PATH = fileURLToPath(new URL("../packs/budgets.json", import.meta.url));

const TOP_KEYS = ["_comment", "gzip_method", "web_gzip_method", "packs", "planned_packs", "standalone", "download"];
const REQUIRED_PACKS = ["core", "algebra", "calculus", "graph2d"];

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function rejectDuplicateKeys(text, bad) {
  // JSON.parse keeps the last of two duplicate keys, which could hide a cap.
  const stack = [];
  const tokens = /"(?:[^"\\]|\\.)*"|[{}\[\]]/g;
  let match;
  while ((match = tokens.exec(text)) !== null) {
    const token = match[0];
    if (token === "{") stack.push(new Set());
    else if (token === "[") stack.push(null);
    else if (token === "}" || token === "]") stack.pop();
    else {
      const rest = text.slice(tokens.lastIndex);
      const top = stack[stack.length - 1];
      if (top && /^\s*:/.test(rest)) {
        const key = JSON.parse(token);
        if (top.has(key)) bad("duplicate key " + key);
        top.add(key);
      }
    }
  }
}

export function parseBudgets(text, source = "packs/budgets.json") {
  const bad = (why) => { throw new Error("Malformed budget file " + source + ": " + why); };
  let data;
  try { data = JSON.parse(text); } catch (error) { bad("invalid JSON (" + error.message + ")"); }
  if (!isObject(data)) bad("expected a JSON object");
  rejectDuplicateKeys(text, bad);
  for (const key of Object.keys(data)) {
    if (!TOP_KEYS.includes(key)) bad("unknown key " + key);
  }
  if (data.gzip_method !== "node zlib.gzipSync") bad("gzip_method must be node zlib.gzipSync");
  if (data.web_gzip_method !== "gzip -c") bad("web_gzip_method must be gzip -c");

  const limit = (value, name) => {
    if (!Number.isSafeInteger(value) || value <= 0) bad(name + " must be a positive integer");
  };
  const keys = (value, allowed, name) => {
    if (!isObject(value)) bad(name + " must be an object");
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) bad(name + " has unknown key " + key);
    }
  };
  const files = new Set();
  const binary = (value, name) => {
    keys(value, ["file", "raw", "gzip"], name);
    if (typeof value.file !== "string" || !/^[A-Za-z0-9_-]+\.wasm$/.test(value.file)) bad(name + ".file must be a .wasm file name");
    if (files.has(value.file)) bad("duplicate file " + value.file);
    files.add(value.file);
    limit(value.raw, name + ".raw");
    limit(value.gzip, name + ".gzip");
  };

  for (const group of ["packs", "planned_packs"]) {
    if (!isObject(data[group])) bad(group + " must be an object");
    for (const [id, value] of Object.entries(data[group])) {
      if (!/^[a-z][a-z0-9_]*$/.test(id) || id === "standalone") bad("invalid pack id " + id);
      if (group === "planned_packs" && Object.hasOwn(data.packs, id)) bad("pack " + id + " is both built and planned");
      binary(value, group + "." + id);
    }
  }
  for (const id of REQUIRED_PACKS) {
    if (!Object.hasOwn(data.packs, id)) bad("missing pack " + id);
  }
  binary(data.standalone, "standalone");

  keys(data.download, ["first_paint", "web_bundle"], "download");
  keys(data.download.first_paint, ["gzip", "packs"], "download.first_paint");
  keys(data.download.web_bundle, ["gzip"], "download.web_bundle");
  limit(data.download.first_paint.gzip, "download.first_paint.gzip");
  limit(data.download.web_bundle.gzip, "download.web_bundle.gzip");
  const initial = data.download.first_paint.packs;
  if (!Array.isArray(initial) || initial.length === 0) bad("download.first_paint.packs must be a non-empty array");
  if (new Set(initial).size !== initial.length) bad("download.first_paint.packs has duplicates");
  for (const id of initial) {
    if (typeof id !== "string" || !Object.hasOwn(data.packs, id)) bad("download.first_paint names unknown or unbuilt pack " + id);
  }
  return data;
}

export function loadBudgets(path = BUDGET_PATH) {
  let text;
  try { text = readFileSync(path, "utf8"); } catch (error) {
    throw new Error("Cannot read budget file " + path + ": " + error.message);
  }
  return parseBudgets(text, String(path));
}

export function budgetFor(budgets, id) {
  if (id === "standalone") return budgets.standalone;
  if (typeof id === "string" && Object.hasOwn(budgets.packs, id)) return budgets.packs[id];
  if (typeof id === "string" && Object.hasOwn(budgets.planned_packs, id)) {
    throw new Error("Unknown pack " + id + ": it is planned and has no build yet");
  }
  throw new Error("Unknown pack " + id);
}

export function readArtifact(path, id) {
  let info;
  try {
    info = statSync(path);
  } catch (error) {
    throw new Error("Missing " + labelFor(id) + ": " + path + " (" + error.code + ")");
  }
  if (!info.isFile()) throw new Error("Missing " + labelFor(id) + ": " + path + " is not a file");
  const bytes = readFileSync(path);
  if (bytes.length === 0) throw new Error("Empty " + labelFor(id) + ": " + path);
  return bytes;
}

function labelFor(id) {
  if (id === "standalone") return "standalone engine";
  return id + " pack";
}

export function readBinary(budgets, id, path) {
  budgetFor(budgets, id);
  return readArtifact(path, id);
}

export function sizeErrors(name, sizes, budget) {
  const errors = [];
  for (const kind of ["raw", "gzip"]) {
    if (budget[kind] === undefined) continue;
    const size = sizes[kind];
    if (!Number.isSafeInteger(size) || size < 0) {
      errors.push(name + " has an invalid " + kind + " size: " + size);
    } else if (size > budget[kind]) {
      errors.push(name + " is " + (size - budget[kind]) + " " + kind + " bytes over budget (" +
        size + " bytes, ceiling " + budget[kind] + ")");
    }
  }
  return errors;
}

export function measureBinary(budgets, id, bytes) {
  const budget = budgetFor(budgets, id);
  const raw = bytes.length;
  const gzip = gzipSync(bytes).length;
  return {
    id, file: budget.file, raw, gzip,
    rawBudget: budget.raw, gzipBudget: budget.gzip,
    errors: sizeErrors(labelFor(id), { raw, gzip }, budget),
  };
}

export function checkBinary(budgets, id, bytes) {
  const result = measureBinary(budgets, id, bytes);
  console.log(labelFor(id) + " " + result.file + ": " + result.raw + " raw / " + result.gzip +
    " gzip bytes (budget " + result.rawBudget + " raw / " + result.gzipBudget + " gzip, node zlib.gzipSync)");
  assert.ok(result.errors.length === 0, result.errors.join("\n"));
  return result;
}
