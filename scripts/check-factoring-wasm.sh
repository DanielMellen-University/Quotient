#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 0 ]]; then
  echo 'usage: bash scripts/check-factoring-wasm.sh' >&2
  exit 2
fi
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
fixture=$(mktemp -d "${TMPDIR:-/tmp}/quotient-factoring-wasm.XXXXXX")
trap 'rm -rf -- "$fixture"' EXIT

# Test the typed API in a temporary module without exporting a production op.
mkdir -p -- "$fixture/engine" "$fixture/ui"
cp -- "$root/workspace.blood" "$fixture/"
cp -- "$root/engine/lib.blood" "$root/engine/package.blood" "$root/engine/lexer.blood" \
  "$root/engine/blood_alloc_shim.c" "$fixture/engine/"
cp -R -- "$root/engine/src" "$fixture/engine/src"
# The workspace lists the QT-103 bench member, so the fixture needs it too.
cp -R -- "$root/bench" "$fixture/bench"
# The workspace lists the QT-119 core pack member, so the fixture needs it too.
mkdir -p -- "$fixture/packs/core/src"
cp -- "$root/packs/core/"*.blood "$root/packs/core/package.blood" "$fixture/packs/core/"
cp -- "$root/packs/core/src/"*.blood "$fixture/packs/core/src/"
# The workspace lists the QT-121 algebra pack member, so the fixture needs it too.
mkdir -p -- "$fixture/packs/algebra/src"
cp -- "$root/packs/algebra/"*.blood "$root/packs/algebra/package.blood" "$fixture/packs/algebra/"
cp -- "$root/packs/algebra/src/"*.blood "$fixture/packs/algebra/src/"
# The workspace lists the QT-122 calculus pack member, so the fixture needs it too.
mkdir -p -- "$fixture/packs/calculus/src"
cp -- "$root/packs/calculus/"*.blood "$root/packs/calculus/package.blood" "$fixture/packs/calculus/"
cp -- "$root/packs/calculus/src/"*.blood "$fixture/packs/calculus/src/"
# The workspace lists the QT-123 graph pack member, so the fixture needs it too.
mkdir -p -- "$fixture/packs/graph2d/src"
cp -- "$root/packs/graph2d/"*.blood "$root/packs/graph2d/package.blood" "$fixture/packs/graph2d/"
cp -- "$root/packs/graph2d/src/"*.blood "$fixture/packs/graph2d/src/"
# The workspace lists the QT-265 linalg pack member, so the fixture needs it too.
mkdir -p -- "$fixture/packs/linalg/src"
cp -- "$root/packs/linalg/"*.blood "$root/packs/linalg/package.blood" "$fixture/packs/linalg/"
cp -- "$root/packs/linalg/src/"*.blood "$fixture/packs/linalg/src/"
# The workspace lists the QT-152 rewrite topic pack member, so the fixture needs it too.
mkdir -p -- "$fixture/packs/rewrite/src"
cp -- "$root/packs/rewrite/"*.blood "$root/packs/rewrite/package.blood" "$fixture/packs/rewrite/"
cp -- "$root/packs/rewrite/src/"*.blood "$fixture/packs/rewrite/src/"
# Stub UI package: fixtures test the engine only and must not need the
# external pkg/ui dependencies or package.lock.
printf 'Package {\n    name: "quotient_ui"\n    caps: []\n}\n' > "$fixture/ui/package.blood"
printf 'namespace quotient_ui\n' > "$fixture/ui/lib.blood"
cd -- "$fixture"
export BLOOD_OFFLINE=1 BLOOD_TOOLCHAIN_AUTO=0 BLOOD_CALLS=off
case "$(blood --version)" in
  "blood 0.0.21" | "blood 0.0.21 "*) ;;
  *) echo 'Expected Blood 0.0.21' >&2; exit 1 ;;
esac
python3 - <<'PY'
from pathlib import Path
p = Path("engine/package.blood")
manifest = p.read_text()
marker = '"quotient_engine_version_byte"'
assert manifest.count(marker) == 1
p.write_text(manifest.replace(marker, marker + ', "quotient_factoring_fixture"'))
PY
cat > engine/src/factoring_wasm_fixture.blood <<'BLOOD'
namespace quotient_engine.factoring_wasm_fixture

priv fn matches(source: str, text: str, rule: quotient_engine.steps.Rule) -> bool {
    try {
        let actual = quotient_engine.api.factor_source(source)?
        let result = actual.result
        let steps = result.steps.finish()?
        quotient_engine.ast.to_text(result.expression)? == text &&
            steps.len() == 1u64 && steps[0u64].rule == rule && result.note.is_none()
    } catch { _ => false }
}

@export("quotient_factoring_fixture")
pub fn fixture() -> u32 {
    if !matches("6x^3+9x^2", "3 * x^2 * (2 * x + 3)", .FactorGcf) { return 1 }
    if !matches("x^2-9", "(x + -3) * (x + 3)", .FactorDifferenceSquares) { return 2 }
    if !matches("4x^2-25", "(2 * x + -5) * (2 * x + 5)", .FactorDifferenceSquares) { return 3 }
    if !matches("x^2+6x+9", "(x + 3)^2", .FactorSquareTrinomial) { return 4 }
    if !matches("2x^2+5x-3", "(2 * x + -1) * (x + 3)", .FactorRationalQuadratic) { return 5 }
    let irreducible = try {
        let actual = quotient_engine.api.factor_source("x^2+1")?
        quotient_engine.ast.to_text(actual.result.expression)? == "x^2 + 1" &&
            actual.result.steps.step_count() == 0u64 && actual.result.note.is_some()
    } catch { _ => false }
    if !irreducible { return 6 }
    let restricted = try {
        let actual = quotient_engine.api.factor_source("-1/2*t^2-5/4*t+3/4{t>0}")?
        let steps = actual.result.steps.finish()?
        let expanded = quotient_engine.expansion.expand(actual.result.expression)?
        let expected = quotient_engine.polynomial.Poly.new([
            quotient_engine.rational.Rational.from_i64(3).div(quotient_engine.rational.Rational.from_i64(4))?,
            quotient_engine.rational.Rational.from_i64(-5).div(quotient_engine.rational.Rational.from_i64(4))?,
            quotient_engine.rational.Rational.from_i64(-1).div(quotient_engine.rational.Rational.from_i64(2))?,
        ])?
        quotient_engine.polynomial.poly_from_ast(expanded.expression, "t")? == expected &&
            actual.original_restrictions.len() == 1u64 && steps.len() == 2u64 &&
            steps[0u64].after_text == steps[1u64].before_text && steps[0u64].after_latex == steps[1u64].before_latex
    } catch { _ => false }
    if !restricted { return 7 }
    let hole = try { let _ = quotient_engine.api.factor_source("x/x")?; false } catch {
        e => if e is .Factoring(reason) { reason is .Domain } else { false },
    }
    if !hole { return 8 }
    let zeropower = try { let _ = quotient_engine.api.factor_source("x^0")?; false } catch {
        e => if e is .Factoring(reason) { reason is .Domain } else { false },
    }
    if !zeropower { return 9 }
    if !matches("x^3-8", "(x + -2) * (x^2 + 2 * x + 4)", .FactorCubes) { return 10 }
    if !matches("8x^3+27", "(2 * x + 3) * (4 * x^2 + -(6 * x) + 9)", .FactorCubes) { return 11 }
    if !matches("x^3+2x^2+3x+6", "(x + 2) * (x^2 + 3)", .FactorGrouping) { return 12 }
    let synthetic = try {
        let actual = quotient_engine.api.factor_source("t^3-6t^2+11t-6{t>0}")?
        let steps = actual.result.steps.finish()?
        let trials = actual.result.root_trials
        quotient_engine.ast.to_text(actual.result.expression)? == "(t + -1) * (t + -2) * (t + -3)" &&
            actual.original_restrictions.len() == 1u64 && steps.len() == 2u64 &&
            steps[0u64].rule == .FactorRootDeflate && steps[1u64].rule == .FactorRootDeflate &&
            steps[0u64].after_text == steps[1u64].before_text &&
            trials.len() == 4u64 && trials[0u64].is_root() && !trials[1u64].is_root() &&
            !trials[2u64].is_root() && trials[3u64].is_root()
    } catch { _ => false }
    if !synthetic { return 13 }
    let bounded = try {
        let limited = quotient_engine.api.factor_source("x^13+x+1")?
        let exhausted = quotient_engine.api.factor_source("x^3+x+1")?
        limited.result.root_trials.is_empty() && (limited.result.note ?? "").contains("limit") &&
            exhausted.result.root_trials.len() == 2u64 && (exhausted.result.note ?? "").contains("higher-degree")
    } catch { _ => false }
    if !bounded { return 14 }
    0
}
BLOOD
cd engine
blood build quotient_engine --target wasm32-unknown-unknown --emit cdylib --opt s -o "$fixture/factoring.wasm"
node --input-type=module - "$fixture/factoring.wasm" <<'NODE'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const module = new WebAssembly.Module(readFileSync(process.argv[2]));
assert.deepEqual(WebAssembly.Module.imports(module), []);
const code = new WebAssembly.Instance(module).exports.quotient_factoring_fixture();
assert.equal(code, 0, `Typed factoring WASM fixture failed (expected 0, got ${code})`);
console.log('Factoring WASM fixture: 14/14 exact patterns, irreducibility, signed recomposition, root evidence, bounds, trace and domain checks; zero host imports');
NODE
