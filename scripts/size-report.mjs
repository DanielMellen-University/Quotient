#!/usr/bin/env node
// QT-124: report and enforce the sizes of all built packs.
//
//   node scripts/size-report.mjs --engine ENGINE_DIR
//   node scripts/size-report.mjs --web WEB_DIR STANDALONE_WASM
//   node scripts/size-report.mjs --pack ID FILE
//
// The first two forms accept --budget FILE before the other arguments.
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBudgets, budgetFor, readBinary, measureBinary } from "./size-budget.mjs";
import { measureFirstPaint } from "./first-paint.mjs";
import { measureWebBundle } from "./web-size.mjs";

const USAGE = "usage: node scripts/size-report.mjs [--budget FILE] (--engine ENGINE_DIR | --web WEB_DIR STANDALONE_WASM | --pack ID FILE)";

export function collect(args) {
  const rest = [...args];
  let budgets;
  if (rest[0] === "--budget") {
    if (rest.length < 2) throw new Error(USAGE);
    budgets = loadBudgets(rest[1]);
    rest.splice(0, 2);
  } else {
    budgets = loadBudgets();
  }
  const [mode, ...values] = rest;
  const binaries = [];
  const errors = [];
  const measure = (id, path) => {
    try {
      const result = measureBinary(budgets, id, readBinary(budgets, id, path));
      binaries.push(result);
      errors.push(...result.errors);
    } catch (error) {
      errors.push(error.message);
    }
  };

  if (mode === "--pack" && values.length === 2) {
    budgetFor(budgets, values[0]);
    const result = measureBinary(budgets, values[0], readBinary(budgets, values[0], values[1]));
    binaries.push(result);
    errors.push(...result.errors);
    return { binaries, firstPaint: null, web: null, errors };
  }
  let dir, standalone;
  if (mode === "--engine" && values.length === 1) {
    dir = values[0];
    standalone = join(dir, budgets.standalone.file);
  } else if (mode === "--web" && values.length === 2) {
    dir = join(values[0], "packs");
    standalone = values[1];
  } else {
    throw new Error(USAGE);
  }

  for (const [id, pack] of Object.entries(budgets.packs)) measure(id, join(dir, pack.file));
  measure("standalone", standalone);

  // Every shipped WASM file needs a budget.
  const known = new Set(Object.values(budgets.packs).map((p) => p.file));
  if (mode === "--engine") known.add(budgets.standalone.file);
  try {
    for (const name of readdirSync(dir).sort()) {
      if (name.endsWith(".wasm") && !known.has(name)) errors.push("Unknown pack file " + join(dir, name) + " has no budget in packs/budgets.json");
    }
  } catch (error) {
    errors.push("Cannot read pack directory " + dir + ": " + error.message);
  }

  let firstPaint = null;
  let web = null;
  if (mode === "--web") {
    try {
      firstPaint = measureFirstPaint(values[0], budgets);
      errors.push(...firstPaint.errors);
    } catch (error) { errors.push(error.message); }
    try {
      web = measureWebBundle(values[0], budgets);
      errors.push(...web.errors);
    } catch (error) { errors.push(error.message); }
  }
  return { binaries, firstPaint, web, errors };
}

export function printReport(report, log = console.log) {
  log("Size report: packs and standalone engine (node zlib.gzipSync)");
  for (const b of report.binaries) {
    log("  " + b.id + " " + b.file + ": " + b.raw + " raw / " + b.rawBudget + " budget, " +
      (b.rawBudget - b.raw) + " headroom; " + b.gzip + " gzip / " + b.gzipBudget + " budget, " +
      (b.gzipBudget - b.gzip) + " headroom");
  }
  if (report.firstPaint) {
    const f = report.firstPaint;
    log("First-paint files (gzip -c per file):");
    for (const file of f.files) log("  " + file.path + ": " + file.gzip + " gzip");
    log("First-paint download: " + f.gzip + " gzip bytes (budget " + f.budget + ", headroom " +
      (f.budget - f.gzip) + ", gzip -c)");
  }
  if (report.web) {
    const w = report.web;
    log("Web bundle: " + w.gzip + " gzip bytes (budget " + w.budget + ", headroom " +
      (w.budget - w.gzip) + ", gzip -c)");
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = collect(process.argv.slice(2));
    printReport(report);
    for (const error of report.errors) console.error("size gate: " + error);
    if (report.errors.length) process.exitCode = 1;
  } catch (error) {
    console.error("size gate: " + error.message);
    process.exitCode = 1;
  }
}
