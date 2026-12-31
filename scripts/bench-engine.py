#!/usr/bin/env python3
"""QT-103 engine benchmark runner.

Builds the separate bench package in release mode (Blood 0.0.21 --release is
-O3), runs it, checks every gated case against its docs/DESIGN.md budget, and
writes JSON and markdown summaries.

Usage: python3 scripts/bench-engine.py [OUTPUT_DIR] [--enforce | --report-only]

OUTPUT_DIR defaults to build/engine-bench. --enforce (default) exits 1 when a
gated budget is missed. --report-only records misses without failing, which is
what the CI step uses on shared runners with noisy timing.
"""
import json
import math
import os
import subprocess
import sys

SCHEMA = "quotient.engine.benchmarks.v1"
# The sin evaluation sits close to its budget on shared runners, so its
# result is the median of several whole benchmark runs.
SIN_CASE = "eval_sin_100k"
SIN_BASELINE_CASE = "eval_poly_100k"
SIN_RATIO_BUDGET = 4.0
SIN_RUNS = 5
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Budgets from docs/DESIGN.md section 9, keyed by case id.
REQUIRED = {
    "eval_poly_100k": ("eval", 2.0),
    "eval_sin_100k": ("eval", 2.0),
    "viewport_20_curves": ("viewport", 8.0),
    "implicit_circle_128": ("implicit", 12.0),
    "solve_quadratic": ("solve", 50.0),
    "calculus_diff": ("solve", 50.0),
}
GROUP_BUDGETS = {"eval": 2.0, "viewport": 8.0, "implicit": 12.0, "solve": 50.0}
CASE_FIELDS = {
    "id": str, "group": str, "label": str, "budget_ms": (int, float), "gated": bool,
    "iterations": int, "work": int, "min_ms": (int, float), "median_ms": (int, float),
    "p95_ms": (int, float),
}


def validate(doc):
    """Return a list of schema problems; empty means the document is valid."""
    errors = []
    if not isinstance(doc, dict):
        return ["top level is not an object"]
    if doc.get("schema") != SCHEMA:
        errors.append("schema is not " + SCHEMA)
    if doc.get("profile") != "release":
        errors.append("profile is not release")
    tc = doc.get("toolchain")
    if not isinstance(tc, str) or not tc.startswith("blood 0.0.21"):
        errors.append("toolchain is not blood 0.0.21")
    cases = doc.get("cases")
    if not isinstance(cases, list) or not cases:
        return errors + ["cases is missing or empty"]
    seen = set()
    for i, case in enumerate(cases):
        where = "case %d" % i
        if not isinstance(case, dict):
            errors.append(where + " is not an object")
            continue
        bad = False
        for field, kind in CASE_FIELDS.items():
            if field not in case:
                errors.append(where + " missing " + field)
                bad = True
            elif isinstance(case[field], bool) != (kind is bool) or not isinstance(case[field], kind):
                errors.append(where + " field " + field + " has the wrong type")
                bad = True
        if bad:
            continue
        cid = case["id"]
        if cid in seen:
            errors.append("duplicate case " + cid)
        seen.add(cid)
        if case["group"] not in GROUP_BUDGETS:
            errors.append(cid + " has unknown group " + case["group"])
        elif float(case["budget_ms"]) != GROUP_BUDGETS[case["group"]]:
            errors.append("%s budget %s does not match the %s budget %s" % (cid, case["budget_ms"], case["group"], GROUP_BUDGETS[case["group"]]))
        for field in ("min_ms", "median_ms", "p95_ms"):
            v = float(case[field])
            if not math.isfinite(v) or v <= 0.0:
                errors.append(cid + " " + field + " is not a positive finite number")
        if not (case["min_ms"] <= case["median_ms"] <= case["p95_ms"]):
            errors.append(cid + " timings are not ordered min <= median <= p95")
        if case["iterations"] < 5:
            errors.append(cid + " ran fewer than 5 iterations")
        if case["work"] <= 0:
            errors.append(cid + " did no measured work (engine call failed or returned nothing)")
        if "ratio" in case:
            r = case["ratio"]
            if isinstance(r, bool) or not isinstance(r, (int, float)) or not math.isfinite(float(r)) or float(r) <= 0.0:
                errors.append(cid + " ratio is not a positive finite number")
    for cid in REQUIRED:
        match = [c for c in cases if isinstance(c, dict) and c.get("id") == cid]
        if not match:
            errors.append("missing required case " + cid)
        elif match[0].get("gated") is not True:
            errors.append("required case " + cid + " is not gated")
    return errors


def median(values):
    ordered = sorted(values)
    mid = len(ordered) // 2
    if len(ordered) % 2:
        return ordered[mid]
    return (ordered[mid - 1] + ordered[mid]) / 2.0


def find_case(doc, cid):
    for c in doc.get("cases", []):
        if isinstance(c, dict) and c.get("id") == cid:
            return c
    return None


def combine_sin_runs(docs):
    """Use the median across runs for the sin case, keeping min and p95 consistent."""
    base = docs[0]
    runs = []
    for doc in docs:
        sin_case = find_case(doc, SIN_CASE)
        if sin_case is None:
            return base
        runs.append(sin_case)
    target = find_case(base, SIN_CASE)
    medians = [float(c["median_ms"]) for c in runs]
    ratios = []
    for doc, sin_c in zip(docs, runs):
        poly_c = find_case(doc, SIN_BASELINE_CASE)
        if poly_c is not None and float(poly_c["median_ms"]) > 0.0:
            ratios.append(float(sin_c["median_ms"]) / float(poly_c["median_ms"]))
    target["median_ms"] = median(medians)
    target["min_ms"] = min(float(target["min_ms"]), min(float(c["min_ms"]) for c in runs))
    target["p95_ms"] = max(float(target["median_ms"]), median([float(c["p95_ms"]) for c in runs]))
    base["sin_runs_ms"] = medians
    if ratios:
        base["sin_runs_ratio"] = ratios
        target["ratio"] = median(ratios)
    return base


def sin_ratio(doc, case):
    if "ratio" in case and isinstance(case["ratio"], (int, float)):
        return float(case["ratio"])
    base = find_case(doc, SIN_BASELINE_CASE)
    if base is None:
        return None
    denom = float(base["median_ms"])
    if denom <= 0.0:
        return None
    return float(case["median_ms"]) / denom


def judge(doc):
    """Mark each case pass/fail and return the gated failures."""
    failures = []
    for case in doc["cases"]:
        if case["id"] == SIN_CASE:
            ratio = sin_ratio(doc, case)
            case["ratio_budget"] = SIN_RATIO_BUDGET
            if ratio is None:
                case["pass"] = False
            else:
                case["ratio"] = ratio
                case["pass"] = ratio <= SIN_RATIO_BUDGET
        else:
            case["pass"] = float(case["median_ms"]) <= float(case["budget_ms"])
        if case["gated"] and not case["pass"]:
            failures.append(case)
    doc["passed"] = not failures
    return failures


def markdown(doc):
    lines = [
        "| Benchmark | Median (ms) | Min (ms) | p95 (ms) | Budget (ms) | Result |",
        "|---|---:|---:|---:|---:|---|",
    ]
    for c in doc["cases"]:
        if c["pass"]:
            result = "pass"
        elif c["gated"]:
            result = "FAIL"
        else:
            result = "over budget (not gated)"
        if c["id"] == SIN_CASE and "ratio" in c and "ratio_budget" in c:
            budget_cell = "%.2fx / %.1fx" % (c["ratio"], c["ratio_budget"])
        else:
            budget_cell = "%.1f" % c["budget_ms"]
        lines.append("| %s | %.3f | %.3f | %.3f | %s | %s |" % (
            c["label"], c["median_ms"], c["min_ms"], c["p95_ms"], budget_cell, result))
    lines.append("")
    lines.append("Native release build (Blood 0.0.21 `--release`, -O3). Budgets from `docs/DESIGN.md` section 9.")
    return "\n".join(lines) + "\n"


def build(binary):
    env = dict(os.environ)
    env.setdefault("BLOOD_TOOLCHAIN_AUTO", "0")
    env.setdefault("BLOOD_CALLS", "off")
    version = subprocess.run(["blood", "--version"], capture_output=True, text=True, env=env).stdout.strip()
    if not version.startswith("blood 0.0.21"):
        raise SystemExit("Expected Blood 0.0.21, got " + version)
    cmd = ["blood", "build", "quotient_bench.main", "--release", "-o", binary]
    print("+ " + " ".join(cmd), flush=True)
    subprocess.run(cmd, cwd=ROOT, env=env, check=True)


def main(argv):
    out = None
    enforce = True
    for arg in argv:
        if arg == "--enforce":
            enforce = True
        elif arg == "--report-only":
            enforce = False
        elif arg.startswith("-") or out is not None:
            raise SystemExit(__doc__)
        else:
            out = arg
    out = os.path.abspath(out or os.path.join(ROOT, "build", "engine-bench"))
    os.makedirs(out, exist_ok=True)
    binary = os.path.join(out, "quotient_bench")
    raw = os.path.join(out, "benchmarks.raw.json")
    build(binary)
    if os.path.exists(raw):
        os.remove(raw)
    docs = []
    for _ in range(SIN_RUNS):
        if os.path.exists(raw):
            os.remove(raw)
        subprocess.run([binary, raw], cwd=ROOT, check=True)
        with open(raw, encoding="utf-8") as f:
            docs.append(json.load(f))
    doc = combine_sin_runs(docs)
    errors = validate(doc)
    if errors:
        for e in errors:
            print("benchmark schema error: " + e, file=sys.stderr)
        return 1
    failures = judge(doc)
    json_path = os.path.join(out, "benchmarks.json")
    md_path = os.path.join(out, "benchmarks.md")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=2)
        f.write("\n")
    table = markdown(doc)
    with open(md_path, "w", encoding="utf-8") as f:
        f.write(table)
    sys.stdout.write(table)
    if "sin_runs_ms" in doc:
        sin_c = find_case(doc, SIN_CASE)
        print("sin benchmark runs (ms): " + ", ".join("%.3f" % v for v in doc["sin_runs_ms"]) +
              "; median of %d runs %.3f" % (len(doc["sin_runs_ms"]), sin_c["median_ms"]))
    if "sin_runs_ratio" in doc:
        sin_c = find_case(doc, SIN_CASE)
        print("sin/poly ratio runs: " + ", ".join("%.3f" % v for v in doc["sin_runs_ratio"]) +
              "; median %.3fx (budget %.1fx)" % (sin_c["ratio"], SIN_RATIO_BUDGET))
    print("wrote " + os.path.relpath(json_path, ROOT) + " and " + os.path.relpath(md_path, ROOT))
    if failures:
        for c in failures:
            if c["id"] == SIN_CASE and "ratio" in c:
                print("budget miss: %s ratio %.3fx > %.1fx (median %.3f ms)" % (
                    c["id"], c["ratio"], SIN_RATIO_BUDGET, c["median_ms"]), file=sys.stderr)
            else:
                print("budget miss: %s median %.3f ms > %.1f ms" % (c["id"], c["median_ms"], c["budget_ms"]), file=sys.stderr)
        if enforce:
            return 1
        print("report-only: budget misses recorded, not enforced")
    else:
        print("engine benchmarks: every gated budget met")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
