# Quotient v2 Architecture: Modular WASM Packs

This document is the architecture plan for Quotient v2. It describes how the
engine is split into a small core WASM pack and lazily loaded domain packs, how
those packs share one AST encoding and one versioned wire protocol, and how the
web host routes each operation to the pack that owns it. It is the reference
for the Phase 7 modularization work and for the parity phases that follow.

## 1. Overview and baseline measurements

Quotient 1.0.0 ships one standalone engine module, `quotient_engine.wasm`, and
one browser module, `surface.wasm`, which holds the Blood UI runtime plus the
engine bridge used by the live web app in `ui/web/app/`. The standalone engine
is within 367 bytes of its size gate, so v2 cannot add the planned calculator
and graphing features to a single engine binary. v2 therefore moves domain
logic out of the core and loads it on demand.

### Baseline

All values below were measured on `main` at `b7d1627a` (the v1.0.0 baseline).
Raw sizes are file sizes in bytes. Gzip sizes depend on the compressor, so the
method used by the existing gate is named for each row.

| Artifact | Raw bytes | Gzip bytes | Current budget |
|---|---:|---:|---|
| `quotient_engine.wasm` (`--opt z`) | 954,633 | 343,310 (Node `zlib.gzipSync`, as in `scripts/check-wasm-memory-audit.mjs`) | 955,000 raw / 345,000 gzip |
| `surface.wasm` (live demo build, `0/quotient-live-demo` at `f47a2114`) | 3,432,165 | 1,156,329 (`gzip -c`) / 1,157,761 (Node `zlib`) | counted in the web bundle budget |
| `surface.wasm` (from `scripts/check-engine.sh` output) | 3,320,029 | 1,116,323 (`gzip -c`) | counted in the web bundle budget |
| Web bundle, live demo build (`scripts/build-ui-web.sh` method, sum of `gzip -c` per file) | n/a | 1,180,551 | 4,194,304 gzip |

The live demo bundle is `index.html`, `app.css`, `app.js`, `engine.js`,
`graph.js`, `mathfmt.js`, `solve.js`, and `surface.wasm`. Its per-file
`gzip -c` sizes are 2,175, 4,884, 7,930, 1,662, 4,576, 1,733, 1,262, and
1,156,329 bytes.

The live web app loads `surface.wasm` through `ui/web/app/engine.js` and calls
the bridge exported by `ui/web_frame.blood`. The bridge operations are
`analyze` (0), `solve` (1), `plan` (2), `plot` (3), `action` (4), `poi` (5),
and `hint` (6), plus `bridge_bind` for parameter values. The standalone engine
exposes the JSON wire protocol version 1 through `quotient_call`.

### Goals

- Keep first paint small: the page loads the UI runtime and the core pack, and
  no domain pack, until an operation needs one.
- Give every pack its own raw and gzip budget, replacing the single engine gate.
- Keep one AST encoding and one wire protocol across all packs, so results and
  steps look the same whichever pack produced them.
- Keep every asset path relative so the demo keeps working under the
  `/Quotient/` subpath on GitHub Pages.
- Keep the existing v1 wire protocol working unchanged for current callers.

## 2. Pack taxonomy and dependency graph

v2 defines seven engine packs. Each pack is a separate `wasm32-unknown-unknown`
cdylib built with `--opt z`, with its own exports and its own linear memory.

| Pack | File | Role | Loaded |
|---|---|---|---|
| Core | `quotient_core.wasm` | Lexer, parser, AST, exact arithmetic, numeric evaluator, canonical form, step records, wire codec | At startup, with the UI runtime |
| Algebra | `quotient_algebra.wasm` | Simplify, expand, factor, equation and inequality solving, systems, functions | On first algebra operation |
| Calculus | `quotient_calculus.wasm` | Differentiation, integration, limits, series, ODEs, transforms | On first calculus operation |
| Linear algebra | `quotient_linalg.wasm` | Matrix and vector operations, decompositions, eigenanalysis | On first matrix or vector operation |
| Discrete and stats | `quotient_discrete.wasm` | Logic, sets, number theory, probability, statistics, regressions | On first logic, set, or statistics operation |
| Graph 2D analysis | `quotient_graph2d.wasm` | Sampling, implicit and polar curves, parametric curves, POIs, inequality regions, roots, extrema | On first graph plot |
| Graph 3D meshing | `quotient_graph3d.wasm` | Surface meshes, marching cubes, parametric grids, 3D inequality volumes | On first 3D view |

### Dependency rules

1. Every domain pack depends only on the core. No domain pack calls another
   domain pack directly.
2. The core never depends on a domain pack. It does not know which packs exist.
3. When one domain needs a result from another, for example a derivative inside
   a tangent line request, the JS host makes the second call and passes the
   result in. This keeps packs independently loadable and keeps the dependency
   graph a star.
4. Shared helpers that several domains use today, such as `simplifier`,
   `expansion`, `polynomial`, and `steps`, are compiled into each pack that
   needs them. Code duplication across packs is accepted because packs are
   downloaded separately and only when needed. The core keeps only helpers that
   parsing, formatting, and evaluation need.

```text
                 +------------------+
                 |   JS host router |
                 +---------+--------+
                           |
        +---------+--------+--------+---------+---------+
        |         |        |        |         |         |
     algebra  calculus  linalg  discrete  graph2d   graph3d
        |         |        |        |         |         |
        +---------+--------+---+----+---------+---------+
                               |
                          +----+----+
                          |  core   |
                          +---------+
```

The browser UI runtime `surface.wasm` stays a separate module. It links the
engine sources it uses today through the Blood package dependency on
`quotient_engine`. Moving the bridge calls in `ui/web_bridge.blood` to the pack
router is part of the rollout in section 21, not a prerequisite for the first
pack split.
