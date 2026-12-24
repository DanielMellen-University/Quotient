# Quotient Design Plan

Repository: https://github.com/DanielMellen-University/Quotient (public, MIT)
Created: 2026-12-23
Status: Approved by Daniel (Dec 23, 2026; updated Dec 23, 2026 11:44 PM MT to Blood-first UI with Flutter fallback)

## 1. Vision

Quotient is Daniel's flagship math suite: a Symbolab-style step-by-step solver and a Desmos-style graphing calculator unified in one minimalist application. Both tabs share one symbolic and numeric math engine written in the Blood programming language (`blood-lang.org`), paired with a Blood-first GPU UI built on Blood's native `pkg/ui` and `ui.web` libraries (browser first via WebAssembly, Linux desktop as a bonus, with Flutter web as the vetted fallback if the early UI spike misses the polish bar).

What sets Quotient apart from using Symbolab and Desmos separately is that both tabs operate directly on the same expression tree:

- Solve an equation like `x^2 - 5x + 6 = 0` in the Solve tab, then click **Graph** to plot it with the roots `(2, 0)` and `(3, 0)` already pinned.
- Click any curve in the Graph tab to send it to Solve for its derivative, indefinite or definite integral, roots, extrema, or Taylor approximation, with every step explained in plain English.
- Everything runs locally in the browser (or natively on Linux desktop) with no backend server, no account wall, and no paywalled steps.

## 2. Non-Goals

To keep Quotient focused and shippable as a 1 to 2 month v1.0 project, the following are out of scope for v1.0:

- No server-side computation, user accounts, cloud sync, or database backend. Workspaces live in browser `localStorage` (or local files on desktop), shareable URL hashes, and exported JSON files.
- No 3D graphing, vector fields, or PDE solvers in v1.0. Quotient focuses on fast, sharp 2D curves (explicit, implicit, parametric, polar, and inequalities).
- No native iOS, Android, or Windows installers in v1.0. The browser build (`ui.web` hosted on GitHub Pages) is the primary target, with Linux desktop as a bonus target.
- No full Risch integration algorithm or Gröbner bases. Integration covers table rules, linearity, u-substitution, integration by parts, partial fractions, and numeric fallback for definite integrals.
- No collaborative multiplayer editing.

## 3. Architecture

Quotient uses a single-language Blood monorepo layout (with an optional `fallback_app/` directory only if the P0 UI spike QT-009 is a no-go):

```
Quotient/
  engine/          Blood 0.0.21 symbolic + numeric math engine (native + wasm32)
  ui/              Blood 0.0.21 GPU UI using pkg/ui + ui.web (web first, Linux desktop bonus)
  docs/            DESIGN.md (mirror of this plan), UI_SPIKE.md, WALKTHROUGH.md, media/
  .github/         Linux CI (Blood 0.0.21 native + wasm32, UI tests, Playwright smoke, Pages deploy)
  BACKLOG.md       Ticket index mirrored from AgentBoard QT-001..QT-117
  README.md
```

Because both the engine and the primary UI are written in Blood, the UI calls the engine through a clean internal Blood module boundary (`engine::api`) with zero JSON serialization cost on hot 60 fps graph redraws. At the same time, `engine::api` keeps a versioned JSON wire contract and a standalone `wasm32-unknown-unknown` `cdylib` build so golden tests, fuzzers, headless CLI tools, and the Flutter fallback (if needed) all share one exact interface.

```mermaid
flowchart LR
  subgraph App["Quotient (Single Blood Codebase: ui.web in Browser + Linux Desktop)"]
    subgraph UI["Blood pkg/ui + ui.web (ui.App<Msg> / ui.web.Surface<Msg>)"]
      Shell["Minimalist Shell<br/>Solve Tab + Graph Tab"]
      Editor["Math Input Editor<br/>+ Custom GPU Math Typesetter"]
      Canvas["GPU Graph Canvas<br/>(60 fps Pan/Zoom/POI)"]
      Model["Elm-style App State<br/>(Msg -> Update -> View)"]
    end

    subgraph Engine["Blood Math Engine (engine::api)"]
      API["Clean Engine API<br/>(Direct Blood Calls + JSON/WASM ABI)"]
      Parse["Lexer + Pratt Parser<br/>-> Recursive AST"]
      Sym["Symbolic CAS<br/>Simplify / Factor / Solve / Calculus"]
      Steps["Step Recorder<br/>Plain-English Templates"]
      Num["Numeric Engine<br/>Adaptive Sampler / Marching Squares / POI"]
    end
  end

  Shell <--> Model
  Editor <--> Model
  Canvas <--> Model
  Model <--> API
  API --> Parse
  Parse --> Sym
  Sym --> Steps
  Parse --> Num
  Steps --> API
  Num --> API
```

### Verified Toolchain and Runtime Facts

These facts were verified directly against Blood 0.0.21 before creating this plan:

- **Blood toolchain:** Blood v0.0.21 from `blood-lang.org`, installed on Ubuntu via the Blood repo's `tools/install/install.sh`. Linking requires `clang` and `lld`.
- **Blood native UI library (`pkg/ui` and `ui.web`):**
  - Docs: `https://github.com/anomalyco/blood/blob/dev/pkg/ui/README.md` and `https://github.com/anomalyco/blood/blob/dev/docs/guide/ui.md`.
  - GPU-rendered UI with layout, text shaping, basic controls (`ui.kit`), animation, keyboard navigation, and screen reader accessibility support.
  - Architecture follows `ui.App<Msg>` (desktop) and `ui.web.Surface<Msg>` (browser).
  - Runs on Linux desktop, macOS desktop, and in the browser. On Linux desktop, building requires Clang 19+, Vulkan, `wgpu-native` v29, and Wayland/XCB/xkbcommon/FreeType/HarfBuzz/Fontconfig dev packages.
  - `pkg/ui` has no built-in math typesetting, so Quotient builds its own custom math layout module using `ui` layout and GPU drawing primitives.
- **WASM compilation target:** Always compile standalone WASM targets with `--target wasm32-unknown-unknown --emit cdylib --opt s`. Do not use `wasm32-wasip1`, which expects WASI host imports and omits `blood_alloc` and `blood_free`. The `wasm32-unknown-unknown` core module has zero host imports and compiles to roughly 48 to 52 KB uncompressed (about 20 KB gzipped).
- **WASM string and memory ABI (for JS/CLI/Flutter fallback):** Strings cross the JS/WASM boundary as `(ptr: i32, len: i32)` UTF-8 byte slices. Callers allocate with `blood_alloc` and free with `blood_free`. `u64` return values arrive in JS as `BigInt` and must be converted with `Number()`.
- **BigInt and rationals:** `std/bigint.blood` provides arbitrary-precision integers (`add`, `sub`, `mul`, `div`, `rem`, `pow`, shifts, `parse`, `to_str`), but has no `gcd` and no rational type. Quotient builds a reduced `Rational` type on top of `BigInt` using Euclid's `gcd`.
- **Measured numeric speed:** Evaluating a polynomial over 100,000 points takes 0.19 ms in Blood WASM, and `sin` over 100,000 points takes 1.0 ms (as fast as JS `Math.sin`).
- **Blood language quirks:** Child nodes inside `Box` are read via `std.Box.get(...)`. Strings taken from a `match` arm need `.clone()`. Recursive enums, pattern matching, and `Map` work cleanly for expression trees and rewrite rules.

## 4. UI Spike and Go/No-Go Polish Bar (QT-009)

Because Blood's `pkg/ui` and `ui.web` are pre-alpha, Quotient runs an early P0 spike (**QT-009**) before building the full UI. The spike builds a minimal `ui.web` + Linux desktop prototype containing:
1. A two-tab shell (Solve and Graph)
2. A math input field with cursor and keyboard editing
3. A pannable, zoomable GPU graph canvas drawing `y = sin(x)` at 60 fps
4. Light and dark mode switching
5. A custom-drawn typeset fraction and exponent (e.g. `(x^2 + 1) / 2`)

The spike writes `docs/UI_SPIKE.md` scoring the prototype against this measurable polish bar:

| Criterion | Pass Threshold (Go) |
|---|---|
| Canvas pan/zoom frame time in Chrome | <= 16.6 ms p95 (60 fps) with smooth anti-aliased curve strokes |
| Text and math rendering quality | Crisp glyph rendering at 1x and 2x DPR; readable stacked fraction and superscript alignment |
| Typing and input latency | <= 25 ms keystroke-to-paint; working selection, backspace, and arrow navigation |
| Initial `ui.web` bundle size | <= 4 MB gzipped total web payload |
| Accessibility | Working keyboard focus traversal and screen-reader labels on tabs and input |
| Linux CI buildability | Clean, reproducible build of `ui.web` in GitHub Actions `ubuntu-latest` (desktop build verified or cleanly documented) |

**Decision rule:** If every pass threshold is met, Quotient proceeds on Blood `pkg/ui` + `ui.web` (`QT-010` onward). If any critical threshold fails with no clean fix, the spike records **NO-GO** in `docs/UI_SPIKE.md`, Daniel is notified immediately, and the project activates the Flutter fallback path (`QT-014` to `QT-016`).

## 5. Engine Module Map (`engine/src/`)

Each module has a single responsibility and pure unit tests that run natively on Linux without needing a browser.

### 5.1 Lexer (`lexer.blood`)
Tokenizes ASCII and Unicode math input into a flat token stream with byte spans for error underlines:
- Numbers (integers, decimals, scientific notation like `1.5e-3`)
- Identifiers and Greek names (`x`, `theta`, `pi`, `sin`, `ln`, `sqrt`, `d/dx`, `int`)
- Operators and delimiters (`+`, `-`, `*`, `/`, `^`, `!`, `=`, `<`, `<=`, `>`, `>=`, `(`, `)`, `[`, `]`, `{`, `}`, `,`, `|`)
- Unicode normalization: `×` -> `*`, `÷` -> `/`, `−` -> `-`, `π` -> `pi`, `≤` -> `<=`, `≥` -> `>=`, `√` -> `sqrt`.

### 5.2 Parser (`parser.blood`)
Pratt (top-down operator precedence) parser producing the AST:
- Right-associative exponentiation (`2^3^2` -> `2^(3^2)`), unary minus looser than exponentiation (`-x^2` -> `-(x^2)`).
- Implicit multiplication (`2x`, `(x+1)(x-1)`, `2sin(x)`, `x pi`) while keeping function calls unambiguous.
- Domain restrictions (`x^2 {0 <= x <= 3}`), equations/inequalities, comma-separated systems, and matrix literals (`[[1, 2], [3, 4]]`).
- Structured syntax errors with `start`, `end`, and a short plain-English message.

### 5.3 AST (`ast.blood`)
Recursive enum with `Box` indirection (read via `std.Box.get(...)`):
- `Num(Rational)`, `Float(f64)`, `Var(String)`, `Const(MathConst)`
- `Add(Vec<Expr>)`, `Mul(Vec<Expr>)`, `Pow(Box<Expr>, Box<Expr>)`, `Neg(Box<Expr>)`
- `Call(String, Vec<Expr>)`, `Rel(RelOp, Box<Expr>, Box<Expr>)`
- `Deriv`, `Integral`, `Limit`, `Matrix`, `Piecewise`
- Deterministic structural ordering, deep clone, free-variable collection, plain-text formatter, and LaTeX formatter.

### 5.4 Exact Numbers (`rational.blood`)
Built on `std/bigint.blood`:
- Euclid `gcd` and `lcm` on arbitrary-precision integers.
- Always-reduced `Rational { num: BigInt, den: BigInt }` with `den > 0` and canonical zero `0/1`.
- Exact `add`, `sub`, `mul`, `div`, `neg`, `abs`, `pow_i64`, comparisons, `to_f64`, decimal formatting, and exact integer nth-root extraction.

### 5.5 Floating-Point Evaluation (`eval.blood`)
Fast IEEE-754 `f64` evaluator for graphing and numeric fallbacks:
- Evaluates ASTs against a `Map<String, f64>` environment, supporting radians and degrees modes.
- Returns `NaN` for out-of-domain real inputs and `±inf` on division by zero so the sampler splits curves at asymptotes cleanly.

### 5.6 Canonical Form and Simplifier (`simplify.blood`)
Deterministic rewrite system normalizing expressions:
- Flattens nested `Add`/`Mul`, sorts operands strictly, folds exact rationals, combines like terms, applies exponent laws, reduces fractions, and simplifies exact radicals (`sqrt(12) -> 2*sqrt(3)`, `1/sqrt(2) -> sqrt(2)/2`).
- Guarded by a bounded pass counter and node limit against rewrite cycles.

### 5.7 Polynomial Algebra (`poly.blood`)
Dense univariate polynomials over `Rational`:
- AST <-> `Poly` conversion, addition, subtraction, multiplication, Euclidean division with remainder, derivative, primitive part, polynomial GCD, and expression expansion.

### 5.8 Factoring (`factor.blood`)
Multi-stage exact factoring over Q:
1. Numeric and variable GCF extraction.
2. Special forms: difference of squares, perfect square trinomials, sum and difference of cubes.
3. Quadratics `ax^2 + bx + c` via discriminant check.
4. Four-term grouping and Rational Root Theorem deflation via synthetic division.

### 5.9 Equation Solving (`solve.blood`)
- **Linear:** isolate variable, detect identities and contradictions.
- **Quadratic:** prefer factoring when rational, otherwise quadratic formula with simplified radicals or complex `a ± bi` roots.
- **Polynomial:** factoring, biquadratic substitution, and numeric root fallback for irreducible higher degrees.
- **Rational and radical:** clear denominators / isolate radicals, track domain exclusions, and verify every candidate to reject extraneous roots.
- **Exponential and logarithmic:** log laws, change of base, domain verification.
- **Linear systems:** exact rational Gaussian elimination to RREF (unique, parametric infinite, or no solution).
- **Nonlinear 2x2 systems:** symbolic substitution for linear + quadratic pairs, 2D Newton fallback.
- **Transcendental fallback:** sign-change bracketing + Newton-Raphson / bisection clearly labeled as numeric approximations.

### 5.10 Inequalities (`inequality.blood`)
Linear inequalities with negative sign-flip tracking, plus polynomial and rational inequalities via critical points, sign-chart testing, and interval notation output.

### 5.11 Calculus (`calculus/`)
- **Differentiation (`diff.blood`):** constant, power, sum, product, quotient, chain, trig, inverse trig, exp/log, higher-order, partial derivatives, implicit differentiation, and tangent lines.
- **Integration (`integrate.blood`):** linearity, power rule, elementary table, u-substitution, integration by parts (LIATE, tabular, cyclic), rational partial fractions, and definite integrals via FTC + adaptive Simpson numeric fallback.
- **Limits (`limit.blood`):** direct substitution, algebraic factoring/rationalization for `0/0`, one-sided limits, L'Hopital's rule, and limits at `±inf`.
- **Series (`series.blood`):** Taylor and Maclaurin series around center `a` to order `n`.
- **First-order ODEs (`ode.blood`):** separable and linear integrating-factor equations.

### 5.12 Trigonometric Identities (`trig.blood`)
Exact special angles (multiples of `pi/6` and `pi/4`), parity, Pythagorean, double/half-angle, sum/difference formulas, and periodic trig equations.

### 5.13 Step Recorder (`steps.blood`)
Shared `StepLog` recording `{ rule, title, explanation, before, after, substeps }` in plain English with automatic no-op suppression.

### 5.14 Numeric Sampler and Implicit Curves (`plot.blood`, `marching_squares.blood`)
- Adaptive 1D sampler with curvature subdivision and discontinuity/asymptote splitting.
- Parametric `(x(t), y(t))` and polar `r = f(theta)` samplers.
- Marching squares for implicit curves `F(x, y) = 0` with center-sample saddle disambiguation and polyline chaining.
- 2D inequality shading boundaries and region masks.

### 5.15 Points of Interest (`poi.blood`)
Viewport roots (sign-change bracketing + Brent/bisection + even-multiplicity check), y-intercepts, local extrema (golden-section/Brent), and pairwise curve intersections with deduplication.

### 5.16 Engine API and Optional WASM JSON ABI (`api.blood`, `abi.blood`)
- **Internal Blood API (`engine::api`):** Typed Blood structs and functions (`solve`, `simplify`, `plot_explicit`, `plot_implicit`, `find_poi`, `classify`, etc.) called directly by the Blood `pkg/ui` app with zero serialization overhead.
- **Versioned JSON + WASM ABI (`abi.blood`):** Exports `blood_alloc`, `blood_free`, `quotient_version`, `quotient_call(ptr, len) -> u64`, and `quotient_eval_batch` for CLI golden tests, fuzzing, external tooling, and the Flutter fallback.
  - Request: `{ "v": 1, "op": "...", "input": "...", "options": { ... } }`
  - Response: `{ "v": 1, "ok": true, "result": { "text", "latex", "numeric" }, "steps": [...], "error": null }`
  - Errors always return `ok: false` with `{ code, message, start, end }` and never trap WASM.

## 6. Blood UI App Structure (`ui/src/`)

### 6.1 Design Philosophy: Minimalist and Polished
- **Calm, uncluttered workspace:** generous whitespace, 1px hairline dividers, crisp GPU text and strokes, zero toolbar bloat.
- **Typography:** geometric sans-serif (Inter) for UI chrome, math serif (STIX Two Math) for rendered equations, and tabular monospace (JetBrains Mono) for coordinates and tables.
- **Color system:** warm-white canvas (`#FAFAFA`) with deep charcoal ink (`#141416`) in light mode; obsidian surface (`#111214`) with soft off-white ink (`#EAECEF`) in dark mode. Six colorblind-safe curve colors (cobalt, vermilion, emerald, amber, plum, teal).
- **Motion:** 150 to 220 ms ease-out transitions via `pkg/ui` animation helpers; zero lag on graph pan/zoom; respects reduced motion.

### 6.2 State Management (`ui.App<Msg>` / `ui.web.Surface<Msg>`)
Quotient uses Blood `pkg/ui`'s typed message-driven architecture:
- `AppState`: active tab (`Solve` or `Graph`), `WorkspaceState` (expressions, slider parameters, tables, history, settings), `ViewportState` (world bounds, pan inertia, hover trace, pinned POIs), and `SolveState` (input, action, response, expanded steps, exact/decimal toggle).
- `Msg` enum handles all user events cleanly (tab switch, input edit, pointer pan/zoom, slider drag, solve submit, tab handoff, theme toggle).
- Because the graph canvas draws directly on the GPU from `ViewportState` and calls `engine::api` in-process in Blood, pan and zoom stay well inside the 16.6 ms 60 fps budget.

### 6.3 Math Input Editor and Custom Math Typesetter
- **Keyboard-first input:** built on `pkg/ui` text input primitives with live engine parsing, auto-closing brackets, quick symbol expansion (`pi` -> `π`, `sqrt` -> `√`, `<=` -> `≤`), and red underline spans on syntax errors. Optional collapsible math keypad drawer stays hidden by default on desktop.
- **Custom math typesetter (`ui/src/typeset/`):** Since `pkg/ui` has no math layout engine, Quotient implements a dedicated recursive box-layout renderer directly over `pkg/ui` text measurement and GPU draw primitives:
  - Measures bounding boxes and baseline offsets for every AST node.
  - Renders stacked fractions with crisp horizontal vinculum rules, raised superscripts, lowered subscripts, auto-scaling parentheses/brackets, drawn radical signs, integral/sum/limit symbols with stacked bounds, and aligned matrices.

### 6.4 Graph Canvas, Gestures, Sliders, Tables, Persistence, and Accessibility
- **GPU graph canvas:** adaptive 1-2-5 major/minor gridlines, edge-pinned axis labels, smooth anti-aliased curve polylines, translucent inequality fills, tangent/area overlays, clickable POI pins, and hover crosshair trace.
- **Gestures:** cursor-centered wheel zoom, click-drag pan with inertia, touch/trackpad pinch zoom, keyboard pan/zoom.
- **Expression rail & sliders:** collapsible left rail with color dot visibility toggle, drag reorder, auto-detected parameter sliders with play/pause animation, and inline tables + regression overlay.
- **Save, share, settings:** browser `localStorage` persistence (and local JSON files on desktop), URL hash sharing, PNG/SVG graph export, radians/degrees, dark/light/system theme, precision, Cartesian/polar grid.
- **Accessibility:** leverages `pkg/ui` keyboard focus traversal and screen-reader tree, WCAG AA contrast in both themes, visible focus rings, and spoken-math accessibility labels.

## 7. Flutter Fallback Plan (Activated Only If Spike QT-009 Is No-Go)

If the P0 Blood UI spike (**QT-009**) fails to meet the polish bar in Section 4, Daniel is informed and Quotient switches its UI layer to Flutter 3.50.4 web while keeping the entire Blood math engine (`engine/`) untouched:

- **Engine bridge (already verified):** Compile `engine/` with `--target wasm32-unknown-unknown --emit cdylib --opt s`, load `quotient_engine.wasm` in Flutter web using `dart:js_interop`, `dart:js_interop_unsafe`, and `package:web`, declaring every export (`blood_alloc`, `blood_free`, `quotient_version`, `quotient_call`, `quotient_eval_batch`) as typed `external` methods on a JS interop extension type (never dynamic `callMethodVarArgs`). Convert `u64` BigInt handles via `Number()`.
- **Fallback bootstrap tickets:** `QT-014`, `QT-015`, and `QT-016` stand up the Flutter web scaffold, `EngineService`, minimalist `QuotientTheme`, Solve/Graph shell, math input bar, Flutter typesetter v1, and base `CustomPainter` graph canvas.
- **Mapping remaining UI tickets:** Every later UI ticket (`QT-028..QT-038`, `QT-060..QT-064`, `QT-080..QT-089`, `QT-091`, `QT-093..QT-098`, `QT-100..QT-101`, `QT-106..QT-114`) keeps the exact same product behavior, interactions, and visual golden tests, implemented with Flutter `ChangeNotifier` + `CustomPainter` instead of Blood `pkg/ui`. No engine ticket changes.

## 8. Testing Strategy

1. **Engine golden tests:** 200+ JSON fixtures covering lexer, parser, exact rationals, simplification, factoring, equations, systems, inequalities, calculus, matrices, and regressions.
2. **Engine property tests:** rational field axioms, `simplify(expand(factor(p))) == simplify(p)`, finite-difference derivative checks, `diff(integrate(f)) == f`, and root substitution checks.
3. **Parser and ABI fuzzing:** deterministic seeded fuzz harness feeding 5,000+ malformed inputs into the parser and `quotient_call`, asserting structured errors and zero panics/traps.
4. **UI interaction and visual golden tests:** headless render snapshot / screenshot diff tests for the design system, custom math typesetter, Solve step cards, and Graph canvas in light and dark modes.
5. **End-to-end browser smoke tests:** headless Chrome (Playwright) loading the real production `ui.web` build (or Flutter fallback build), running Solve -> Graph and Graph -> Solve flows with zero console errors.

## 9. Performance Budgets

| Metric | Target Budget | Measurement Method |
|---|---|---|
| Graph pan / zoom frame time (20 active curves) | <= 16.6 ms (60 fps); <= 8 ms engine + <= 6 ms GPU draw | Benchmark harness + dev frame-time HUD |
| 100,000-point explicit curve evaluation | <= 2.0 ms (verified: 0.19 ms poly, 1.0 ms sin) | Engine + WASM microbenchmark in CI |
| Implicit curve marching squares (128x128 grid) | <= 12 ms | Engine benchmark in CI |
| Standard algebra / calculus solve with steps | <= 50 ms | Engine benchmark suite |
| Standalone engine WASM size (`--opt s`) | <= 150 KB raw / <= 60 KB gzipped | CI size check gate |
| Initial `ui.web` total web payload | <= 4 MB gzipped; first interactive <= 2.5 s | CI bundle check + Playwright check |

## 10. Phases, Milestones, and Exit Criteria

### Phase 1: Foundation (QT-001 to QT-016)
- **Goal:** Monorepo, Blood 0.0.21 Linux CI, exact rationals, parser, clean engine API + WASM ABI, test harness, **P0 Blood UI spike (QT-009)**, Blood `pkg/ui` design system, two-tab shell, math input bar, custom typesetter v1, and 3 gated Flutter fallback tickets (`QT-014..QT-016`, only if QT-009 is no-go).
- **Exit criteria:** Engine parses and formats expressions in CI; QT-009 go/no-go decision recorded; chosen UI loads in Chrome, parses typed math, and renders typeset output.

### Phase 2: Graph (QT-017 to QT-038)
- **Goal:** Full Desmos-style 2D graphing calculator.
- **Exit criteria:** Smooth 60 fps pan/zoom with explicit, implicit, parametric, polar, and inequality curves, parameter sliders, and clickable roots, extrema, and intersections.

### Phase 3: Solve Core (QT-039 to QT-064)
- **Goal:** Full Symbolab-style algebra and trig solver with plain-English steps.
- **Exit criteria:** Simplify, expand, factor, solve equations/systems/inequalities, and simplify trig expressions all return verified exact answers with collapsible step cards.

### Phase 4: Calculus (QT-065 to QT-084)
- **Goal:** Full single-variable calculus suite plus partial derivatives and first-order ODEs.
- **Exit criteria:** Derivatives, integrals (table, u-sub, parts, partial fractions, definite), limits (including L'Hopital), Taylor series, and graph tangent/area overlays work end-to-end.

### Phase 5: Linking and Advanced (QT-085 to QT-101)
- **Goal:** Solve <-> Graph linking, tables, regressions, matrices, persistence, sharing, and desktop polish.
- **Exit criteria:** One-click Solve -> Graph and Graph -> Solve flows work; tables and regressions plot accurately; workspaces save locally, share via URL hash, and export to PNG/SVG.

### Phase 6: Polish and Release (QT-102 to QT-117)
- **Goal:** Performance budgets, accessibility, live GitHub Pages demo, Linux desktop release check, docs, and v1.0.0 release prep.
- **Exit criteria:** All budgets and 200+ golden tests pass; zero fuzz traps; Playwright E2E green against the GitHub Pages build; README, demo media, and `docs/WALKTHROUGH.md` complete; release-prep PR merged and READY FOR PUBLISH posted (only Agent 0range tags and publishes).

## 11. Risks and Mitigations

1. **Blood `pkg/ui` and `ui.web` pre-alpha maturity:**
   - *Risk:* Missing controls, text rendering glitches, or `ui.web` bundle/input issues that prevent hitting Daniel's minimalist polish bar.
   - *Mitigation:* Gate the entire UI behind the early P0 spike (**QT-009**) with hard numeric criteria and a pre-vetted Flutter 3.50.4 web fallback (`QT-014..QT-016`).
2. **Blood v0.0.21 compiler or stdlib bugs:**
   - *Risk:* Compiler ICEs or Linux desktop GPU dependency drift (Clang 19+, Vulkan, `wgpu-native` v29).
   - *Mitigation:* Pin Blood strictly to v0.0.21 in CI, keep `ui.web` as the primary CI target with Linux desktop as a documented bonus job, follow `std.Box.get(...)` and `.clone()` idioms, and log any compiler blocker per I014.
3. **Custom math typesetting complexity:**
   - *Risk:* Misaligned fractions, colliding superscripts, or unreadable radicals when building math layout from scratch.
   - *Mitigation:* Build a clean recursive box-metric engine (width, ascent, descent) tested with visual golden snapshots across light/dark themes and multiple font sizes.
4. **Numeric stability and WASM memory leaks:**
   - *Risk:* False asymptote lines, missed tangent roots like `x^2 = 0`, or leaked allocations across calls.
   - *Mitigation:* Exact rational arithmetic for symbolic math, adaptive discontinuity splitting for plots, even-multiplicity root checks, and a 10,000-call memory leak test in CI (QT-102).
