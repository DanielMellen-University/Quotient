#!/usr/bin/env bash
# UI checks (QT-009 spike, QT-010 design, QT-011 shell, QT-013 typesetter, QT-028 viewport, QT-029 graph grid, QT-030 interaction, QT-031 curve renderer, QT-032 implicit renderer, QT-037 polar grid & viewport controls, QT-036 hover crosshair, QT-083 tangent and secant explorer): type check, unit tests, ui.web bundle build with the
# 4 MB gzipped budget, and a Linux desktop build that is run headless.
# Desktop exit 2 (no window could open) is expected without wgpu-native
# and a display; exit 0 is a clean close. Anything else fails.
set -euo pipefail

if [[ $# -gt 1 ]]; then
  echo "usage: bash scripts/check-ui.sh [OUTPUT_DIR]" >&2
  exit 2
fi
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
out=${1:-"$root/build/ui-check"}
mkdir -p -- "$out"
out=$(cd -- "$out" && pwd -P)

# UI dependencies are fetched at the pinned Blood release tag and verified
# against package.lock, so this step cannot run offline like the engine.
unset BLOOD_OFFLINE
export BLOOD_TOOLCHAIN_AUTO=0 BLOOD_CALLS=off
export UI_CLANG=${UI_CLANG:-${BLOOD_CC:-$(command -v clang)}}
export BLOOD_CC="$root/scripts/clang-ui.py"

cd -- "$root"
python3 scripts/design_golden.py --check
python3 tests/test_design_golden.py
python3 tests/test_web_host_shortcuts.py
python3 scripts/shell_golden.py --check
python3 scripts/typeset_golden.py --check
python3 scripts/graph_grid_golden.py --check
python3 scripts/polar_controls_golden.py --check
python3 scripts/curve_renderer_golden.py --check
python3 scripts/poi_overlay_golden.py --check
python3 scripts/hover_crosshair_golden.py --check
python3 scripts/implicit_renderer_golden.py --check
python3 scripts/area_overlay_golden.py --check
python3 scripts/perf_hud_golden.py --check
python3 scripts/tangent_explorer_golden.py --check
python3 scripts/graph_export_golden.py --check
# QT-012: math input goldens for focused, valid, and error states.
python3 tests/test_math_input_golden.py
# QT-033: 4-expression left rail goldens in light and dark modes.
python3 tests/test_expression_rail_golden.py
# QT-089: function data table goldens in light and dark modes.
python3 tests/test_data_tables_golden.py
# QT-038: domain restriction and piecewise endpoint goldens in light and dark modes.
python3 tests/test_domain_piecewise_golden.py
# QT-091: table regression goldens in light and dark modes.
python3 tests/test_table_regression_golden.py
# QT-034: parameter slider row goldens in light and dark modes.
python3 tests/test_parameter_sliders_golden.py
# QT-060: Solve tab empty and solved goldens in light and dark modes.
python3 tests/test_solve_tab_golden.py
# QT-063: math keypad open drawer goldens in light and dark modes.
python3 tests/test_math_keypad_golden.py
# QT-081: Solve tab calculus chips, parameter pills, and result goldens in light and dark modes.
python3 tests/test_solve_calculus_golden.py
# QT-061: step viewer quadratic solution goldens in light and dark modes.
python3 tests/test_step_viewer_golden.py
# QT-093: matrix editor grid and inverse step goldens in light and dark modes.
python3 tests/test_matrix_editor_golden.py
# QT-064: number-line interval visualizer goldens for bounded and union intervals in light and dark modes.
python3 tests/test_interval_visualizer_golden.py
# QT-086: Solve-to-Graph linked graph goldens in light and dark modes.
python3 tests/test_solve_to_graph_golden.py
# QT-082: calculus step card goldens for u-substitution and integration by parts in light and dark modes.
python3 tests/test_calculus_step_cards_golden.py
# QT-087: Graph-to-Solve contextual curve action bar goldens in light and dark modes.
python3 tests/test_graph_to_solve_golden.py
# QT-098: split-screen Solve + Graph workspace goldens at 1440x900 in light and dark modes.
python3 tests/test_split_screen_golden.py
# QT-094: Notebooks & History drawer goldens in light and dark modes.
python3 tests/test_workspace_persistence_golden.py
# QT-101: curated example gallery modal goldens in light and dark modes.
python3 tests/test_example_gallery_golden.py
blood check ui/
BLOOD_NO_VERDICT_CACHE=1 blood test --engine native ui/
# QT-013 / QT-080: run the math typesetter v1 and v2 tests by path and require
# every declared typesetter test to execute and pass (I015).
for spec in typeset_tests:27 typeset_v2_tests:22; do
  file="ui/${spec%%:*}.blood"
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" | tee "$log"
  grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log"
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log"
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1'
  done
  printf 'Typeset native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-028, QT-029 and QT-030: run the viewport state, graph grid and graph interaction tests by path and require every
# declared test to execute and pass (I015).
cd -- "$root/ui"
# Direct native UI test specs run in parallel with a bounded worker pool
# of up to $(nproc) jobs (UI_TEST_JOBS overrides it). Each spec writes
# $out/test-<name>.log, and the same I015 checks run on every log after
# all workers finish. Output is printed in spec order.
direct_specs="design_tests:14 shell_tests:11 model_tests:4 showcase_tests:2 components_tests:4 viewport_state_tests:20 graph_grid_tests:25 graph_interaction_tests:30 polar_controls_tests:28 curve_renderer_tests:22 poi_overlay_tests:23 hover_crosshair_tests:27 implicit_renderer_tests:20 area_overlay_tests:26 geometry_cache_tests:10 perf_hud_tests:12 perf_bench_tests:2 tangent_explorer_tests:30 graph_export_tests:29 math_input_tests:26 expression_rail_tests:26 data_tables_tests:18 domain_piecewise_tests:25 table_regression_tests:17 parameter_sliders_tests:27 solve_tab_tests:24 solve_calculus_tests:23 step_viewer_tests:16 math_keypad_tests:12 workspace_state_tests:26 matrix_editor_tests:14 interval_visualizer_tests:31 solve_to_graph_tests:22 calculus_step_cards_tests:24 graph_to_solve_tests:28 workspace_persistence_tests:24 url_json_share_tests:25 example_gallery_tests:23 split_screen_tests:29"
jobs=${UI_TEST_JOBS:-$(nproc)}
if ! [[ "$jobs" =~ ^[1-9][0-9]*$ ]]; then jobs=1; fi

run_direct_spec() {
  local spec=$1
  local file="${spec%%:*}.blood"
  local minimum=${spec#*:}
  local count namespace log status=0
  local -a names=()
  count=$(grep -c '^test "' "$file") || status=1
  if [[ $status -eq 0 ]] && ! test "$count" -ge "$minimum"; then status=1; fi
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-${spec%%:*}.log"
  printf '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output %s\n' "$file" > "$log"
  BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output "$file" >> "$log" 2>&1 || status=1
  if [[ $status -eq 0 ]]; then
    grep -Eq "^ok listed=0 picked=$count executed=$count passed=$count failed=0 skipped=0 refused=0[[:space:]]*$" "$log" || status=1
  fi
  if [[ $status -eq 0 ]]; then
    for name in "${names[@]}"; do
      grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log" || status=1
      grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1' || status=1
    done
  fi
  printf '%s\n' "$status" > "$out/test-${spec%%:*}.status"
}

running=0
for spec in $direct_specs; do
  # The pan/zoom p95 budget is wall-clock time, so perf_bench_tests runs
  # alone after the pool instead of competing with other specs for CPU.
  if [[ "$spec" == perf_bench_tests:* ]]; then continue; fi
  rm -f "$out/test-${spec%%:*}.status"
  run_direct_spec "$spec" &
  running=$((running + 1))
  if [[ $running -ge $jobs ]]; then
    wait -n || true
    running=$((running - 1))
  fi
done
wait

# Concurrent blood test requests can supersede each other's K2 test
# selection. A superseded spec ran nothing, so rerun it alone, and keep
# the same I015 checks on the rerun.
for spec in $direct_specs; do
  log="$out/test-${spec%%:*}.log"
  tries=0
  while [[ -f "$log" ]] && grep -Fq 'superseded K2 test selection' "$log" && [[ $tries -lt 3 ]]; do
    tries=$((tries + 1))
    printf 'Rerunning %s alone after a superseded test selection (attempt %s)\n' "${spec%%:*}.blood" "$tries"
    run_direct_spec "$spec"
  done
done

for spec in $direct_specs; do
  if [[ "$spec" == perf_bench_tests:* ]]; then
    rm -f "$out/test-${spec%%:*}.status"
    run_direct_spec "$spec"
  fi
done

failed=0
for spec in $direct_specs; do
  file="${spec%%:*}.blood"
  log="$out/test-${spec%%:*}.log"
  status_file="$out/test-${spec%%:*}.status"
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  if [[ -f "$log" ]]; then cat "$log"; fi
  label='Viewport state'
  if [[ "$file" == design_tests.blood ]]; then label='Design'; fi
  if [[ "$file" == shell_tests.blood ]]; then label='Shell'; fi
  if [[ "$file" == components_tests.blood ]]; then label='Components'; fi
  if [[ "$file" == showcase_tests.blood ]]; then label='Showcase'; fi
  if [[ "$file" == model_tests.blood ]]; then label='Model'; fi
  if [[ "$file" == graph_grid_tests.blood ]]; then label='Graph grid'; fi
  if [[ "$file" == graph_interaction_tests.blood ]]; then label='Graph interaction'; fi
  if [[ "$file" == polar_controls_tests.blood ]]; then label='Polar controls'; fi
  if [[ "$file" == curve_renderer_tests.blood ]]; then label='Curve renderer'; fi
  if [[ "$file" == poi_overlay_tests.blood ]]; then label='POI overlay'; fi
  if [[ "$file" == hover_crosshair_tests.blood ]]; then label='Hover crosshair'; fi
  if [[ "$file" == implicit_renderer_tests.blood ]]; then label='Implicit renderer'; fi
  if [[ "$file" == area_overlay_tests.blood ]]; then label='Area overlay'; fi
  if [[ "$file" == geometry_cache_tests.blood ]]; then label='Geometry cache'; fi
  if [[ "$file" == perf_hud_tests.blood ]]; then label='Perf HUD'; fi
  if [[ "$file" == perf_bench_tests.blood ]]; then label='Graph perf'; fi
  if [[ "$file" == tangent_explorer_tests.blood ]]; then label='Tangent explorer'; fi
  if [[ "$file" == graph_export_tests.blood ]]; then label='Graph export'; fi
  if [[ "$file" == math_input_tests.blood ]]; then label='Math input'; fi
  if [[ "$file" == expression_rail_tests.blood ]]; then label='Expression rail'; fi
  if [[ "$file" == data_tables_tests.blood ]]; then label='Data tables'; fi
  if [[ "$file" == domain_piecewise_tests.blood ]]; then label='Domain piecewise'; fi
  if [[ "$file" == table_regression_tests.blood ]]; then label='Table regression'; fi
  if [[ "$file" == parameter_sliders_tests.blood ]]; then label='Parameter sliders'; fi
  if [[ "$file" == solve_tab_tests.blood ]]; then label='Solve tab'; fi
  if [[ "$file" == math_keypad_tests.blood ]]; then label='Math keypad'; fi
  if [[ "$file" == solve_calculus_tests.blood ]]; then label='Solve calculus'; fi
  if [[ "$file" == step_viewer_tests.blood ]]; then label='Step viewer'; fi
  if [[ "$file" == workspace_state_tests.blood ]]; then label='Workspace state'; fi
  if [[ "$file" == matrix_editor_tests.blood ]]; then label='Matrix editor'; fi
  if [[ "$file" == interval_visualizer_tests.blood ]]; then label='Interval visualizer'; fi
  if [[ "$file" == solve_to_graph_tests.blood ]]; then label='Solve to graph'; fi
  if [[ "$file" == calculus_step_cards_tests.blood ]]; then label='Calculus step cards'; fi
  if [[ "$file" == graph_to_solve_tests.blood ]]; then label='Graph to Solve'; fi
  if [[ "$file" == workspace_persistence_tests.blood ]]; then label='Workspace persistence'; fi
  if [[ "$file" == url_json_share_tests.blood ]]; then label='URL JSON share'; fi
  if [[ "$file" == example_gallery_tests.blood ]]; then label='Example gallery'; fi
  if [[ ! -f "$status_file" || "$(cat "$status_file")" != 0 ]]; then
    printf 'Direct native checks failed: %s\n' "$file" >&2
    failed=1
    continue
  fi
  if [[ "$file" == split_screen_tests.blood ]]; then label='Split screen'; fi
  printf '%s native direct coverage: %s %s/%s\n' "$label" "$file" "${#names[@]}" "${#names[@]}"
done
if [[ $failed -ne 0 ]]; then
  printf 'one or more direct native UI test specs failed\n' >&2
  exit 1
fi
cd -- "$root"
bash scripts/build-ui-web.sh "$out/web"
# QT-106: native 20-curve pan/zoom p95 budget, plus the headless browser HUD
# and pan/zoom harness when Chrome or Chromium is installed.
node scripts/check-graph-perf.mjs "$out/web"
blood build quotient_ui.main -o "$out/quotient-ui"
set +e
timeout 10 "$out/quotient-ui"
code=$?
set -e
printf 'desktop exit %s (0 clean close, 2 no window headless)\n' "$code"
if [[ $code -ne 0 && $code -ne 2 ]]; then
  printf 'unexpected desktop exit code %s\n' "$code" >&2
  exit 1
fi
