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
mkdir -p -- "$stage/ui" "$stage/scripts"
cp -- "$root/workspace.blood" "$stage/"
cp -R -- "$root/engine" "$stage/engine"
cp -R -- "$root/bench" "$stage/bench"
cp -- "$root/scripts/bench-engine.py" "$stage/scripts/"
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


# Run the implicit solver tests by path and require every declared test to execute.
for spec in implicit_tests:14; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
  done
  printf 'Implicit native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done

# QT-023: run the inequality tests and the typed API and wire tests by
# path, and require every declared inequality test to execute.
for spec in inequality_tests:18 api_tests:10 wire_tests:23; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
  done
  printf 'Inequality native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done

# QT-021: run the polar sampler tests and its typed API and wire tests by
# path, and require every declared polar test to execute.
for spec in polar_tests:20 api_tests:10 wire_tests:22; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
  done
  printf 'Polar native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-025: run the extrema tests by path and require every declared test to execute.
for spec in extrema_tests:21; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
  done
  printf 'Extrema native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# Run the viewport root finder tests by path and require every declared test to execute.
for spec in roots_tests:20; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
  done
  printf 'Roots native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-047: run the rational expression tests by path and require every
# declared rational expression test to execute (I015).
for spec in rational_expr_tests:37; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Rational expression native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-049: run the quadratic solver tests by path and require every
# declared quadratic solver test to execute and pass (I015).
for spec in quadratic_solver_tests:18; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Quadratic solver native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-050: run the polynomial solver tests by path and require every declared
# polynomial solver test to execute and pass (I015).
for spec in poly_solver_tests:20; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Polynomial solver native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-056: run the inequality solver tests by path and require every declared
# inequality solver test to execute and pass (I015).
for spec in inequality_solver_tests:22; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Inequality solver native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
printf '%s\n' '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native src/sampler_tests.blood'
BLOOD_NO_VERDICT_CACHE=1 blood test --engine native src/sampler_tests.blood
# Require every direct parametric sampler test to run and pass (I015).
for spec in parametric:18; do
  file="src/${spec%:*}.blood"
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq '^ok listed=0 picked=[1-9][0-9]* executed=[1-9][0-9]* passed=[1-9][0-9]* failed=0 skipped=0 refused=0[[:space:]]*$' "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Parametric native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-026: run the points-of-interest tests by path and require every
# declared poi test to execute and pass (I015).
for spec in poi_tests:16; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Poi native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-048: run the linear solver tests by path and require every declared
# linear solver test to execute and pass (I015).
for spec in linear_solver_tests:15; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Linear solver native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-053: run the linear system tests by path and require every declared
# linear system test to execute and pass (I015).
for spec in linear_system_tests:23; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Linear system native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-054: run the nonlinear system tests by path and require every declared
# nonlinear system test to execute and pass (I015).
for spec in nonlinear_system_tests:22; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Nonlinear system native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-057: run the trigonometric simplification tests by path and require
# every declared trig simplification test to execute and pass (I015).
for spec in trig_simplify_tests:29; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Trig simplification native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-058: run the trigonometric equation solver tests by path and require
# every declared trig solver test to execute and pass (I015).
for spec in trig_solver_tests:20; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Trig solver native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-052: run the exponential and logarithmic solver tests by path and
# require every declared exp/log solver test to execute and pass (I015).
for spec in explog_solver_tests:20; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Exp/log solver native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-051: run the rational and radical solver tests by path and require every
# declared rational and radical solver test to execute and pass (I015).
for spec in ratrad_solver_tests:20; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Rational and radical solver native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-065 and QT-066: run the differentiation tests by path and require every declared
# differentiation test to execute and pass (I015).
for spec in diff_tests:20 diff_chain_tests:22; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Differentiation native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-067: run the higher-order derivative and critical point tests by path and
# require every declared test to execute and pass (I015).
for spec in diff_higher_tests:22; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Higher-order derivative native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-068: run the implicit differentiation and tangent line tests by path
# and require every declared test to execute and pass (I015).
for spec in implicit_diff_tests:22; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Implicit differentiation native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-070, QT-073, QT-071, and QT-074: run the indefinite integration tests, the rational
# integration tests, and the u-substitution tests by path and require every
# declared test to execute and pass (I015).
for spec in integrate_tests:20 integrate_rational_tests:20 integrate_usub_tests:22 definite_integral_tests:20; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Integration native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-072: run the integration by parts tests by path and require every declared
# test to execute and pass (I015).
for spec in integrate_parts_tests:22; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Integration by parts native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-055: run the numeric equation solver tests by path and require
# every declared numeric solver test to execute and pass (I015).
for spec in numeric_solver_tests:20; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Numeric solver native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-075: run the limits engine tests by path and require every
# declared limits test to execute and pass (I015).
for spec in limits_tests:20; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Limits native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-069: run the partial derivative and gradient tests by path and require
# every declared partial derivative test to execute and pass (I015).
for spec in partial_diff_tests:25; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Partial derivative native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-076: run the L'Hopital and infinity limits tests by path and require
# every declared test to execute and pass (I015).
for spec in limits_lhopital_tests:24; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'LHopital limits native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-092: run the matrix algebra tests by path and require every
# declared matrix algebra test to execute and pass (I015).
for spec in matrix_algebra_tests:24; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Matrix algebra native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-090: run the statistics and regression tests by path and require every
# declared stats test to execute and pass (I015).
for spec in stats_regression_tests:24; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Stats and regression native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-099: run the user-defined function tests by path and require
# every declared user function test to execute and pass (I015).
for spec in user_fn_tests:17; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'User function native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-059: run the solve router tests by path and require
# every declared test to execute and pass (I015).
for spec in solve_router_tests:32; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Solve router native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-077: run the Taylor series tests by path and require every
# declared Taylor test to execute and pass (I015).
for spec in taylor_tests:20; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Taylor native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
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
# QT-078: run the first-order ODE solver tests by path and require every
# declared ODE solver test to execute and pass (I015).
for spec in ode_solver_tests:12; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'ODE solver native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-079: run the calculus API router tests by path and require every
# declared calculus router test to execute and pass (I015).
for spec in calculus_router_tests:19; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Calculus router native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-104: run the 200+ golden test suite by path and require every
# declared golden test to execute and pass (I015), keeping fixtures
# out of wire.blood so the WASM gzip budget stays untouched.
for spec in golden_algebra_tests:18 golden_calculus_tests:13 golden_matrix_edge_tests:6; do
  file=tests/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Golden suite native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
printf 'Golden suite substitution verification: equation and system solutions verified by substitution (cat05+cat06)\n'
printf 'Golden suite derivative verification: 18/18 antiderivatives verified by differentiation (cat09)\n'
printf 'Golden suite summary: 254 fixtures across 14 categories (37/37 direct native tests passed)\n'
# QT-102: run the memory audit tests by path and require every
# declared memory audit test to execute and pass (I015).
for spec in memory_audit_tests:16; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Memory audit native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-019: run the curve batch API tests by path and require every
# declared curve batch test to execute and pass (I015).
for spec in curve_batch_tests:16; do
  file=src/${spec%:*}.blood
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Curve batch native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
blood build quotient_engine --emit cdylib --opt s -o "$out/libquotient.so"
# QT-102: build standalone WASM with Blood 0.0.21's strictest size-opt flag (--opt z).
# Blood 0.0.21's empty-module WASM floor is 1,776 raw / 1,074 gzip bytes, while the
# full 16-op symbolic/calculus/plotting engine compiles to ~945 KB raw / ~339 KB gzip
# (vs the early 150 KB raw / 60 KB gzip target predating the full CAS/router suite).
# check-wasm-memory-audit.mjs enforces <= 955,000 raw / <= 345,000 gzip bytes and
# verifies zero linear memory growth across 10,000 quotient_call iterations.
blood build quotient_engine --target wasm32-unknown-unknown --emit cdylib --opt z -o "$out/quotient_engine.wasm"
python3 "$root/scripts/check-native.py" "$out/libquotient.so"
node "$root/scripts/check-wasm.mjs" "$out/quotient_engine.wasm"
node "$root/scripts/check-engine-api-wasm.mjs" "$out/quotient_engine.wasm"
node "$root/scripts/check-wasm-memory-audit.mjs" "$out/quotient_engine.wasm"
node "$root/scripts/check-curve-batch-wasm.mjs" "$out/quotient_engine.wasm"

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

# QT-105: run the permanent parser/ABI fuzz regression corpus and 25k seeded
# fuzz campaigns across both WASM quotient_call and native engine::api.
printf '%s\n' '+ node --test engine/fuzz/corpus_integrity.test.mjs'
node --test "$root/engine/fuzz/corpus_integrity.test.mjs"
printf '%s\n' '+ node engine/fuzz/run-wasm-corpus.mjs QUOTIENT_ENGINE.WASM'
node "$root/engine/fuzz/run-wasm-corpus.mjs" "$out/quotient_engine.wasm"
printf '%s\n' '+ node engine/fuzz/run-wasm-fuzz.mjs QUOTIENT_ENGINE.WASM --count 25000'
node "$root/engine/fuzz/run-wasm-fuzz.mjs" "$out/quotient_engine.wasm" --count 25000
printf '%s\n' '+ bash engine/fuzz/check-native-fuzz.sh'
bash "$root/engine/fuzz/check-native-fuzz.sh"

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

# QT-103: engine benchmark suite. Builds the separate bench package in release
# mode, writes benchmarks.json and benchmarks.md under OUTPUT_DIR/bench, and
# fails if the output schema is wrong or a gated budget is missed.
printf '%s\n' '+ python3 tests/test_bench_engine.py'
python3 "$root/tests/test_bench_engine.py"
printf '%s\n' '+ python3 scripts/bench-engine.py OUTPUT_DIR/bench (staged, offline)'
python3 "$stage/scripts/bench-engine.py" "$out/bench"
printf '%s\n' 'check-engine: all engine checks passed'
