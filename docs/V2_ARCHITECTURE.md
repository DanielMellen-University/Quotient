# Quotient v2 Architecture: Modular WASM Packs

This document is the architecture plan for Quotient v2. It describes how the
engine is split into a small core WASM pack and lazily loaded domain packs, how
those packs share one AST encoding and one versioned wire protocol, and how the
web host routes each operation to the pack that owns it. It is the reference
for the Phase 7 modularization work and for the parity phases that follow.

## Contents

- 1. Overview and baseline measurements
- 2. Pack taxonomy and dependency graph
- 3. Core pack boundary
- 4. Algebra pack boundary
- 5. Calculus pack boundary
- 6. Linear algebra pack boundary
- 7. Discrete math, logic, and statistics pack boundary
- 8. Graph 2D analysis pack boundary
- 9. Graph 3D meshing pack boundary
- 10. Tiered size budgets
- 11. Relative asset path contract
- 12. Lazy loading, caching, and fallback
- 13. Shared AST and canonical representation
- 14. Wire protocol v2 envelope and versioning
- 15. Typed errors and step records
- 16. JS host operation registry and pack router
- 17. Existing engine module migration table
- 18. Blood UI modules not wired into the live web app
- 19. Structured math document tree and WYSIWYG contract
- 20. Pack ABI
- 21. CI and size gate integration
- 22. Migration and rollout
- 23. Verification and parity criteria
- 24. Open decisions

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
| `quotient_engine.wasm` (`--opt z`) | 954,633 | 343,310 (Node `zlib.gzipSync`, as in `scripts/check-wasm-memory-audit.mjs`) | 955,000 raw / 360,000 gzip |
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
| Rewrite | `quotient_rewrite.wasm` | Step-by-step solvers for exponent rules, radicals, logarithms, polynomials, and complex numbers | On first rewrite topic operation |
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

## 3. Core pack boundary

The core pack owns everything needed to turn input into a checked AST, render
it, evaluate it numerically, and encode requests and responses. It owns no
solver, no symbolic rewrite beyond canonical ordering, and no sampler.

Responsibilities:

- Lexing and parsing of source text, including the v2 syntax additions
  (Unicode glyphs, Greek identifiers, piecewise, matrices, sets, sums, and
  limits) as they land.
- Decoding structured input trees sent by the editor (section 19) into the
  same AST that the parser produces.
- The AST definition, validation limits, tree utilities, and plain text and
  LaTeX formatting.
- Exact rational arithmetic and the numeric evaluator, including compiled
  evaluation of one expression over many points.
- Canonical ordering used to compare expressions for equality.
- Classification of a graph row (explicit, implicit, parametric, polar,
  inequality, point).
- Step record types and their JSON encoding.
- The wire codec: envelope parsing, version checks, request size limits, and
  error envelopes.

Existing modules that belong in the core:

| Module | Source bytes | Why core |
|---|---:|---|
| `engine/lexer.blood` | 6,485 | Tokenizer |
| `engine/src/parser.blood` | 23,951 | Parser |
| `engine/src/ast.blood` | 5,679 | AST definition and validation |
| `engine/src/ast_ops.blood` | 6,934 | Tree utilities |
| `engine/src/ast_format.blood` | 12,595 | Plain text and LaTeX formatting |
| `engine/src/canonical.blood` | 36,320 | Canonical form |
| `engine/src/rational.blood` | 9,267 | Exact arithmetic |
| `engine/src/numeric.blood` | 11,223 | Numeric evaluator |
| `engine/src/classifier.blood` | 9,248 | Graph row classification |
| `engine/src/steps.blood` | 27,443 | Step records |
| `engine/src/json.blood` | 34,012 | JSON codec |
| `engine/src/wire.blood` | 34,736 | Wire envelope and dispatch |
| `engine/src/abi.blood` | 1,433 | WASM exports |
| `engine/lib.blood` | 1,876 | Package root and version |

Two couplings must be broken before the core can be built alone:

- `engine/src/json.blood` references `quotient_engine.api` for
  `PROTOCOL_VERSION`, `StepAction`, and request limits, and references the
  graph modules `implicit`, `parametric`, `poi`, and `sampler` for plot input
  types. Those constants and types move into the codec or a small shared types
  module in the core.
- `engine/src/wire.blood` dispatches every v1 operation, including plot and
  solve operations. In v2 the core handles `version`, `parse`, `format`,
  `classify`, and numeric evaluation, and the host sends other operations to
  their domain pack. The v1 standalone `quotient_engine.wasm` keeps its current
  dispatch so existing callers see no change.

Core exports: `quotient_pack_info` (pack name, pack version, protocol
version), `quotient_call` (JSON request in, JSON response out), allocation
helpers `blood_alloc` and `blood_free`, and `quotient_eval_batch` for compiled
numeric evaluation.

## 4. Algebra pack boundary

The algebra pack owns symbolic rewriting and equation solving for algebra,
precalculus, and functions.

Responsibilities:

- Simplify, expand, and factor, with recorded steps.
- Solving linear, quadratic, polynomial, rational, radical, exponential,
  logarithmic, and trigonometric equations.
- Linear and nonlinear systems, and polynomial and rational inequalities.
- Numeric root finding used as a fallback when no closed form is found.
- Function analysis that is algebraic in nature: inverse, domain and range,
  composition, and transformations.
- Planned v2 additions: exponent and radical rules, partial fractions,
  polynomial division, absolute value and compound inequalities, literal
  equations, lines and conics, complex forms, and sequences.

Existing modules that move into the algebra pack:

| Module | Source bytes |
|---|---:|
| `engine/src/simplifier.blood` | 41,947 |
| `engine/src/simplify_api.blood` | 5,370 |
| `engine/src/radicals.blood` | 28,552 |
| `engine/src/expansion.blood` | 30,178 |
| `engine/src/expand_api.blood` | 4,066 |
| `engine/src/factoring.blood` | 53,148 |
| `engine/src/factor_api.blood` | 4,596 |
| `engine/src/polynomial.blood` | 32,522 |
| `engine/src/rational_expr.blood` | 27,870 |
| `engine/src/trig_simplify.blood` | 37,488 |
| `engine/src/linear_solver.blood` | 33,197 |
| `engine/src/quadratic_solver.blood` | 26,997 |
| `engine/src/poly_solver.blood` | 35,356 |
| `engine/src/ratrad_solver.blood` | 37,846 |
| `engine/src/explog_solver.blood` | 78,071 |
| `engine/src/trig_solver.blood` | 51,999 |
| `engine/src/numeric_solver.blood` | 22,389 |
| `engine/src/linear_system.blood` | 29,935 |
| `engine/src/nonlinear_system.blood` | 41,964 |
| `engine/src/inequality_solver.blood` | 32,049 |
| `engine/src/solve_router.blood` | 42,538 |

`simplifier`, `expansion`, `polynomial`, `rational_expr`, and `trig_simplify`
are also used by calculus modules today. They are compiled into the calculus
pack as well, following rule 4 in section 2.

`solve_router` currently calls `quotient_engine.api` for simplify, expand,
factor, and polynomial solving. Inside the pack those calls become direct
calls to the pack's own modules.

Acceptance for the split: every current solve route returns the same result
and the same steps as `main`, checked by running the existing solve goldens
through the pack loader.

## 5. Calculus pack boundary

The calculus pack owns differentiation, integration, limits, series, and
differential equations.

Responsibilities:

- Derivatives of any order, implicit differentiation, and partial derivatives.
- Indefinite and definite integrals, including substitution, integration by
  parts, and rational integrands.
- Limits, including one-sided limits and L'Hopital's rule.
- Taylor series.
- First-order separable and linear ODEs.
- Detection of calculus intent in Solve input, which `calculus_router` and
  `api.detect_calculus_intent` do today.
- Planned v2 additions: higher-order ODEs, Laplace and Fourier transforms,
  series convergence tests, sums and products, and multiple integrals.

Existing modules that move into the calculus pack:

| Module | Source bytes |
|---|---:|
| `engine/src/calculus_router.blood` | 50,684 |
| `engine/src/diff.blood` | 20,702 |
| `engine/src/diff_higher.blood` | 24,345 |
| `engine/src/implicit_diff.blood` | 46,641 |
| `engine/src/partial_diff.blood` | 18,313 |
| `engine/src/integrate.blood` | 42,188 |
| `engine/src/integrate_parts.blood` | 31,005 |
| `engine/src/integrate_rational.blood` | 33,051 |
| `engine/src/integrate_usub.blood` | 18,123 |
| `engine/src/definite_integral.blood` | 35,544 |
| `engine/src/limits.blood` | 46,849 |
| `engine/src/limits_lhopital.blood` | 26,291 |
| `engine/src/taylor.blood` | 40,588 |
| `engine/src/ode_solver.blood` | 44,665 |
| `engine/src/user_fn.blood` | 29,319 |

`diff_higher` uses `poly_solver`, `polynomial`, and `quadratic_solver`, and
`integrate_rational` uses `rational_expr`. Those helpers are compiled into the
calculus pack. `user_fn` handles user-defined functions and their derivatives,
so it sits with calculus.

Cross-domain results: a tangent line needs a derivative and a line equation.
The host asks the calculus pack for the derivative, then formats the line, so
neither pack calls the other.

Acceptance for the split: the existing calculus goldens match `main`, and
Solve routes calculus intents to this pack through the loader.

## 6. Linear algebra pack boundary

The linear algebra pack owns matrix and vector operations. It is separate from
algebra because decompositions and eigenanalysis add a large amount of code
that most calculator sessions never use.

Responsibilities:

- Matrix arithmetic, transpose, determinant, inverse, rank, and row reduction,
  with recorded steps.
- Planned v2 additions: LU, QR, and SVD decompositions, eigenvalues and
  eigenvectors, diagonalization, vector operations, and matrix input syntax
  evaluation for the matrix keyboard tab.

Existing modules that move into the linear algebra pack:

| Module | Source bytes |
|---|---:|
| `engine/src/matrix_algebra.blood` | 27,065 |

`matrix_algebra` depends only on `ast`, `parser`, and `rational`, all of which
are in the core, so it moves without pulling in algebra solvers. Systems of
linear equations stay in the algebra pack, because `linear_system` is part of
the solve routes and records solve steps. If a later ticket needs row
reduction in both places, the shared routine is compiled into both packs.

The Blood UI module `ui/matrix_editor.blood` (39,644 source bytes) calls
`matrix_algebra` directly today and is not wired into the live web app. Its
web wiring goes through the pack router like any other operation.

## 7. Discrete math, logic, and statistics pack boundary

The discrete pack owns finite and combinatorial mathematics, logic, sets, and
statistics.

Responsibilities:

- Planned v2 additions: propositional logic and truth tables, set operations
  and membership, number theory (factors, primes, GCD, LCM, modular
  arithmetic, base conversion), combinatorics, probability distributions, and
  descriptive statistics.
- Regression fits for data tables.

Existing modules that move into the discrete pack:

| Module | Source bytes |
|---|---:|
| `engine/src/stats_regression.blood` | 13,492 |

`stats_regression` references no other engine module, so it moves cleanly. The
Blood UI modules `ui/data_tables.blood` (32,011 source bytes) and
`ui/table_regression.blood` (23,478 source bytes) use it and are not wired
into the live web app today.

Logic and set syntax is parsed by the core (the AST gains set, logic, and
quantifier nodes), and evaluation of those nodes happens in this pack.

## 8. Graph 2D analysis pack boundary

The graph 2D pack turns parsed rows into geometry for the 2D canvas: sampled
segments, implicit contours, shaded regions, and points of interest.

Responsibilities:

- Adaptive sampling of explicit curves.
- Implicit curve tracing, parametric curves, and polar curves.
- Inequality regions and shading masks.
- Roots and extrema on explicit curves, and points of interest.
- Planned v2 additions: restrictions, shading between curves, lists of points,
  and regression curves for tables.

Existing modules that move into the graph 2D pack:

| Module | Source bytes |
|---|---:|
| `engine/src/sampler.blood` | 12,151 |
| `engine/src/implicit.blood` | 32,076 |
| `engine/src/implicit_wire.blood` | 1,267 |
| `engine/src/parametric.blood` | 26,741 |
| `engine/src/polar.blood` | 15,354 |
| `engine/src/inequality.blood` | 36,845 |
| `engine/src/poi.blood` | 24,073 |
| `engine/src/roots.blood` | 11,014 |
| `engine/src/roots_wire.blood` | 820 |
| `engine/src/extrema.blood` | 24,453 |

Performance: the graph redraw path must stay within the 16.6 ms p95 frame
budget for 20 curves. Plot calls are frequent, so the graph pack is loaded the
first time the Graph view plots a row and then stays instantiated. Large
outputs such as segment lists and shading masks are returned as typed arrays
through a binary export where possible, following the existing
`quotient_eval_batch` pattern, instead of JSON.

The Blood UI renderers (`ui/curve_renderer.blood`, `ui/implicit_renderer.blood`,
`ui/poi_overlay.blood`) call these modules directly today. They are part of the
UI runtime, not of this pack.

## 9. Graph 3D meshing pack boundary

No 3D engine module exists at the baseline. The graph 3D pack is new and owns
mesh generation for the 3D viewport.

Responsibilities:

- Explicit surfaces `z = f(x, y)` as adaptive triangle meshes.
- Implicit surfaces `F(x, y, z) = 0` through marching cubes.
- Parametric curves and parametric surfaces on `(u, v)` grids.
- Spherical and cylindrical coordinate surfaces.
- 3D inequality volumes and their boundary meshes.

The pack returns vertex, normal, and index buffers as typed arrays. The WebGL
viewport, camera, and shading live in the web host, not in the pack. The pack
depends on the core numeric evaluator and AST only. Where a 3D feature needs a
derivative, for example a surface normal from symbolic partial derivatives, the
host may pass the differentiated expression in, keeping rule 3 in section 2.

## 10. Tiered size budgets

Each pack has its own budget, and the web page has a first-paint download
budget. The single source for these ceilings is `packs/budgets.json`; every size
check reads that file. This section must list the same values, which
`tests/size-budget-docs.test.mjs` verifies. The scripts are described in
section 21. A size equal to its ceiling passes. A budget is raised only with a
recorded reason.

| Pack | Raw ceiling | Gzip ceiling | Basis |
|---|---:|---:|---|
| Core | 450,000 | 185,000 | Front end, arithmetic, codec, and room for v2 syntax |
| Algebra | 750,000 | 300,000 | Largest current solver set, plus algebra parity work |
| Calculus | 700,000 | 275,000 | Current calculus engines, plus ODEs, transforms, series |
| Linear algebra | 450,000 | 190,000 | Matrix algebra plus decompositions and eigenanalysis |
| Rewrite | 450,000 | 190,000 | Step-by-step solvers moved out of algebra, about 6 to 8 per topic pack |
| Discrete and stats | 350,000 | 140,000 | Logic, sets, number theory, probability, statistics |
| Graph 2D analysis | 450,000 | 190,000 | Samplers, contours, regions, POIs |
| Graph 3D meshing | 350,000 | 140,000 | New meshing code |

The standalone engine keeps its own ceiling while `quotient_engine.wasm` is
still built.

| Standalone binary | Raw ceiling | Gzip ceiling |
|---|---:|---:|
| `quotient_engine.wasm` | 1,265,000 | 495,000 |

These ceilings are not measurements. Core, algebra, calculus, linear algebra,
and graph 2D analysis are built and checked now. Discrete and stats, and
graph 3D meshing are planned and are listed under `planned_packs` until they
are built.

The graph 2D analysis budget was raised from 300,000 raw / 120,000 gzip bytes
to 450,000 raw / 175,000 gzip bytes. The measured pack is 388,015 raw /
160,046 gzip bytes, and the original estimate was made before measuring any
pack. Only the graph 2D analysis budget changed.

The gzip ceilings for core, algebra, graph 2D analysis, and the standalone
engine were raised on December 29, 2026 to make room for the v2 syntax in the
parser: logic, sets, sums, products, and operator notation. Core went from
170,000 to 185,000, algebra from 230,000 to 245,000, graph 2D analysis from
175,000 to 190,000, and the standalone engine from 345,000 to 360,000 gzip
bytes. The raw ceilings did not change.

On December 31, 2026 the algebra ceiling went to 750,000 raw / 300,000 gzip,
calculus to 700,000 raw / 275,000 gzip, and the standalone engine to
1,100,000 raw / 425,000 gzip. Linear algebra moved from planned to built at
450,000 raw / 190,000 gzip. Core, graph 2D analysis, first paint, and the
web bundle ceilings did not change.

On January 1, 2027 the standalone engine ceiling went to 1,265,000 raw /
495,000 gzip so the standalone engine can include the algebra-only solvers.
The pack ceilings did not change.

On January 1, 2027 the rewrite topic pack was added at 450,000 raw / 190,000 gzip
for the remaining step-by-step solvers. Algebra stays at 750,000 raw / 300,000 gzip,
and the standalone engine stays at 1,265,000 raw / 495,000 gzip and does not carry
the new solvers.

### First-paint budget

First paint is the download needed before the app can accept input: the HTML,
CSS, and JS files, `surface.wasm`, and the core pack. Domain packs are not part
of first paint.

| Item | Gzip bytes |
|---|---:|
| Live demo bundle at the baseline (`gzip -c` per file) | 1,180,551 |
| First-paint ceiling for v2 | 1,600,000 |
| Whole web bundle ceiling (unchanged) | 4,194,304 |

The first-paint ceiling leaves about 420,000 gzip bytes above the baseline for
the core pack and the loader. The whole bundle ceiling still applies to the sum
of every file that can be downloaded, including all domain packs.

Gzip method: pack gates use Node `zlib.gzipSync` with default options, the same
method as `scripts/check-wasm-memory-audit.mjs`. The web bundle keeps the
`gzip -c` method used by `scripts/build-ui-web.sh`. Reports name the method so
the two are not compared directly.

## 11. Relative asset path contract

The live demo is served from `https://danielmellen-university.github.io/Quotient/`
on the `0/quotient-live-demo` branch. A path that starts with `/` resolves to
the site root, not to `/Quotient/`, and returns 404. Every asset reference must
therefore be relative.

Rules:

1. Pack files live next to `index.html` in a `packs/` directory:
   `./packs/quotient_core.wasm`, `./packs/quotient_algebra.wasm`, and so on.
2. JS resolves pack URLs against the module URL, not against the page or the
   site root: `new URL('./packs/' + name + '.wasm', import.meta.url)`. Because
   `engine.js` and the loader sit in the same directory as `index.html`, this
   resolves under `/Quotient/` on Pages and under `/` in local serving.
3. No reference may start with `/`, and no reference may hard-code the host or
   the `/Quotient/` prefix.
4. ES module imports stay relative, as they are today (`./engine.js`,
   `./graph.js`, `./mathfmt.js`, `./solve.js`). The current `surface.wasm`
   default `surface.wasm` in `loadEngine` is relative and stays that way.
5. `index.html` keeps relative `href` and `src` attributes, as it does today
   (`app.css`, `app.js`).

Checks:

- A static check scans `ui/web/app/` and the built bundle for asset references
  that start with `/` or contain `://`, and fails with the file and line.
- An E2E check serves the bundle under a `/Quotient/` prefix and confirms that
  every pack request returns 200 and no request goes to the site root.

## 12. Lazy loading, caching, and fallback

The loader lives in the web host and owns pack instances.

### Lifecycle

1. Startup loads `surface.wasm` and the core pack. No domain pack is fetched.
2. When an operation needs a domain pack, the router asks the loader for it.
3. The loader returns the cached instance if the pack is loaded. If a load is
   already in flight, it returns the same promise, so concurrent requests cause
   exactly one fetch.
4. Otherwise it fetches the pack, instantiates it with
   `WebAssembly.instantiateStreaming` when the response has the
   `application/wasm` content type, and falls back to `arrayBuffer` plus
   `WebAssembly.instantiate` otherwise.
5. After instantiation it calls `quotient_pack_info` and checks the pack name
   and protocol version before the pack is used.
6. A loaded pack stays instantiated for the life of the page.

### Loading state and errors

- While a pack loads, the Solve view shows a small loading indicator on the
  pending result. Input stays editable.
- If a fetch fails (network error or non-200 status), the result area shows
  which pack failed and offers a retry. Other operations and the Graph view
  keep working.
- If instantiation fails or the pack reports an incompatible protocol version,
  the pack is marked failed, the error is shown, and the loader does not retry
  automatically.
- A failed load is not cached as a success, so a manual retry fetches again.

### Prefetch

The host may prefetch a pack when the user opens a panel that will need it,
for example the matrix keyboard tab. Prefetch uses the same loader path and
the same cache, so it never causes a second fetch.

## 13. Shared AST and canonical representation

All packs share one AST, defined in `engine/src/ast.blood`. At the baseline
`Expr` has these variants: `Num` (exact rational), `Float`, `Var`, `Const`
(`Pi`, `E`, `I`, `Inf`), `Add`, `Mul`, `Div`, `Pow`, `Neg`, `Call`, `Rel`,
`Deriv`, `Integral`, `Limit`, `Matrix`, and `Piecewise`. Relations use `Eq`,
`Ne`, `Lt`, `Le`, `Gt`, and `Ge`, and limits carry a side (`Both`, `Left`,
`Right`).

v2 adds nodes for the new syntax: lists, sets, logic connectives and
quantifiers, vectors, sums, products, multiple integrals, and 3D coordinate
forms. New nodes are added to the core AST only, so every pack sees the same
tree.

### Exchange format

Packs do not share memory, so an AST crosses a pack boundary as data inside
the JSON request or response:

- Input reaches a domain pack either as source text or as a structured input
  tree (section 19). The domain pack parses or decodes it with the core parser
  compiled into that pack, so every pack builds the same AST from the same
  input.
- Results that are expressions are returned as source text plus LaTeX, as v1
  does, and optionally as a structured tree for the editor.
- Equality between expressions is decided by the canonical form in
  `canonical.blood`, which is compiled into any pack that compares
  expressions.

Because each pack compiles the same parser and AST sources, a change to the
AST is a change to every pack, and all packs are rebuilt together from one
commit.

## 14. Wire protocol v2 envelope and versioning

### Version 1 today

A v1 request is a JSON object with `v`, `op`, and operation fields. A v1
response is:

```json
{ "v": 1, "ok": true, "result": {}, "steps": [], "error": null }
```

On failure `ok` is `false`, `result` is `null`, and `error` carries `code`,
`kind`, `message`, `start`, and `end`. Requests are limited to 32,768 bytes
and responses to 262,144 bytes. The v1 operations are `version`, `parse`,
`format`, `classify`, `plot_explicit`, `plot_parametric`, `plot_inequality`,
`plot_implicit`, `plot_polar`, `find_roots`, `find_extrema`, `poi`,
`solve_linear`, `solve_quadratic`, `record_steps`, and `auto`.

### Version 2 request

```json
{
  "v": 2,
  "id": "r-17",
  "op": "algebra.solve",
  "input": { "source": "x^2 - 5x + 6 = 0" },
  "options": { "variable": "x", "steps": true }
}
```

- `op` is a namespaced operation id, `<domain>.<name>`. The domain prefix
  names the owning pack.
- `input` holds either `source` (text) or `tree` (a structured input tree),
  never both.
- `id` is an optional host correlation id, echoed in the response.
- `options` holds operation settings such as the variable, angle mode, and
  whether steps are recorded.

### Version 2 response

```json
{
  "v": 2,
  "id": "r-17",
  "ok": true,
  "result": { "kind": "equation_set", "variable": "x", "solutions": [] },
  "steps": [],
  "error": null
}
```

`result.kind` is one of `expression`, `equation_set`, `interval`, `matrix`,
`vector`, `set`, `truth_table`, `plot`, or `text`, so the UI can pick the
right rendering without inspecting the operation.

### Versioning rules

1. A request without `v`, or with `v: 1`, is handled exactly as in v1. The
   response keeps `"v": 1`.
2. A v2 request uses `v: 2` and namespaced operation ids. A v1 operation name
   sent with `v: 2` is accepted as an alias of its v2 id, so callers can move
   over one operation at a time.
3. Any other integer `v` returns `UNSUPPORTED_VERSION`, as v1 does today.
4. Each pack reports its protocol version through `quotient_pack_info`. The
   loader refuses a pack whose protocol version the host does not support.
5. Adding an operation or an optional field does not change the protocol
   version. Removing or renaming a field does.

## 15. Typed errors and step records

### Errors

Errors keep the v1 shape and add fields that the host and the editor need:

```json
{
  "v": 2,
  "id": "r-18",
  "ok": false,
  "result": null,
  "steps": [],
  "error": {
    "code": "PARSE_ERROR",
    "kind": "unexpected_token",
    "message": "Expected an expression",
    "start": 4,
    "end": 5,
    "pack": "core",
    "retryable": false
  }
}
```

- `code` is a stable machine-readable code. The v1 codes stay:
  `INVALID_REQUEST`, `UNSUPPORTED_VERSION`, `UNKNOWN_OP`,
  `REQUEST_TOO_LARGE`, `PARSE_ERROR`, `CLASSIFY_ERROR`, `FORMAT_ERROR`,
  `MULTIPLE_STATEMENTS`, `INVALID_STEPS`, `STEP_LIMIT`, `OUTPUT_LIMIT`,
  `POLAR_ERROR`, and `EVALUATION_ERROR`.
- v2 adds host-side codes that no pack produces: `PACK_LOAD_FAILED`,
  `PACK_INCOMPATIBLE`, and `INCOMPLETE_INPUT` (an empty editor slot).
- `pack` names the pack or host component that produced the error.
- `retryable` is true only for load failures that a retry can fix.
- `start` and `end` are byte offsets into the source, as in v1. For
  structured input they refer to the serialized source, and the editor maps
  them back to a slot.

Malformed JSON and math syntax errors return an error envelope and never trap
the module, as in v1.

### Step records

Steps keep the v1 record written by `engine/src/steps.blood`: rule key, title,
explanation, and before and after snapshots in plain text and LaTeX, with
nested groups. v2 adds an optional `pack` field on each step so a result built
from more than one call can show where each step came from. Step limits and
the `STEP_LIMIT` error stay as they are.

## 16. JS host operation registry and pack router

The operation registry is a data file in the web host. It lists every
operation the UI can run, and it drives the Solve action chips, the See All
menu, and the command palette from one source.

Each entry has:

| Field | Meaning |
|---|---|
| `id` | Namespaced operation id, for example `algebra.factor` |
| `title` | Label shown in the UI |
| `category` | See All category, for example Algebra or Calculus |
| `pack` | Pack that owns the operation |
| `inputs` | Required inputs and their kinds |
| `template` | Editor template inserted when the operation needs arguments |
| `result` | Expected result kind |

The registry is data, so adding an operation does not grow the core pack.

### Routing

1. The UI picks a registry entry and collects its inputs from the editor.
2. The router validates the inputs against the entry. Missing or empty slots
   return `INCOMPLETE_INPUT` without loading a pack.
3. The router asks the loader for the entry's pack (section 12).
4. The router builds a v2 request and calls the pack's `quotient_call`.
5. The router checks the response envelope and passes the typed result to the
   UI.
6. If the operation needs a result from another pack, the router makes that
   call first and passes the result in `options`.

Auto mode keeps the current behavior: the host asks the core to classify the
input, then picks the registry entry that matches, for example a calculus
intent goes to the calculus pack and an equation goes to the algebra pack.

### Implementation

The registry lives in `ui/web/app/operations-data.js` (the rows) and
`ui/web/app/operation-registry.js` (lookups, `validateOperationInputs`,
category grouping, search, and `packForOperation`). Besides the fields above,
each entry carries `shortLabel`, `pinned`, `engineCommand`, the v1 chip index
`legacyMode`, search `keywords`, and `status`. The status is `ready` when the
current engine answers the operation and `pack_pending` when it waits for its
domain pack.

The Solve action chips, the See All picker next to them, and the command
palette (Ctrl+K or Cmd+K) all read this registry. `operations-ui.js` renders
the See All menu and the palette list. See All groups every entry under the
nine subjects: Pre-Algebra, Algebra, Pre-Calculus, Calculus, Functions,
Matrices and Vectors, Trigonometry, Statistics, and Discrete Math. The menu
marks which operations apply to the current input, and arrow keys move
through the list. With an empty input, choosing an operation that has a
template inserts that template. The palette also lists view commands
(Switch to Solve, Switch to Graph, Switch to Split screen) and Toggle Dark
Mode, and arrow keys move the selection. Auto keeps the text classifier for pack
routing. Any other chosen operation routes to the pack named in its entry.

## 17. Existing engine module migration table

Every non-test Blood source file under `engine/` at `b7d1627a`, with its size in
source bytes and the pack it moves to. Test files stay with the modules they test.

| Module | Source bytes | Target |
|---|---:|---|
| `engine/lexer.blood` | 6,485 | Core |
| `engine/lib.blood` | 1,876 | Core |
| `engine/package.blood` | 332 | Build config, one package per pack |
| `engine/src/abi.blood` | 1,433 | Core |
| `engine/src/api.blood` | 44,134 | Split by operation across packs; v1 facade stays in the standalone engine |
| `engine/src/ast.blood` | 5,679 | Core |
| `engine/src/ast_format.blood` | 12,595 | Core |
| `engine/src/ast_ops.blood` | 6,934 | Core |
| `engine/src/calculus_router.blood` | 50,684 | Calculus |
| `engine/src/canonical.blood` | 36,320 | Core |
| `engine/src/classifier.blood` | 9,248 | Core |
| `engine/src/definite_integral.blood` | 35,544 | Calculus |
| `engine/src/diff.blood` | 20,702 | Calculus |
| `engine/src/diff_higher.blood` | 24,345 | Calculus |
| `engine/src/expand_api.blood` | 4,066 | Algebra |
| `engine/src/expansion.blood` | 30,178 | Algebra |
| `engine/src/explog_solver.blood` | 78,071 | Algebra |
| `engine/src/extrema.blood` | 24,453 | Graph 2D analysis |
| `engine/src/factor_api.blood` | 4,596 | Algebra |
| `engine/src/factoring.blood` | 53,148 | Algebra |
| `engine/src/implicit.blood` | 32,076 | Graph 2D analysis |
| `engine/src/implicit_diff.blood` | 46,641 | Calculus |
| `engine/src/implicit_wire.blood` | 1,267 | Graph 2D analysis |
| `engine/src/inequality.blood` | 36,845 | Graph 2D analysis |
| `engine/src/inequality_solver.blood` | 32,049 | Algebra |
| `engine/src/integrate.blood` | 42,188 | Calculus |
| `engine/src/integrate_parts.blood` | 31,005 | Calculus |
| `engine/src/integrate_rational.blood` | 33,051 | Calculus |
| `engine/src/integrate_usub.blood` | 18,123 | Calculus |
| `engine/src/json.blood` | 34,012 | Core |
| `engine/src/limits.blood` | 46,849 | Calculus |
| `engine/src/limits_lhopital.blood` | 26,291 | Calculus |
| `engine/src/linear_solver.blood` | 33,197 | Algebra |
| `engine/src/linear_system.blood` | 29,935 | Algebra |
| `engine/src/matrix_algebra.blood` | 27,065 | Linear algebra |
| `engine/src/nonlinear_system.blood` | 41,964 | Algebra |
| `engine/src/numeric.blood` | 11,223 | Core |
| `engine/src/numeric_solver.blood` | 22,389 | Algebra |
| `engine/src/ode_solver.blood` | 44,665 | Calculus |
| `engine/src/parametric.blood` | 26,741 | Graph 2D analysis |
| `engine/src/parser.blood` | 23,951 | Core |
| `engine/src/partial_diff.blood` | 18,313 | Calculus |
| `engine/src/poi.blood` | 24,073 | Graph 2D analysis |
| `engine/src/polar.blood` | 15,354 | Graph 2D analysis |
| `engine/src/poly_solver.blood` | 35,356 | Algebra |
| `engine/src/polynomial.blood` | 32,522 | Algebra |
| `engine/src/quadratic_solver.blood` | 26,997 | Algebra |
| `engine/src/radicals.blood` | 28,552 | Algebra |
| `engine/src/rational.blood` | 9,267 | Core |
| `engine/src/rational_expr.blood` | 27,870 | Algebra |
| `engine/src/ratrad_solver.blood` | 37,846 | Algebra |
| `engine/src/roots.blood` | 11,014 | Graph 2D analysis |
| `engine/src/roots_wire.blood` | 820 | Graph 2D analysis |
| `engine/src/sampler.blood` | 12,151 | Graph 2D analysis |
| `engine/src/simplifier.blood` | 41,947 | Algebra |
| `engine/src/simplify_api.blood` | 5,370 | Algebra |
| `engine/src/solve_router.blood` | 42,538 | Algebra |
| `engine/src/stats_regression.blood` | 13,492 | Discrete and stats |
| `engine/src/step_api.blood` | 3,695 | Core (step record entry point) |
| `engine/src/steps.blood` | 27,443 | Core |
| `engine/src/taylor.blood` | 40,588 | Calculus |
| `engine/src/trig_simplify.blood` | 37,488 | Algebra |
| `engine/src/trig_solver.blood` | 51,999 | Algebra |
| `engine/src/user_fn.blood` | 29,319 | Calculus |
| `engine/src/wire.blood` | 34,736 | Core |

Source bytes by target: core 224,897, algebra 698,078, calculus 508,308, linear algebra 27,065, discrete and stats 13,492, graph 2D analysis 184,794, the `api` facade 44,134, and the package config 332.

Source size is not WASM size. It shows relative weight only, and compiled pack
sizes are measured when each pack is built.

`engine/src/api.blood` (44,134 source bytes) is the typed facade that the Blood UI
calls directly. Its functions are grouped by the pack that owns the operation, and
the v1 standalone engine keeps the full facade so the Blood UI and existing tests
keep working during the split.

## 18. Blood UI modules not wired into the live web app

The live web app is the HTML and Canvas 2D front end in `ui/web/app/`
(`app.js`, `graph.js`, `solve.js`, `mathfmt.js`, `engine.js`). It loads
`surface.wasm`, which is built from the Blood UI package `quotient_ui`. Many
Blood UI modules are compiled and tested on their own but are not referenced by
the shell (`ui/lib.blood`) or by the web frame and bridge (`ui/web_frame.blood`,
`ui/web_bridge.blood`).

Reachability was computed from `quotient_ui.<module>` references, starting at
`ui/lib.blood`, `ui/web_frame.blood`, and `ui/web_bridge.blood`.

Reachable from the shell and bridge: `components`, `curve_renderer`, `design`, `error_messages`, `expression_rail`, `geometry_cache`, `graph`, `graph_grid`, `graph_interaction`, `graph_to_solve`, `implicit_renderer`, `lib`, `math_input`, `parameter_sliders`, `poi_overlay`, `polar_grid`, `shell`, `solve_calculus`, `solve_tab`, `solve_to_graph`, `step_viewer`, `typeset`, `viewport`, `viewport_controls`, `viewport_state`, `web_bridge`, `web_frame`, `workspace_state`.

Not reachable:

| Module | Source bytes | Plan |
|---|---:|---|
| `ui/a11y.blood` | 35,850 | Apply accessibility helpers to the live app |
| `ui/answer_controls.blood` | 27,164 | Wire exact and decimal answer toggles |
| `ui/area_overlay.blood` | 36,245 | Wire area shading into the Graph view |
| `ui/calculus_step_cards.blood` | 22,266 | Compare with the step cards in solve.js and reuse or retire |
| `ui/command_palette.blood` | 38,168 | Wire and drive it from the operation registry |
| `ui/data_tables.blood` | 32,011 | Wire into the Graph expression list as table items |
| `ui/domain_piecewise.blood` | 27,813 | Wire domain restrictions and piecewise plotting |
| `ui/example_gallery.blood` | 33,217 | Compare with the example presets in solve.js and reuse or retire |
| `ui/graph_export.blood` | 37,293 | Wire PNG and SVG export into the Graph view |
| `ui/half_shim.blood` | 2,487 | Half float helper for the UI runtime, not a user feature |
| `ui/hover_crosshair.blood` | 26,437 | Compare with the hover trace in graph.js and reuse or retire |
| `ui/input.blood` | 1,241 | Input helper, not a user feature |
| `ui/interval_visualizer.blood` | 37,144 | Wire interval display for inequality results |
| `ui/math_keypad.blood` | 13,936 | Phase 8 keyboard work replaces it with the nine-tab Symbolab keyboard |
| `ui/matrix_editor.blood` | 39,644 | Wire into the Solve view through the linear algebra pack |
| `ui/mobile_responsive.blood` | 23,488 | Apply mobile layout rules to the live app |
| `ui/onboarding.blood` | 29,439 | Wire first-run hints if kept |
| `ui/perf_hud.blood` | 11,088 | Compare with the perf HUD in app.js and reuse or retire |
| `ui/settings_drawer.blood` | 27,107 | Compare with the settings panel in app.js and reuse or retire |
| `ui/showcase.blood` | 4,448 | Component showcase, not a user feature |
| `ui/split_screen.blood` | 39,154 | Compare with the split view in app.js and reuse or retire |
| `ui/table_regression.blood` | 23,478 | Wire into table items through the discrete and stats pack |
| `ui/tangent_explorer.blood` | 32,277 | Wire the tangent and secant explorer into the Graph view |
| `ui/taylor_slider.blood` | 31,052 | Wire the Taylor slider into the Graph view |
| `ui/url_json_share.blood` | 17,254 | Wire share links and JSON import and export |
| `ui/version.blood` | 282 | UI version constant, not a user feature |
| `ui/visual_polish.blood` | 17,631 | Apply visual polish rules to the live app |
| `ui/workspace_persistence.blood` | 48,981 | Wire local saves and history |

Total: 28 modules, 716,595 source bytes.

Some of these features exist in the live app as JavaScript reimplementations,
for example the split view, settings panel, hover trace, and perf HUD in
`ui/web/app/`. For those, the wiring step first compares the Blood module with
the JavaScript version and then reuses one of them. The features confirmed
missing from the live app are matrices, data tables, regressions, piecewise and
domain restrictions, local save and URL share, PNG and SVG export, the command
palette, and the tangent and secant explorer. The live web app wiring ticket
brings those into `ui/web/app/`.

## 19. Structured math document tree and WYSIWYG contract

The v2 editor edits a structured math tree instead of a flat text string. The
tree is the source of truth for the editor. Source text, plain text, and LaTeX
are derived from it.

### Node kinds

| Node | Slots |
|---|---|
| Row | Ordered children |
| Symbol, number, identifier | None |
| Fraction | Numerator, denominator |
| Superscript, subscript, both | Base, upper, lower |
| Square root, nth root | Radicand, index |
| Parentheses, brackets, absolute value, floor, ceiling | Body |
| Big operator (integral, sum, product, limit) | Body, lower, upper, variable |
| Derivative and partial | Body, variable, order |
| Piecewise | Value and condition per branch, optional otherwise |
| Matrix | One slot per cell, fixed rows and columns |
| Placeholder | Empty slot |

### Editing invariants

- Every slot holds a row, and a row may be empty only as a placeholder.
- The caret is always inside exactly one slot.
- Insert, delete, and moving into or out of a slot keep the invariants, and
  the invariants are checked after every edit in tests.
- A keyboard template inserts its node and moves the caret into its first
  empty slot.

### Serialization

- Engine source: the text the parser accepts. Existing linear input round-trips
  without changing meaning.
- Plain text: readable text for copy and for screen readers.
- LaTeX: for rendering and export.
- Structured tree: the JSON form sent as `input.tree` in a v2 request, so the
  engine does not have to reparse editor structure that is already known.
- Empty slots serialize to an incomplete-input state, which the router reports
  as `INCOMPLETE_INPUT`, instead of invalid syntax.
- Every keyboard template serializes to syntax the parser accepts once its
  slots are filled.

The tree lives in the web host. The core pack decodes `input.tree` into the
shared AST, and domain packs receive the same AST whether the input came from
text or from the tree.

## 20. Pack ABI

Every pack exposes the same small ABI, modeled on the current engine exports
in `engine/src/abi.blood`.

| Export | Signature | Meaning |
|---|---|---|
| `blood_alloc` | `(len, align) -> ptr` | Allocate a host buffer inside the pack |
| `blood_free` | `(ptr, len)` | Free a buffer allocated by `blood_alloc` |
| `quotient_call` | `(ptr, len) -> u64` | Run one JSON request and return `(response_ptr << 32) \| response_len`, or 0 if the response buffer could not be allocated |
| `quotient_version` | `() -> u32` | Protocol version the pack speaks |
| `quotient_pack_info` | `() -> u64` | New in v2: returns a JSON buffer, packed like `quotient_call`, with pack name, pack version, and protocol version |
| `quotient_eval_batch` | `(expr_ptr, expr_len, xs_ptr, count, out_ptr) -> i32` | Core only: evaluate one expression over many points into `f64` memory |

Rules:

- The host owns every buffer it allocates and frees it with the same pack's
  `blood_free`. The host frees the response buffer after copying it out.
- Each pack has its own linear memory. Data moves between packs only through
  the host, as copied bytes.
- Packs keep zero host imports, as the standalone engine does today, so they
  instantiate without an import object other than the half float helpers the
  UI runtime needs.
- Binary results, such as plot segments and 3D meshes, use a separate export
  that writes typed arrays into pack memory and returns their location, so
  large numeric output does not go through JSON.
- Malformed input returns an error envelope and never traps.

The JS side of the ABI is one small wrapper per pack instance, shared by all
packs because the ABI is identical. The wrapper encodes the request as UTF-8,
calls `quotient_call`, decodes the response, and frees both buffers.

## 21. CI and size gate integration

CI runs `scripts/check-engine.sh` in an engine-only copy of the workspace.
`scripts/check-ui.sh` fetches its own Blood UI packages and runs separately.
If the workflow has no direct `scripts/check-ui.sh` step, the final native
smoke test calls `scripts/check-ci-ui.py`, which runs the UI checks and
propagates their exit status. Adding a direct UI step disables this fallback.
New checks are added to those scripts or to scripts they call.

### Size gates

- `packs/budgets.json` lists each pack's raw and gzip ceiling, the standalone
  engine ceilings, and the first-paint and whole web bundle ceilings from
  section 10.
- `scripts/check-engine.sh` builds every pack with `--opt z`.
  `scripts/size-report.mjs` then measures raw bytes and Node `zlib` gzip bytes,
  and prints one line per pack with its size, budget, and headroom. This run is
  offline and reads only local files.
- `scripts/check-ui.sh` runs the same report against the built web bundle. It
  prints the first-paint download size, found by starting at `index.html` and
  following its stylesheets and static module imports, then adding
  `surface.wasm` and the core pack loaded by `boot()`. The pack loader end to
  end test compares this file list with the requests a browser makes.
- The check fails with the pack name and the overage when a pack or the
  first-paint total is over budget.
- The existing standalone engine gate (955,000 raw / 360,000 gzip) stays in
  place while `quotient_engine.wasm` is still built, and the 4 MB gzip web
  bundle budget in `scripts/build-ui-web.sh` stays in place.
- Engine checks stay offline. Pack builds use the same pinned Blood 0.0.21
  toolchain and the same offline settings as the current engine build.

### Other checks

- The relative path check from section 11.
- Protocol goldens: request and response pairs for v1 and v2, including error
  envelopes.
- Parity goldens: existing solve, calculus, and plot goldens run through the
  pack loader and compared with `main`.

## 22. Migration and rollout

The split happens in steps that each keep `main` working. The standalone
engine and the current web app stay available until the packs replace them.

| Step | Change | Done when |
|---|---|---|
| 1 | This plan | Pack layout, budgets, protocol, and migration tables are agreed |
| 2 | Core pack built as its own cdylib | Core parses and formats everything the current engine accepts, and reports its protocol version |
| 3 | Web pack loader | First paint downloads no domain pack, and a domain operation triggers exactly one pack fetch |
| 4 | Algebra pack | Existing solve goldens match `main` through the loader, and the core no longer links algebra solvers |
| 5 | Calculus pack | Existing calculus goldens match `main`, and Solve routes calculus intents to the pack |
| 6 | Graph 2D pack | Existing plot goldens match `main`, and redraw stays within the frame budget |
| 7 | Per-pack size gates | Each pack has a budget, and the report prints pack and first-paint sizes |
| 8 | Structured math tree, syntax upgrades, operation registry, protocol v2 | v1 requests still work, and results carry kind tags |
| 9 | Linear algebra, discrete and stats, and graph 3D packs | Added as their parity phases need them |
| 10 | Bridge in `surface.wasm` moves to the pack router | The UI runtime no longer links domain engines it does not need |

During steps 2 to 7 the v1 standalone `quotient_engine.wasm` is still built
and tested, so a regression in the split cannot hide behind a removed build.
It is retired only after every v1 operation is served by a pack and the parity
goldens pass.

Rollback: each step is a normal merge, so a bad step is reverted by reverting
its merge commit. The loader falls back to a clear error if a pack is missing,
so a partial deploy does not break the rest of the app.

## 23. Verification and parity criteria

The architecture is working when all of the following hold:

1. **Baseline behavior is unchanged.** Every existing engine golden, parser
   golden, and step golden passes, and the same cases run through the pack
   loader match `main` byte for byte on results and steps.
2. **First paint is small.** An E2E test confirms that loading the page does
   not download any domain pack, and that the first-paint download stays under
   the ceiling in section 10.
3. **Loads are deduplicated.** A domain operation triggers exactly one fetch
   of its pack, including when several requests need it at the same time.
4. **Failures are contained.** A failed pack load shows a clear error and
   leaves other operations and the Graph view working.
5. **Paths are relative.** The bundle served under `/Quotient/` loads every
   pack with a 200 response, and no asset request goes to the site root.
6. **Budgets hold.** Every pack is within its raw and gzip ceiling, and the
   size report prints every pack and the first-paint size.
7. **Protocol compatibility.** v1 requests get the same v1 responses as
   before, and v2 responses carry result kind tags and the error fields in
   section 15.
8. **Graph performance.** The graph redraw path stays within the 16.6 ms p95
   frame budget for 20 curves.
9. **Parity suites.** The Symbolab and Desmos parity suites added in the
   integration phase pass against the packs.

## 24. Open decisions

- **Shared helpers.** Section 2 compiles shared helpers into each pack that
  needs them. If measured pack sizes show that duplication is costly, a shared
  helper pack loaded before its dependents is the alternative. That decision
  waits for measured sizes.
- **Budget ceilings.** The ceilings in section 10 are estimates. They are
  revisited when the first packs are measured.
- **Bridge migration.** Step 10 in section 22 moves the `surface.wasm` bridge
  to the pack router. Whether `surface.wasm` keeps a copy of the core for
  typed UI calls is decided when that step starts.
- **Binary plot output.** Section 8 proposes typed array output for plot data.
  The exact export is defined with the graph 2D pack.
