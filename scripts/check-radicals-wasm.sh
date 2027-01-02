#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 0 ]]; then
  echo 'usage: bash scripts/check-radicals-wasm.sh' >&2
  exit 2
fi
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
fixture=$(mktemp -d "${TMPDIR:-/tmp}/quotient-radicals-wasm.XXXXXX")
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
p.write_text(manifest.replace(marker, marker + ', "quotient_radicals_fixture"'))
PY
cat > engine/src/radicals_wasm_fixture.blood <<'BLOOD'
namespace quotient_engine.radicals_wasm_fixture

priv fn matches(source: str, text: str) -> bool {
    try {
        let actual = quotient_engine.api.simplify_source(source)?
        let result = actual.result
        quotient_engine.ast.to_text(result.expression)? == text && result.steps.step_count() > 0u64
    } catch { _ => false }
}

@export("quotient_radicals_fixture")
pub fn fixture() -> u32 {
    if !matches("sqrt(72)", "6 * sqrt(2)") { return 1 }
    if !matches("sqrt(49)", "7") { return 2 }
    if !matches("cbrt(54)", "3 * cbrt(2)") { return 3 }
    if !matches("2*sqrt(3)+5*sqrt(3)", "7 * sqrt(3)") { return 4 }
    if !matches("sqrt(2)*sqrt(6)", "2 * sqrt(3)") { return 5 }
    if !matches("1/sqrt(2)", "sqrt(2) / 2") { return 6 }
    if !matches("1/(1+sqrt(2))", "sqrt(2) + -1") { return 7 }
    if !matches("root(48,4)", "2 * root(3, 4)") { return 8 }
    let negative = try { let _ = quotient_engine.api.simplify_source("sqrt(-4)")?; false } catch {
        error => if error is .Rewrite(reason) {
            if reason is .Radical(domain) { domain == .NegativeEven } else { false }
        } else { false },
    }
    if !negative { return 9 }
    let zero = try { let _ = quotient_engine.api.simplify_source("1/(sqrt(2)-sqrt(2))")?; false } catch {
        error => if error is .Rewrite(reason) { reason is .DivisionByZero } else { false },
    }
    if !zero { return 10 }
    let zero_product = try { let _ = quotient_engine.api.simplify_source("1/(0*sqrt(2))")?; false } catch {
        error => if error is .Rewrite(reason) { reason is .DivisionByZero } else { false },
    }
    if !zero_product { return 11 }
    if !matches("1/(sqrt(2)+sqrt(3))", "sqrt(3) + -sqrt(2)") { return 12 }
    0
}
BLOOD
cd engine
blood build quotient_engine --target wasm32-unknown-unknown --emit cdylib --opt s -o "$fixture/radicals.wasm"
node --input-type=module - "$fixture/radicals.wasm" <<'NODE'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const module = new WebAssembly.Module(readFileSync(process.argv[2]));
assert.deepEqual(WebAssembly.Module.imports(module), []);
const code = new WebAssembly.Instance(module).exports.quotient_radicals_fixture();
assert.equal(code, 0, `Typed radicals WASM fixture failed (expected 0, got ${code})`);
console.log('Radicals WASM fixture: 12/12 exact results and real-domain boundary cases; zero host imports');
NODE
