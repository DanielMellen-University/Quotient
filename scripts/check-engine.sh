#!/usr/bin/env bash
# Engine checks only, fully offline (I016). UI checks live in
# scripts/check-ui.sh and run as their own CI step.
set -euo pipefail

if [[ $# -gt 1 ]]; then
  echo "usage: bash scripts/check-engine.sh [OUTPUT_DIR]" >&2
  exit 2
fi
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
out=${1:-"$root/build/engine"}
mkdir -p -- "$out"
out=$(cd -- "$out" && pwd -P)

# The engine has no remote package dependencies, so this check runs
# fully offline (I016). The UI packages are fetched by check-ui.sh,
# which runs as its own CI step; nothing here touches the network.
export BLOOD_OFFLINE=1 BLOOD_TOOLCHAIN_AUTO=0 BLOOD_CALLS=off
printf '%s\n' 'check-engine: offline, engine only'
printf '%s\n' '+ python3 tests/test_ci_split.py'
python3 "$root/tests/test_ci_split.py"
version=$(blood --version)
case "$version" in
  "blood 0.0.21" | "blood 0.0.21 "*) ;;
  *) printf 'Expected Blood 0.0.21, got %s\n' "$version" >&2; exit 1 ;;
esac

# Stage an engine-only tree with a stub UI package: the real workspace
# lockfile pins the Blood UI dependencies, and Blood validates it even
# for engine-only commands, which would force a fetch here (I016).
stage="$out/stage"
rm -rf -- "$stage"
mkdir -p -- "$stage/ui"
cp -- "$root/workspace.blood" "$stage/"
cp -R -- "$root/engine" "$stage/engine"
printf 'Package {\n    name: "quotient_ui"\n    caps: []\n}\n' > "$stage/ui/package.blood"
printf 'namespace quotient_ui\n' > "$stage/ui/lib.blood"

cd -- "$stage"
printf '%s\n' '+ blood check engine/'
blood check engine/

cd -- "$stage/engine"
BLOOD_NO_VERDICT_CACHE=1 blood test --engine native
printf '%s\n' '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output tests/property_tests.blood'
BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output tests/property_tests.blood | tee "$out/test-properties.log"
grep -Eq '^ok listed=0 picked=6 executed=6 passed=6 failed=0 skipped=0 refused=0[[:space:]]*$' "$out/test-properties.log"
for suite in steps:16 step_api:3 step_wire_tests:4; do
  file="src/${suite%:*}.blood"
  minimum=${suite#*:}
  log="$out/test-${suite%:*}.log"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  test "${#names[@]}" -ge "$minimum"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq '^ok listed=0 picked=([1-9][0-9]*) executed=\1 passed=\1 failed=0 skipped=0 refused=0[[:space:]]*$' "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
  done
  printf 'StepLog native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# Require every direct simplifier test, not only a green package summary.
for suite in simplifier:18 simplify_api:6 radicals:10; do
  file="src/${suite%:*}.blood"
  minimum=${suite#*:}
  log="$out/test-${suite%:*}.log"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  test "${#names[@]}" -ge "$minimum"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq '^ok listed=0 picked=([1-9][0-9]*) executed=\1 passed=\1 failed=0 skipped=0 refused=0[[:space:]]*$' "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
  done
  printf 'Simplifier native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# Require all direct expansion and typed API tests to run, not a filtered suite.
for suite in expansion:13 expand_api:5 parser:1; do
  file="src/${suite%:*}.blood"
  minimum=${suite#*:}
  log="$out/test-${suite%:*}.log"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  test "${#names[@]}" -ge "$minimum"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq '^ok listed=0 picked=([1-9][0-9]*) executed=\1 passed=\1 failed=0 skipped=0 refused=0[[:space:]]*$' "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
  done
  printf 'Expansion native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done

# Require all direct factoring and typed API tests to run, not a filtered suite.
for suite in factoring:29 factor_api:5; do
  file="src/${suite%:*}.blood"
  minimum=${suite#*:}
  log="$out/test-${suite%:*}.log"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  test "${#names[@]}" -ge "$minimum"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq '^ok listed=0 picked=([1-9][0-9]*) executed=\1 passed=\1 failed=0 skipped=0 refused=0[[:space:]]*$' "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
  done
  if [[ ${suite%:*} == factoring ]]; then
    grep -Fq '.the named cubic keeps an ordered exact trial ledger and continuous deflation steps (depth 0, Direct) native' "$log"
    grep -Fq '.root search exhaustion is distinct from hitting the endpoint or degree ceiling (depth 0, Direct) native' "$log"
  fi
  printf 'Factoring native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done

printf '%s\n' '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native src/sampler_tests.blood'
BLOOD_NO_VERDICT_CACHE=1 blood test --engine native src/sampler_tests.blood
# Pin minimum focused coverage, and require every declared test to execute.
for spec in classifier_tests:10 graph_parser_tests:5; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$out/test-${spec%:*}.log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$out/test-${spec%:*}.log"
done
blood build quotient_engine --emit cdylib --opt s -o "$out/libquotient.so"
blood build quotient_engine --target wasm32-unknown-unknown --emit cdylib --opt s -o "$out/quotient_engine.wasm"
python3 "$root/scripts/check-native.py" "$out/libquotient.so"
node "$root/scripts/check-wasm.mjs" "$out/quotient_engine.wasm"
node "$root/scripts/check-engine-api-wasm.mjs" "$out/quotient_engine.wasm"

printf '%s\n' '+ node --test engine/tests/harness.test.mjs'
node --test "$root/engine/tests/harness.test.mjs"
printf '%s\n' '+ node engine/tests/run-goldens.mjs QUOTIENT_ENGINE.WASM'
node "$root/engine/tests/run-goldens.mjs" "$out/quotient_engine.wasm"

printf '%s\n' '+ node engine/tests/check-step-log-wasm.mjs QUOTIENT_ENGINE.WASM'
node "$root/engine/tests/check-step-log-wasm.mjs" "$out/quotient_engine.wasm"
printf '%s\n' '+ node engine/tests/run-wasm-corpus.mjs QUOTIENT_ENGINE.WASM'
node "$root/engine/tests/run-wasm-corpus.mjs" "$out/quotient_engine.wasm"
printf '%s\n' '+ bash engine/tests/check-native-corpus.sh'
bash "$root/engine/tests/check-native-corpus.sh"

printf '%s\n' '+ bash scripts/check-sampler-wasm.sh --source-tree'
bash "$root/scripts/check-sampler-wasm.sh" --source-tree

printf '%s\n' '+ bash scripts/check-simplifier-wasm.sh'
bash "$root/scripts/check-simplifier-wasm.sh"

printf '%s\n' '+ bash scripts/check-radicals-wasm.sh'
bash "$root/scripts/check-radicals-wasm.sh"

printf '%s\n' '+ bash scripts/check-expansion-wasm.sh'

bash "$root/scripts/check-expansion-wasm.sh"

printf '%s\n' '+ bash scripts/check-factoring-wasm.sh'
bash "$root/scripts/check-factoring-wasm.sh"
printf '%s\n' 'check-engine: all engine checks passed'
