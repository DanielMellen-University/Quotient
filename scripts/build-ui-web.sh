#!/usr/bin/env bash
# Builds the ui.web prototype into build/ui-web (or $1): Blood Wasm surface
# plus the vendored Blood 0.0.21 browser host files in ui/web/host.
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
out=${1:-"$root/build/ui-web"}
mkdir -p -- "$out"
out=$(cd -- "$out" && pwd -P)
# Host files are vendored under ui/web/host at the pinned Blood revision.
cp -- "$root/ui/web/host/"{abi.js,trap.js,host.js,window.js,render.js,editor.js,ui.wgsl} "$out/"

cd -- "$root"
export UI_WASM_LD=${UI_WASM_LD:-${BLOOD_WASM_LD:-$(command -v wasm-ld)}}
export BLOOD_WASM_LD="$root/scripts/wasm-ld-ui.py"
blood build quotient_ui --target wasm32-unknown-unknown --emit cdylib --opt s \
    -o "$out/surface.wasm"
cp -- "$root/ui/web/index.html" "$out/index.html"

total=0
for f in "$out"/*; do
    size=$(gzip -c -- "$f" | wc -c)
    printf 'gzip %s %s\n' "$size" "$(basename -- "$f")"
    total=$((total + size))
done
printf 'gzip total %s bytes (budget 4194304)\n' "$total"
if [[ $total -gt 4194304 ]]; then
    printf 'ui.web bundle exceeds the 4 MB gzipped budget\n' >&2
    exit 1
fi
