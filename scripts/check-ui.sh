#!/usr/bin/env bash
# UI checks (QT-009 spike, QT-010 design, QT-011 shell, QT-012 math input), own CI step since the I016 split:
# pinned package fetch, type check, unit tests, ui.web bundle build with the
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
# Fetch the pinned Blood UI packages here (I016): the engine check no
# longer fetches them, so this script owns its own dependencies.
printf '%s\n' '+ blood pkg fetch'
blood pkg fetch
printf '%s\n' '+ python3 scripts/design_golden.py --check'
python3 scripts/design_golden.py --check
printf '%s\n' '+ python3 tests/test_design_golden.py'
python3 tests/test_design_golden.py
printf '%s\n' '+ python3 scripts/shell_golden.py --check'
python3 scripts/shell_golden.py --check
printf '%s\n' '+ python3 scripts/math_input_golden.py --check'
python3 scripts/math_input_golden.py --check
printf '%s\n' '+ python3 tests/test_math_input_golden.py'
python3 tests/test_math_input_golden.py
blood check ui/
BLOOD_NO_VERDICT_CACHE=1 blood test --engine native ui/
bash scripts/build-ui-web.sh "$out/web"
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
printf '%s\n' 'check-ui: all UI checks passed'
