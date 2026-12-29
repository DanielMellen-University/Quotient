// Finds the files the web page downloads before it can accept input.
// Starts at index.html, follows linked styles and static module imports, then
// adds the UI runtime and the packs that app.js boot() loads.
import { readFileSync, statSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import { budgetFor, sizeErrors } from "./size-budget.mjs";
import { webGzipSize } from "./web-size.mjs";

function needFile(root, path, from) {
  let ok = false;
  try { ok = statSync(join(root, path)).isFile(); } catch { ok = false; }
  if (!ok) throw new Error("Missing first-paint file " + path + (from ? " (referenced by " + from + ")" : ""));
  return path;
}

function localPath(root, ref, from) {
  if (/^(data:|#)/i.test(ref)) return null;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(ref)) {
    throw new Error("Unsupported first-paint reference " + ref + " in " + from + ": expected a relative path");
  }
  const clean = decodeURIComponent(ref.split(/[?#]/)[0]);
  const path = posix.normalize(posix.join(posix.dirname(from), clean));
  if (path === ".." || path.startsWith("../")) throw new Error("First-paint reference leaves the web bundle: " + ref);
  return needFile(root, path, from);
}

function attributes(tag) {
  const attrs = {};
  const source = tag.replace(/^<\s*[a-zA-Z0-9-]+/, "");
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g;
  for (const m of source.matchAll(re)) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
  return attrs;
}

function moduleImports(source) {
  // Static imports and re-exports start at the beginning of a line in this app.
  const refs = [];
  const re = /^[ \t]*(?:import|export)\s+(?:[^'";]*?\s+from\s*)?(['"])([^'"\n]+)\1/gm;
  for (const m of source.matchAll(re)) {
    const text = m[0].trimStart();
    if (text.startsWith("export") && !/^export\s+(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?)\s+from\b/.test(text)) continue;
    if (text.startsWith("import") && !/^import\s*(?:['"]|[\w$*{}])/.test(text)) continue;
    refs.push(m[2]);
  }
  return refs;
}

export function firstPaintFiles(webDir, budgets) {
  const root = resolve(webDir);
  const seen = new Set();
  const read = (path) => readFileSync(join(root, path), "utf8");

  function visit(path) {
    if (seen.has(path)) return;
    seen.add(path);
    if (/\.m?js$/.test(path)) {
      for (const ref of moduleImports(read(path))) {
        if (!ref.startsWith("./") && !ref.startsWith("../")) {
          throw new Error("Unsupported module import " + ref + " in " + path);
        }
        visit(localPath(root, ref, path));
      }
    } else if (path.endsWith(".css")) {
      const css = read(path).replace(/\/\*[\s\S]*?\*\//g, "");
      const refs = [];
      for (const m of css.matchAll(/@import\s+(?:url\(\s*)?['"]([^'"]+)['"]/g)) refs.push(m[1]);
      for (const m of css.matchAll(/url\(\s*(?:'([^']*)'|"([^"]*)"|([^)'"\s]+))\s*\)/g)) refs.push(m[1] ?? m[2] ?? m[3]);
      for (const ref of refs) {
        const child = localPath(root, ref, path);
        if (child) visit(child);
      }
    }
  }

  const index = needFile(root, "index.html");
  seen.add(index);
  const html = read(index).replace(/<!--[\s\S]*?-->/g, "");
  for (const m of html.matchAll(/<(script|link|img|source)\b[^>]*>/gi)) {
    const tag = m[1].toLowerCase();
    const attrs = attributes(m[0]);
    let ref;
    if (tag === "link") {
      const rel = (attrs.rel || "").toLowerCase().split(/\s+/);
      if (rel.some((r) => ["stylesheet", "modulepreload", "preload", "icon", "manifest"].includes(r))) ref = attrs.href;
    } else {
      ref = attrs.src;
    }
    if (ref) {
      const path = localPath(root, ref, index);
      if (path) visit(path);
    }
  }

  const bootMatch = seen.has("app.js") ? read("app.js").match(/^async function boot\(\)\s*\{([\s\S]*?)^\}/m) : null;
  if (!bootMatch) throw new Error("Cannot find the startup function boot() in the page's app.js");
  const boot = bootMatch[1];

  if (/\bloadEngine\(\)/.test(boot)) {
    const runtime = seen.has("engine.js") && read("engine.js").match(/export async function loadEngine\(\s*url\s*=\s*['"]([^'"]+)['"]/);
    if (!runtime) throw new Error("Cannot find the UI runtime loaded by loadEngine()");
    visit(localPath(root, runtime[1], index));
  } else {
    throw new Error("Cannot find the UI runtime load in boot()");
  }

  const initial = [...boot.matchAll(/\bpacks\.(?:load|prefetch)\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]);
  if (initial.length === 0) throw new Error("Cannot find the packs loaded by boot()");
  const expected = [...budgets.download.first_paint.packs].sort();
  const actual = [...new Set(initial)].sort();
  if (JSON.stringify(expected) !== JSON.stringify(actual)) {
    throw new Error("First-paint packs differ: boot() loads " + actual.join(", ") +
      ", packs/budgets.json lists " + expected.join(", "));
  }
  for (const id of initial) {
    const pack = budgetFor(budgets, id);
    visit(needFile(root, "packs/" + pack.file, "app.js"));
  }
  return [...seen];
}

export function measureFirstPaint(webDir, budgets) {
  const root = resolve(webDir);
  const files = firstPaintFiles(root, budgets).map((path) => ({ path, gzip: webGzipSize(join(root, path)) }));
  const gzip = files.reduce((sum, f) => sum + f.gzip, 0);
  const budget = budgets.download.first_paint.gzip;
  return { files, gzip, budget, errors: sizeErrors("first-paint download", { gzip }, { gzip: budget }) };
}
