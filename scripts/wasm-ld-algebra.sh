#!/usr/bin/env bash
# Links the algebra pack for size. wasm-ld defaults to -O2 and --lto-O2;
# -O0 and --lto-O0 plus compressed relocation targets produce a smaller
# algebra pack that still fits its tier budget with the v2 codec included.
set -euo pipefail
args=()
for a in "$@"; do
  case "$a" in
    -O2) args+=("-O0") ;;
    --lto-O2) args+=("--lto-O0") ;;
    *) args+=("$a") ;;
  esac
done
exec wasm-ld "${args[@]}" --compress-relocations
