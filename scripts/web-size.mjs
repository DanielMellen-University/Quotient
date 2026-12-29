// Measures the built web bundle with gzip -c, once per file.
import { execFileSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBudgets, sizeErrors } from "./size-budget.mjs";

export function webGzipSize(path) {
  // Compress the named file itself: gzip records the file's original name in
  // its header, and builds used this method before the shared budget file.
  return execFileSync("gzip", ["-c", "--", path], { maxBuffer: 64 * 1024 * 1024 }).length;
}

function isFile(path) {
  try { return statSync(path).isFile(); } catch { return false; }
}

export function measureWebBundle(webDir, budgets, { print = false } = {}) {
  // Same files as the original shell loop: top-level files and packs/ files.
  const files = [];
  for (const sub of ["", "packs/"]) {
    const dir = join(webDir, sub);
    let names;
    try { names = readdirSync(dir).sort(); } catch (error) {
      throw new Error("Cannot read web bundle directory " + dir + ": " + error.message);
    }
    for (const name of names) {
      if (name.startsWith(".")) continue;
      const path = join(dir, name);
      if (!isFile(path)) continue;
      const gzip = webGzipSize(path);
      files.push({ path: sub + name, gzip });
      if (print) console.log("gzip " + gzip + " " + sub + name);
    }
  }
  const gzip = files.reduce((sum, file) => sum + file.gzip, 0);
  const budget = budgets.download.web_bundle.gzip;
  return { files, gzip, budget, errors: sizeErrors("web bundle", { gzip }, { gzip: budget }) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error("usage: node scripts/web-size.mjs WEB_DIR");
    const result = measureWebBundle(resolve(process.argv[2]), loadBudgets(), { print: true });
    console.log("gzip total " + result.gzip + " bytes (budget " + result.budget + ")");
    if (result.errors.length) throw new Error(result.errors.join("\n"));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
