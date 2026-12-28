#!/usr/bin/env bash
# Links the calculus pack for size. wasm-ld defaults to -O2 and --lto-O2;
# -O0 and --lto-O0 plus compressed relocation targets produce a smaller
# calculus pack that still fits its tier budget with the v2 codec included.
set -euo pipefail
linker=""
for candidate in "${UI_WASM_LD:-}" "$(command -v wasm-ld || true)" /usr/lib/llvm-19/bin/wasm-ld "$(command -v wasm-ld-19 || true)"; do
  if [[ -n "$candidate" && -x "$candidate" && "$candidate" != "$0" ]]; then linker="$candidate"; break; fi
done
if [[ -z "$linker" ]]; then
  echo "wasm-ld-calculus: no wasm-ld found" >&2
  exit 1
fi
args=()
for a in "$@"; do
  case "$a" in
    -O2) args+=("-O0") ;;
    --lto-O2) args+=("--lto-O0") ;;
    *) args+=("$a") ;;
  esac
done
exec "$linker" "${args[@]}" --compress-relocations
