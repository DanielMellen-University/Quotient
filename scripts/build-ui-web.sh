#!/usr/bin/env bash
# Builds the ui.web app into build/ui-web (or $1): the Blood Wasm module
# with the engine bridge plus the web app files in ui/web/app.
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
out=${1:-"$root/build/ui-web"}
mkdir -p -- "$out"
out=$(cd -- "$out" && pwd -P)
cp -- "$root/ui/web/app/"{app.js,engine.js,graph.js,mathfmt.js,solve.js,pack-loader.js,operation-registry.js,operations-data.js,operations-ui.js,math-doc.js,math-edit.js,math-serialize.js,math-linear.js,math-templates.js,math-render.js,math-typing.js,math-editor.js,keyboard-panel.js,keyboard-actions.js,graph-rail.js,app.css,graph3d-entry.js,graph3d-ui.js,graph3d-render.js,graph3d-camera.js,graph3d-scene.js,graph3d-labels.js,graph3d.css} "$out/"

cd -- "$root"
export UI_WASM_LD=${UI_WASM_LD:-${BLOOD_WASM_LD:-$(command -v wasm-ld)}}
export BLOOD_WASM_LD="$root/scripts/wasm-ld-ui.py"
blood build quotient_ui --target wasm32-unknown-unknown --emit cdylib --opt s \
    -o "$out/surface.wasm"
python3 "$root/scripts/optimize-wasm.py" "$out/surface.wasm"
cp -- "$root/ui/web/index.html" "$out/index.html"
# The core pack is served next to index.html under packs/ (relative paths).
mkdir -p -- "$out/packs"
if [[ -f "$root/build/engine/quotient_core.wasm" ]]; then
    cp -- "$root/build/engine/quotient_core.wasm" "$out/packs/quotient_core.wasm"
else
    BLOOD_WASM_LD="$root/scripts/wasm-ld-algebra.sh" blood build quotient_core --target wasm32-unknown-unknown --emit cdylib --opt z -o "$out/packs/quotient_core.wasm"
    python3 "$root/scripts/optimize-wasm.py" "$out/packs/quotient_core.wasm"
fi
# The algebra pack is served from the same relative packs/ directory.
if [[ -f "$root/build/engine/quotient_algebra.wasm" ]]; then
    cp -- "$root/build/engine/quotient_algebra.wasm" "$out/packs/quotient_algebra.wasm"
else
    BLOOD_WASM_LD="$root/scripts/wasm-ld-algebra.sh" blood build quotient_algebra --target wasm32-unknown-unknown --emit cdylib --opt z -o "$out/packs/quotient_algebra.wasm"
    python3 "$root/scripts/optimize-wasm.py" "$out/packs/quotient_algebra.wasm"
fi
# The calculus pack is served from the same relative packs/ directory.
if [[ -f "$root/build/engine/quotient_calculus.wasm" ]]; then
    cp -- "$root/build/engine/quotient_calculus.wasm" "$out/packs/quotient_calculus.wasm"
else
    BLOOD_WASM_LD="$root/scripts/wasm-ld-calculus.sh" blood build quotient_calculus --target wasm32-unknown-unknown --emit cdylib --opt z -o "$out/packs/quotient_calculus.wasm"
    python3 "$root/scripts/optimize-wasm.py" "$out/packs/quotient_calculus.wasm"
fi
# The graph 2D analysis pack is served from the same relative packs/ directory.
if [[ -f "$root/build/engine/quotient_graph2d.wasm" ]]; then
    cp -- "$root/build/engine/quotient_graph2d.wasm" "$out/packs/quotient_graph2d.wasm"
else
    BLOOD_WASM_LD="$root/scripts/wasm-ld-graph2d.sh" blood build quotient_graph2d --target wasm32-unknown-unknown --emit cdylib --opt z -o "$out/packs/quotient_graph2d.wasm"
    python3 "$root/scripts/optimize-wasm.py" "$out/packs/quotient_graph2d.wasm"
fi

# The linear algebra pack is served from the same relative packs/ directory.
if [[ -f "$root/build/engine/quotient_linalg.wasm" ]]; then
    cp -- "$root/build/engine/quotient_linalg.wasm" "$out/packs/quotient_linalg.wasm"
else
    BLOOD_WASM_LD="$root/scripts/wasm-ld-linalg.sh" blood build quotient_linalg --target wasm32-unknown-unknown --emit cdylib --opt z -o "$out/packs/quotient_linalg.wasm"
    python3 "$root/scripts/optimize-wasm.py" "$out/packs/quotient_linalg.wasm"
fi

# The rewrite topic pack is served from the same relative packs/ directory.
if [[ -f "$root/build/engine/quotient_rewrite.wasm" ]]; then
    cp -- "$root/build/engine/quotient_rewrite.wasm" "$out/packs/quotient_rewrite.wasm"
else
    BLOOD_WASM_LD="$root/scripts/wasm-ld-rewrite.sh" blood build quotient_rewrite --target wasm32-unknown-unknown --emit cdylib --opt z -o "$out/packs/quotient_rewrite.wasm"
    python3 "$root/scripts/optimize-wasm.py" "$out/packs/quotient_rewrite.wasm"
fi

node "$root/scripts/web-size.mjs" "$out"
