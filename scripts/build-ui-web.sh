#!/usr/bin/env bash
# Builds the ui.web prototype into build/ui-web (or $1): Blood Wasm surface
# plus the pinned Blood 0.0.21 browser host files, hash verified.
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
out=${1:-"$root/build/ui-web"}
mkdir -p -- "$out"
out=$(cd -- "$out" && pwd -P)
revision=37743b769c9addf5c6ed0357caede6d6e8979992
base="https://raw.githubusercontent.com/anomalyco/blood/$revision"

fetch() {
    # fetch <repo-path> <output-name> <sha256>
    curl -q --proto '=https' --tlsv1.2 --fail --silent --show-error --location \
        --max-redirs 5 --connect-timeout 20 --max-time 120 --retry 2 \
        --output "$out/$2" -- "$base/$1"
    printf '%s  %s\n' "$3" "$out/$2" | sha256sum -c - >/dev/null
}

fetch pkg/ui/web/js/abi.js abi.js ff47e49d6c031cc4cb4e78885b7e9fc6a2dcb57ceb7acba3bfd9a8fffb0c5517
fetch pkg/ui/web/js/trap.js trap.js b15b8615350ac233ab4683d7dc1cffe09e19bb938b9bd2dbac726eed774de260
fetch pkg/ui/web/js/host.js host.js 8be8991608d6307725a47dd97792fc27e83b834d60de2e35592cbc8a1c5228af
fetch pkg/ui/web/js/window.js window.js 32179fdb53d4eb597748ff8c8f00b2542c4fe3a924528a3a62f49ff55e92b5ee
fetch pkg/ui/web/js/render.js render.js 20dca839962ba1ddf5097067c69b02c4d12247c10598074306f79420e5064f3e
fetch pkg/ui/web/js/editor.js editor.js 4d91aab651ea47ae55c2888cb21154d05db535785e6ea256674937c2bc4b0cd3
fetch pkg/ui/linux/shaders.wgsl.inc ui.wgsl ca6fe22d75da5661a29075faae152e68fc44f506eb202bf587656900af1635c7

cd -- "$root"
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
