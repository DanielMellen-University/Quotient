#!/usr/bin/env bash
set -euo pipefail

if [[ $# -gt 1 ]]; then
  echo 'usage: bash scripts/check-numeric-wasm.sh [COMMIT]' >&2
  exit 2
fi

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
commit=$(git -C "$root" rev-parse --verify --end-of-options "${1:-HEAD}^{commit}")
fixture=$(mktemp -d "${TMPDIR:-/tmp}/quotient-numeric-wasm.XXXXXX")
trap 'rm -rf -- "$fixture"' EXIT
git -C "$root" archive --format=tar "$commit" | tar -xf - -C "$fixture"
cd -- "$fixture"
export BLOOD_OFFLINE=1 BLOOD_TOOLCHAIN_AUTO=0 BLOOD_CALLS=off
case "$(blood --version)" in
  "blood 0.0.21" | "blood 0.0.21 "*) ;;
  *) echo 'Expected Blood 0.0.21' >&2; exit 1 ;;
esac

# Only this temporary copy exports a harness; the shipped ABI is untouched.
python3 - <<'PY'
from pathlib import Path
manifest = Path("engine/package.blood")
contents = manifest.read_text()
marker = '"quotient_engine_version_byte"'
assert contents.count(marker) == 1
manifest.write_text(contents.replace(marker, marker + ', "quotient_numeric_fixture"'))
PY

cat > engine/src/numeric_wasm_fixture.blood <<'BLOOD'
namespace quotient_engine.numeric_wasm_fixture

priv fn evaluate(source: str, vars: Map<str, f64>, mode: quotient_engine.numeric.AngleMode) -> f64 fails { quotient_engine.numeric.EvalError } {
    let .Ok(parsed) = quotient_engine.parser.parse(source) else { fail .UnsupportedExpression }
    quotient_engine.numeric.evaluate(parsed.statements[0u64].expression, vars, mode)?
}

priv fn smoke() -> u32 fails { quotient_engine.numeric.EvalError } {
    let vars = Map.new<str, f64>()
    vars.insert("x", 2.0)
    vars.insert("turns", 3166593487994910.0)
    if !((evaluate("x*sin(pi/6)", vars, .Rad)? - 1.0).abs() < 1e-12) { return 1 }
    if !((evaluate("sin(30)", vars, .Deg)? - 0.5).abs() < 1e-12) { return 2 }
    if !((evaluate("ln(e^3)", vars, .Rad)? - 3.0).abs() < 1e-12) { return 3 }
    if !evaluate("sqrt(-1)", vars, .Rad)?.is_nan() { return 4 }
    if evaluate("1/(-0)", vars, .Rad)? != std.f64.NEG_INFINITY { return 5 }
    if !((evaluate("sin(turns)", vars, .Deg)? - 0.5).abs() < 1e-12) { return 9 }
    let .Ok(parsed) = quotient_engine.parser.parse("notBuiltin(x)") else { return 6 }
    let bad = try quotient_engine.numeric.evaluate(parsed.statements[0u64].expression, vars, .Rad)
    if !(bad is .Err(.UnknownFunction)) { return 7 }
    0
}

@export("quotient_numeric_fixture")
pub fn fixture() -> u32 { smoke() ?? 8 }
BLOOD

cd engine
blood build quotient_engine --target wasm32-unknown-unknown --emit cdylib --opt s -o "$fixture/numeric.wasm"
node --input-type=module - "$fixture/numeric.wasm" <<'NODE'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const module = new WebAssembly.Module(readFileSync(process.argv[2]));
assert.deepEqual(WebAssembly.Module.imports(module), []);
const code = new WebAssembly.Instance(module).exports.quotient_numeric_fixture();
assert.equal(code, 0, `Numeric WASM smoke fixture failed (expected 0, got ${code})`);
console.log('Numeric WASM smoke: parsed AST, bindings, rad/deg, NaN, signed infinity, and zero host imports');
NODE
