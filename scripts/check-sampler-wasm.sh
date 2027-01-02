#!/usr/bin/env bash
set -euo pipefail

if [[ $# -gt 1 ]]; then
  echo 'usage: bash scripts/check-sampler-wasm.sh [COMMIT | --source-tree]' >&2
  exit 2
fi

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
fixture=$(mktemp -d "${TMPDIR:-/tmp}/quotient-sampler-wasm.XXXXXX")
trap 'rm -rf -- "$fixture"' EXIT
if [[ ${1:-} == --source-tree ]]; then
  # CI checks out the exact PR SHA. The same mode also supports clean archives
  # without .git, and copies source only, not build artifacts or local settings.
  mkdir -- "$fixture/engine" "$fixture/ui"
  cp -- "$root/workspace.blood" "$fixture/"
  cp -- "$root/engine/lib.blood" "$root/engine/package.blood" "$root/engine/lexer.blood" "$fixture/engine/"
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
else
  commit=$(git -C "$root" rev-parse --verify --end-of-options "${1:-HEAD}^{commit}")
  git -C "$root" archive --format=tar "$commit" | tar -xf - -C "$fixture"
fi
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
manifest.write_text(contents.replace(marker, marker + ', "quotient_sampler_fixture"'))
PY

cat > engine/src/sampler_wasm_fixture.blood <<'BLOOD'
namespace quotient_engine.sampler_wasm_fixture

priv fn sample(source: str, options: quotient_engine.sampler.Options) -> quotient_engine.sampler.Curve fails { quotient_engine.sampler.SampleError } {
    let .Ok(parsed) = quotient_engine.parser.parse(source) else { fail .InvalidOptions }
    quotient_engine.sampler.sample(parsed.statements[0u64].expression, options)?
}

priv fn smoke() -> u32 fails { quotient_engine.sampler.SampleError } {
    let rational = sample("1/x", quotient_engine.sampler.Options.new(-5.0, 5.0))?
    if rational.segments.len() != 2u64 { return 1 }
    for p in rational.segments[0u64] { if p.x >= 0.0 || !p.y.is_finite() { return 2 } }
    for p in rational.segments[1u64] { if p.x <= 0.0 || !p.y.is_finite() { return 3 } }
    let tangent = sample("tan(x)", quotient_engine.sampler.Options.new(-4.0, 4.0))?
    if tangent.segments.len() != 3u64 { return 4 }
    for p in tangent.segments[1u64] { if p.x.abs() >= std.f64.PI / 2.0 || !p.y.is_finite() { return 5 } }
    let root = sample("sqrt(x)", quotient_engine.sampler.Options.new(-2.0, 4.0))?
    if root.segments.len() != 1u64 || root.segments[0u64][0u64].x != 0.0 { return 6 }
    let tight = quotient_engine.sampler.Options.new(-5.0, 5.0)
    tight.base_intervals = 32u64
    tight.max_evaluations = 65u64
    let shifted = sample("tan(x+0.07)+10.5", tight)?
    if shifted.evaluation_count != 65u64 || shifted.segments.len() != 5u64 { return 10 }
    let translated = sample("tan(x)-10.5", tight)?
    if translated.evaluation_count != 65u64 || translated.segments.len() != 5u64 { return 12 }
    let steep = sample("500x+17", tight)?
    if steep.evaluation_count != 65u64 || steep.segments.len() != 1u64 { return 11 }
    let bow_options = quotient_engine.sampler.Options.new(-1.0, 2.0)
    bow_options.base_intervals = 1u64
    bow_options.max_evaluations = 3u64
    bow_options.y_min = -2.0
    bow_options.y_max = 3.0
    let bowed = sample("x^2+10.5", bow_options)?
    if bowed.point_count != 2u64 || bowed.segments.len() != 1u64 { return 13 }
    let coarse = quotient_engine.sampler.Options.new(-5.0, 5.0)
    coarse.base_intervals = 16u64
    coarse.max_evaluations = 33u64
    let four_poles = sample("tan(x+0.01)+10.5", coarse)?
    if four_poles.evaluation_count != 33u64 || four_poles.segments.len() != 5u64 { return 14 }
    let strong_bow = quotient_engine.sampler.Options.new(-2.0, 2.0)
    strong_bow.base_intervals = 4u64
    strong_bow.max_evaluations = 9u64
    let bowl = sample("1000*(x-0.4975)^2", strong_bow)?
    if bowl.evaluation_count != 9u64 || bowl.point_count != 5u64 || bowl.segments.len() != 1u64 { return 15 }
    let limited = quotient_engine.sampler.Options.new(-1.0, 1.0)
    limited.base_intervals = 24u64
    limited.max_points = 24u64
    limited.max_evaluations = 64u64
    let difficult = sample("sin(1/x)", limited)?
    if difficult.point_count > 24u64 || difficult.evaluation_count > 64u64 { return 7 }
    if !difficult.point_limit_reached && !difficult.evaluation_limit_reached { return 8 }
    0
}

@export("quotient_sampler_fixture")
pub fn fixture() -> u32 { smoke() ?? 9 }
BLOOD

cd engine
blood build quotient_engine --target wasm32-unknown-unknown --emit cdylib --opt s -o "$fixture/sampler.wasm"
node --input-type=module - "$fixture/sampler.wasm" <<'NODE'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const module = new WebAssembly.Module(readFileSync(process.argv[2]));
assert.deepEqual(WebAssembly.Module.imports(module), []);
const code = new WebAssembly.Instance(module).exports.quotient_sampler_fixture();
assert.equal(code, 0, `Sampler WASM smoke fixture failed (expected 0, got ${code})`);
console.log('Sampler WASM smoke: reciprocal, tangent poles, sqrt boundary, bounded oscillation, tight-budget translated and shifted poles and continuous controls, zero host imports');
NODE
