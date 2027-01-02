#!/usr/bin/env bash
# UI checks (QT-116 error-message audit, QT-009 spike, QT-010 design, QT-011 shell, QT-013 typesetter, QT-028 viewport, QT-029 graph grid, QT-030 interaction, QT-031 curve renderer, QT-032 implicit renderer, QT-037 polar grid & viewport controls, QT-036 hover crosshair, QT-083 tangent and secant explorer): type check, unit tests, ui.web bundle build with the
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

version=$(blood --version)
case "$version" in
  "blood 0.0.21" | "blood 0.0.21 "*) ;;
  *) printf 'Expected Blood 0.0.21, got %s\n' "$version" >&2; exit 1 ;;
esac

cd -- "$root"
printf '%s\n' '+ blood pkg fetch'
blood pkg fetch
python3 "$root/scripts/optimize-wasm.py" --fetch
python3 scripts/design_golden.py --check
python3 scripts/check-media.py
python3 tests/test_design_golden.py
python3 tests/test_web_host_shortcuts.py
python3 tests/test_web_app_theme.py
node --test tests/web-app.test.mjs
node --test tests/pack-loader.test.mjs
# QT-138: pinned bottom action bar.
node --test tests/keyboard-actions.test.mjs
# QT-132: operation registry unit tests.
node --test ui/web/app/tests/operation-registry.test.mjs
# QT-147: See All subjects, applicability, and palette commands.
node --test ui/web/app/tests/see-all-menu.test.mjs
# QT-125: structured math document model unit tests. The core pack built by
# check-engine sits next to this output directory and checks parser acceptance.
core_pack="$(dirname -- "$out")/quotient_core.wasm"
if [[ ! -f "$core_pack" ]]; then
    core_pack="$out/quotient_core.wasm"
    printf '%s\n' '+ blood build quotient_core --target wasm32-unknown-unknown --emit cdylib --opt z -o OUTPUT_DIR/quotient_core.wasm'
    BLOOD_WASM_LD="$root/scripts/wasm-ld-algebra.sh" blood build quotient_core --target wasm32-unknown-unknown --emit cdylib --opt z -o "$core_pack"
    python3 "$root/scripts/optimize-wasm.py" "$core_pack"
fi
# QT-133: wire protocol v2 host codec tests, with live core pack round trips.
if [[ -f "$core_pack" ]]; then
  QUOTIENT_CORE_WASM="$core_pack" node --test ui/web/app/tests/wire-v2.test.mjs
else
  node --test ui/web/app/tests/wire-v2.test.mjs
fi
if [[ -f "$core_pack" ]]; then
  QUOTIENT_CORE_WASM="$core_pack" node --test tests/math-doc.test.mjs
else
  node --test tests/math-doc.test.mjs
fi
# QT-134: WYSIWYG math editor rendering and typing conversion.
node --test ui/web/app/tests/math-editor.test.mjs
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
# QT-062: answer controls result card goldens in light and dark modes.
python3 tests/test_answer_controls_golden.py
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
# QT-097: settings popover goldens in light and dark modes.
python3 tests/test_settings_drawer_golden.py
# QT-100: command palette goldens in light and dark modes.
python3 tests/test_command_palette_golden.py
# QT-088: Taylor comparison slider goldens for sin(x) with T_5(x) in light and dark modes.
python3 scripts/taylor_slider_golden.py --check
# QT-110: mobile 390x844 Solve and Graph goldens in light and dark modes.
python3 tests/test_mobile_responsive_golden.py
# QT-109: onboarding hint bar and shortcut sheet goldens in light and dark modes.
python3 tests/test_onboarding_golden.py
# QT-108: visual polish board goldens and the 12 key screens in light and dark modes.
python3 tests/test_visual_polish_golden.py
# QT-107: WCAG 2.1 AA contrast audit of the light, dark, and high-contrast palettes.
python3 scripts/check-contrast.py
python3 tests/test_contrast_audit.py
# QT-097: settings drawer tests live in tests/settings_drawer_tests.blood.
# Blood only loads test files inside the ui package, so copy the file in
# before the single ui/ run, remove the copy afterwards, and require every
# declared test to appear as a direct native pass in that run (I015).
settings_copy="$root/ui/settings_drawer_tests.blood"
if [[ -e "$settings_copy" ]]; then
  printf 'refusing to overwrite %s\n' "$settings_copy" >&2
  exit 1
fi
trap 'rm -f -- "$settings_copy"' EXIT
cp -- tests/settings_drawer_tests.blood "$settings_copy"
blood check ui/
printf '%s\n' '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output ui/'
BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output ui/ 2>&1 | tee "$out/test-ui-all.log"
grep -Eq '^ok listed=0 picked=[1-9][0-9]* executed=[1-9][0-9]* passed=[1-9][0-9]* failed=0 skipped=0 refused=0[[:space:]]*$' "$out/test-ui-all.log"

require_ui_tests() {
  local file=$1
  local log=$2
  local namespace name
  local -a names=()
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  for name in "${names[@]}"; do
    grep -Fxq "${namespace}.${name} (depth 0, Direct) native" "$log" || return 1
    grep -A1 -Fx "${namespace}.${name} (depth 0, Direct) native" "$log" | grep -Fxq '  pass cases=1' || return 1
  done
}
# QT-013 / QT-080: run the math typesetter v1 and v2 tests by path and require
# every declared typesetter test to execute and pass (I015).
for spec in typeset_tests:27 typeset_v2_tests:22; do
  file="ui/${spec%%:*}.blood"
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
  test "$count" -ge "$minimum"
  namespace=$(sed -n 's/^namespace //p' "$file")
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  log="$out/test-ui-all.log"
  require_ui_tests "$file" "$log"
  printf 'Typeset native direct coverage: %s %s/%s\n' "$file" "${#names[@]}" "${#names[@]}"
done
# QT-028, QT-029 and QT-030: run the viewport state, graph grid and graph interaction tests by path and require every
# declared test to execute and pass (I015).
cd -- "$root/ui"
direct_specs="design_tests:14 shell_tests:11 model_tests:4 showcase_tests:2 components_tests:4 viewport_state_tests:20 graph_grid_tests:25 graph_interaction_tests:30 polar_controls_tests:28 curve_renderer_tests:22 poi_overlay_tests:23 hover_crosshair_tests:27 implicit_renderer_tests:20 area_overlay_tests:26 geometry_cache_tests:10 perf_hud_tests:12 perf_bench_tests:2 tangent_explorer_tests:30 graph_export_tests:29 math_input_tests:26 expression_rail_tests:26 data_tables_tests:18 domain_piecewise_tests:25 table_regression_tests:17 parameter_sliders_tests:27 solve_tab_tests:24 solve_calculus_tests:23 step_viewer_tests:16 math_keypad_tests:12 workspace_state_tests:26 matrix_editor_tests:14 interval_visualizer_tests:31 solve_to_graph_tests:22 calculus_step_cards_tests:24 graph_to_solve_tests:28 workspace_persistence_tests:24 url_json_share_tests:25 example_gallery_tests:23 split_screen_tests:29 settings_drawer_tests:31 command_palette_tests:33 taylor_slider_tests:23 mobile_responsive_tests:23 answer_controls_tests:18 onboarding_tests:29 visual_polish_tests:20 a11y_tests:34 error_messages_tests:17 web_bridge_tests:11"
# Direct native UI specs are already executed by the single ui/ run above.
# Check each declared test in that log. perf_bench_tests runs alone so its
# wall-clock p95 measurement is not competing with the rest of the suite.
printf '%s\n' '+ BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output perf_bench_tests.blood'
BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output perf_bench_tests.blood 2>&1 | tee "$out/test-perf_bench_tests.log"
grep -Eq '^ok listed=0 picked=[1-9][0-9]* executed=[1-9][0-9]* passed=[1-9][0-9]* failed=0 skipped=0 refused=0[[:space:]]*$' "$out/test-perf_bench_tests.log"

failed=0
for spec in $direct_specs; do
  file="${spec%%:*}.blood"
  log="$out/test-ui-all.log"
  if [[ "$file" == perf_bench_tests.blood ]]; then log="$out/test-perf_bench_tests.log"; fi
  mapfile -t names < <(sed -n 's/^test "\([^"]*\)" {$/\1/p' "$file")
  minimum=${spec#*:}
  count=$(grep -c '^test "' "$file")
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
  if ! test "$count" -ge "$minimum" || ! require_ui_tests "$file" "$log"; then
    printf 'Direct native checks failed: %s\n' "$file" >&2
    failed=1
    continue
  fi
  if [[ "$file" == split_screen_tests.blood ]]; then label='Split screen'; fi
  if [[ "$file" == settings_drawer_tests.blood ]]; then label='Settings drawer'; fi
  if [[ "$file" == command_palette_tests.blood ]]; then label='Command palette'; fi
  if [[ "$file" == taylor_slider_tests.blood ]]; then label='Taylor slider'; fi
  if [[ "$file" == mobile_responsive_tests.blood ]]; then label='Mobile responsive'; fi
  if [[ "$file" == answer_controls_tests.blood ]]; then label='Answer controls'; fi
  if [[ "$file" == onboarding_tests.blood ]]; then label='Onboarding'; fi
  if [[ "$file" == visual_polish_tests.blood ]]; then label='Visual polish'; fi
  if [[ "$file" == a11y_tests.blood ]]; then label='Accessibility'; fi
  if [[ "$file" == error_messages_tests.blood ]]; then label='Error messages'; fi
  if [[ "$file" == web_bridge_tests.blood ]]; then label='Web bridge'; fi
  printf '%s native direct coverage: %s %s/%s\n' "$label" "$file" "${#names[@]}" "${#names[@]}"
done
if [[ $failed -ne 0 ]]; then
  printf 'one or more direct native UI test specs failed\n' >&2
  exit 1
fi
cd -- "$root"
rm -f -- "$settings_copy"
trap - EXIT
bash scripts/build-ui-web.sh "$out/web"
# QT-106: native 20-curve pan/zoom p95 budget, plus the headless browser HUD
# and pan/zoom harness when Chrome or Chromium is installed.
if [[ -n "${CHROME_BIN:-}" ]] || [[ -x /usr/bin/google-chrome ]]; then
  node --test tests/chrome-launcher.test.mjs
fi
node scripts/check-graph-perf.mjs "$out/web"
# QT-112: headless Chrome end-to-end smoke journey against the built
# production ui.web bundle, failing on any page error, console error, or
# WASM trap.
# QT-120 covers the /Quotient/ Pages prefix, QT-134 the math editor, and
# QT-138 the pinned actions. Every suite runs against the same production bundle.
node scripts/check-browser-parallel.mjs "$out/web" "$out/browser-checks"

# QT-121: algebra pack parity through the pack loader, served from packs/.
printf '%s\n' '+ node scripts/check-algebra-pack.mjs WEB/packs/quotient_algebra.wasm QUOTIENT_ENGINE.WASM WEB/packs/quotient_core.wasm'
engine_wasm="$(dirname -- "$out")/quotient_engine.wasm"
if [[ ! -f "$engine_wasm" ]]; then
    engine_wasm="$out/quotient_engine.wasm"
    BLOOD_WASM_LD="$root/scripts/wasm-ld-algebra.sh" blood build quotient_engine --target wasm32-unknown-unknown --emit cdylib --opt z -o "$engine_wasm"
    python3 "$root/scripts/optimize-wasm.py" "$engine_wasm"
fi
node "$root/scripts/check-algebra-pack.mjs" "$out/web/packs/quotient_algebra.wasm" "$engine_wasm" "$out/web/packs/quotient_core.wasm"

# QT-122: calculus pack parity through the pack loader, served from packs/.
printf '%s\n' '+ node scripts/check-calculus-pack.mjs WEB/packs/quotient_calculus.wasm QUOTIENT_ENGINE.WASM WEB/packs/quotient_core.wasm'
node "$root/scripts/check-calculus-pack.mjs" "$out/web/packs/quotient_calculus.wasm" "$engine_wasm" "$out/web/packs/quotient_core.wasm"

# QT-123: graph pack plot parity and 20-curve redraw p95 through the pack
# loader, served from packs/.
printf '%s\n' '+ node scripts/check-graph2d-pack.mjs WEB/packs/quotient_graph2d.wasm QUOTIENT_ENGINE.WASM WEB/packs/quotient_core.wasm'
node "$root/scripts/check-graph2d-pack.mjs" "$out/web/packs/quotient_graph2d.wasm" "$engine_wasm" "$out/web/packs/quotient_core.wasm"

# QT-265: linalg pack matrix parity through the pack loader, served from packs/.
printf '%s\n' '+ node scripts/check-linalg-pack.mjs WEB/packs/quotient_linalg.wasm QUOTIENT_ENGINE.WASM WEB/packs/quotient_core.wasm'
node "$root/scripts/check-linalg-pack.mjs" "$out/web/packs/quotient_linalg.wasm" "$engine_wasm" "$out/web/packs/quotient_core.wasm"

# QT-152: rewrite topic pack through the pack loader, served from packs/.
printf '%s\n' '+ node scripts/check-rewrite-pack.mjs WEB/packs/quotient_rewrite.wasm QUOTIENT_ENGINE.WASM WEB/packs/quotient_core.wasm'
node "$root/scripts/check-rewrite-pack.mjs" "$out/web/packs/quotient_rewrite.wasm" "$engine_wasm" "$out/web/packs/quotient_core.wasm"
# QT-124: report the shipped packs, first-paint download, and whole web bundle.
printf '%s\n' '+ node scripts/size-report.mjs --web WEB QUOTIENT_ENGINE.WASM'
node "$root/scripts/size-report.mjs" --web "$out/web" "$engine_wasm"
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
