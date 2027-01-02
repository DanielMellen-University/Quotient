#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 0 ]]; then
  echo 'usage: bash engine/tests/check-native-corpus.sh' >&2
  exit 2
fi
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
fixture=$(mktemp -d "${TMPDIR:-/tmp}/quotient-native-corpus.XXXXXX")
trap 'rm -rf -- "$fixture"' EXIT

# Compile a fixture from the exact checked-out engine, not a second parser
# or a WASM copy. No fixture code, files or permissions enter the shipped ABI.
mkdir -p -- "$fixture/engine/tests" "$fixture/ui"
cp -- "$root/workspace.blood" "$fixture/"
cp -- "$root/engine/"*.blood "$root/engine/blood_alloc_shim.c" "$fixture/engine/"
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
node "$root/engine/tests/write-native-corpus.mjs" "$fixture/engine/tests/generated_corpus.blood"

cd -- "$fixture/engine"
export BLOOD_OFFLINE=1 BLOOD_TOOLCHAIN_AUTO=0 BLOOD_CALLS=off BLOOD_NO_VERDICT_CACHE=1
printf '%s\n' '+ blood test --engine native --show-output tests/generated_corpus.blood'
blood test --engine native --show-output tests/generated_corpus.blood | tee "$fixture/result.log"
# A zero-test, skipped, refused or filtered run cannot satisfy this gate.
grep -Eq '^ok listed=0 picked=10 executed=10 passed=10 failed=0 skipped=0 refused=0[[:space:]]*$' "$fixture/result.log"
printf '%s\n' 'Quotient native parser corpus: 5000 passed (10 families; direct typed engine::api)'
