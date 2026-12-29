# Quotient Engine

Standalone Blood 0.0.21 math engine compiled to `wasm32-unknown-unknown` with zero host imports and to a native Linux `cdylib`.
Release version: 1.0.0, reported by `engine_version()` and the `quotient_engine_version_*` ABI exports.

## Standalone WASM Build

```sh
cd engine
blood build quotient_engine --target wasm32-unknown-unknown --emit cdylib --opt z -o quotient_engine.wasm
```

Blood 0.0.21 supports `--opt 0|1|2|3|s|z` (with ThinLTO enabled automatically on WebAssembly release builds). CI builds `quotient_engine.wasm` with `--opt z`, which produces the smallest binary while passing the full native and WASM test suites.

## Binary Size Budget and Blood 0.0.21 Floor

The original design note listed a `150 KB raw / 60 KB gzipped` target before the symbolic algebra, linear/quadratic/system solvers, calculus router, and 2D/polar/implicit/inequality plotting modules were wired into `quotient_call`.

Measured sizes on Blood 0.0.21 (`wasm32-unknown-unknown --emit cdylib`):

| Artifact | Flag | Raw bytes | Gzip bytes (Node zlib) |
| --- | --- | ---: | ---: |
| Empty minimal cdylib (runtime floor) | `--opt s` | 1,776 | 1,074 |
| `quotient_engine.wasm` before QT-102 trims | `--opt s` | 1,003,812 | 349,844 |
| `quotient_engine.wasm` after QT-102 trims | `--opt s` | 973,764 | 347,294 |
| `quotient_engine.wasm` after QT-102 trims | `--opt z` | 944,811 | 339,457 |

Enforced CI regression gates:

- Standalone engine (`scripts/check-wasm-memory-audit.mjs` and `scripts/check-engine-api-wasm.mjs`): raw and gzip ceilings from `standalone` in [packs/budgets.json](../packs/budgets.json). Any size regression fails `scripts/check-engine.sh`.
- Web UI bundle (`scripts/build-ui-web.sh` via `scripts/check-ui.sh`): first-paint and whole-bundle gzip ceilings from `download` in [packs/budgets.json](../packs/budgets.json).

## Memory Audit and Leak Verification

Every `quotient_call` request is stateless: Blood value semantics drop all internal AST, solver, and formatting buffers before returning the packed `(ptr, len)` response allocated with `blood_alloc`, which the host releases with `blood_free`.

Verification in `scripts/check-engine.sh`:

- Native direct tests (`engine/src/memory_audit_tests.blood`, enforced with I015 direct coverage): verify deterministic output and clean state reset across repeated `version`, `parse`, `format`, algebraic solver, calculus, plotting, and error-path calls.
- WASM 10,000-iteration stress test (`scripts/check-wasm-memory-audit.mjs`): runs 10,000 `quotient_call` invocations across `parse`, `solve`, `diff`, `integrate`, `plot_parametric`, `plot_polar`, `plot_inequality`, `plot_implicit`, and malformed JSON error envelopes, asserting `memory.buffer.byteLength` stays flat (`delta = 0 bytes`) after warm-up.

## Performance Benchmarks

`python3 scripts/bench-engine.py` builds the separate `bench` package in
release mode and checks the engine latency budgets from `docs/DESIGN.md`:
100,000-point evaluation, 20-curve viewport updates, 128x128 implicit
marching squares, and algebra and calculus solves. It writes
`benchmarks.json` and `benchmarks.md` under `build/engine-bench`. See
[docs/BENCHMARKS.md](../docs/BENCHMARKS.md).
