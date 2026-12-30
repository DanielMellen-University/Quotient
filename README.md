# Quotient

Quotient is a step-by-step equation solver and a graphing calculator in one app. Type an equation in the Solve tab and get the answer with every step explained, then send it to the Graph tab with the solutions already pinned. Click a curve in the Graph tab to get its derivative, integral, roots, or extrema, with the working shown. Everything runs locally in the browser or as a native Linux desktop app, with no server, no account, and no paywalled steps.

**Live demo: [danielmellen-university.github.io/Quotient](https://danielmellen-university.github.io/Quotient/)**

![Solving a quadratic step by step, then graphing it with the roots pinned](docs/media/demo-solve-to-graph.gif)

The math engine and the native UI are written in [Blood](https://blood-lang.org): a symbolic and numeric math engine, a custom math typesetter, and a GPU-rendered UI. The same Blood source builds the browser version (WebAssembly) and the Linux desktop version. The browser version presents it through a small HTML and Canvas 2D front end.

## Features

### Solve

- **Symbolic computer algebra:** simplify, expand, and factor expressions, including rational expressions, radicals, and trigonometric identities, with exact fractions instead of rounded decimals.
- **Algebra:** linear, quadratic, polynomial, rational, radical, trigonometric, exponential, and logarithmic equations.
- **Calculus:** derivatives (including higher-order, partial, and implicit derivatives), indefinite and definite integrals, limits, Taylor series, tangent lines, and critical points.
- **Differential equations:** first-order separable and linear ODEs, with optional initial conditions.
- **Linear algebra:** systems of linear and nonlinear equations, plus matrix addition, multiplication, transpose, determinant, inverse, and row reduction from a typed literal or a grid editor.
- **Inequalities:** solved symbolically and shown on a number line with open and closed endpoints.
- **Step-by-step explanations:** each solve records its steps in plain English, shown as typeset step cards.
- **Verification:** answers are checked by substitution or by comparing the result with the original expression, and antiderivatives are checked by differentiating them.
- **Answer controls:** switch between exact and decimal answers, and copy the result as plain text or LaTeX.

### Graph

- **Curve types:** explicit `y = f(x)`, implicit equations, parametric curves, polar curves, and shaded inequalities.
- **Implicit curves and conics:** equations such as `x^2 + y^2 = 9` or `x^2 - y^2 = 1` are traced with marching squares, so circles, ellipses, and hyperbolas plot directly.
- **Sliders:** free parameters are detected automatically and get sliders with play and pause animation. A Taylor slider compares a curve with its Taylor polynomial as you change the order and center.
- **Tables and regressions:** generate `(x, f(x))` tables, edit values inline, and fit linear, quadratic, cubic, or exponential curves with the equation, `R^2`, and residual lines.
- **Statistics:** mean, median, variance, standard deviation, and correlation for table data.
- **Analysis on the canvas:** roots, extrema, and intersections are marked as clickable points, a hover crosshair traces curves, and a draggable tangent and secant explorer shows `f'(x0)` live.
- **Navigation:** cursor-centered wheel zoom, drag pan, pinch zoom, keyboard controls, and adaptive Cartesian or polar grids.
- **Workspace:** light and dark themes, split-screen Solve and Graph on wide screens, saved workspaces, shareable URLs, JSON import and export, PNG and SVG graph export, a command palette, and keyboard shortcuts.

![A parameter slider, an implicit circle, and the derivative overlay](docs/media/demo-slider-implicit-derivative.gif)

### Solve and Graph together

- **Radians and degrees:** the numeric keypad switches angle units for calculations and plots. See [angle modes](docs/ANGLE_MODES.md).
- **Solve to Graph:** the "Graph this" button on a Solve result opens the Graph tab with the equation plotted, the view framed around the solutions, and the exact solutions pinned.
- **Graph to Solve:** clicking a curve, or its row in the expression list, opens actions for Derivative, Integral, Roots, Extrema, Taylor, and Overlay derivative. The first five switch to Solve with the answer and its steps. Overlay derivative adds the derivative as a new curve.

## Architecture

```
Quotient
  engine/   Blood math engine: lexer, parser, AST, exact arithmetic, CAS, solvers, calculus, samplers
  ui/       Blood GPU UI: shell, Solve and Graph tabs, math typesetter, graph canvas
  ui/web/   Browser app (HTML, CSS, Canvas 2D graph) and the vendored Blood ui.web host
  bench/    Engine benchmark suite
  packs/    Engine WASM packs for v2, starting with the core pack
  docs/     Design notes, API contract, and demo media
  scripts/  Build, test, benchmark, and media scripts
```

### Why Blood

Blood compiles to native code and to WebAssembly from the same source, and its `pkg/ui` and `ui.web` libraries provide a GPU-rendered UI for Linux desktop and the browser. That made one language enough for both halves of the app:

- The UI calls the engine directly as Blood modules (`quotient_engine.api`) and passes typed expression trees. There is no JSON encoding on the path that redraws the graph every frame.
- The engine also builds as a standalone `wasm32-unknown-unknown` module with a versioned JSON interface (`quotient_call`) for the golden tests, fuzzers, and other tools. Both paths run the same engine code.
- One codebase produces the browser build and the Linux desktop build.

The [first decision record](docs/adr/0001-blood-ui-and-flutter-fallback.md) set up an early UI prototype with a Flutter web fallback in reserve. The [UI spike report](docs/UI_SPIKE.md) recorded a GO verdict, so Quotient stayed all-Blood.

### Math typesetting

Blood's UI library has no math layout engine, so Quotient has its own (`ui/typeset.blood`). It walks the engine's expression tree and lays each node out as a box with a width, ascent, and descent measured from the baseline:

- stacked fractions with a horizontal bar, superscripts, subscripts, and drawn square and nth roots
- parentheses, brackets, and absolute-value bars that grow with their contents
- integrals, sums, and limits with stacked bounds, Leibniz derivative fractions, and aligned matrices

Variables are set in italic and named functions such as `sin` and `ln` upright, in STIX Two Math, with TeX-style spacing around operators. The finished layout is painted with the UI library's GPU drawing commands. The same layout can be written out as SVG, which the tests compare against checked-in snapshots. See the [typesetter notes](docs/TYPESETTER.md).

### Rendering and WebAssembly pipeline

1. `scripts/build-ui-web.sh` compiles the UI and the engine together into one `surface.wasm` module for `wasm32-unknown-unknown`, optimized for size, and copies the browser app files from `ui/web/app` next to it.
2. In the browser, `engine.js` loads `surface.wasm`. The module has no host imports beyond the small half-float helpers the page supplies.
3. `ui/web_bridge.blood` exposes solve, step, graph plan, curve sampling, and curve action calls. Each one runs the same Blood modules the desktop UI uses.
4. `app.js` lays out the Solve, Graph, and Split-Screen views in HTML, and `graph.js` draws the coordinate plane on a Canvas 2D surface at the display's pixel ratio.
5. Sampled curves are cached per expression and viewport, so panning or zooming only re-samples the curves that need it.

The Linux desktop build uses the Blood UI in `ui/lib.blood` and the same engine code through Blood's native `pkg/ui` entry point.

## Benchmarks

Measured on this repository at commit `d5dcb6a` with Blood 0.0.21 on x86-64 Linux.

| Measure | Result | Budget |
|---|---:|---:|
| Engine native tests | 1,447 passed | all pass |
| UI native tests | 1,094 passed | all pass |
| End-to-end browser smoke scenarios | 7 of 7 passed | all pass |
| Engine WASM size, raw | 954,633 bytes | 955,000 bytes |
| Engine WASM size, gzip | 343,329 bytes | 345,000 bytes |
| Web bundle size, gzip | 998,471 bytes | 4,194,304 bytes |
| 20-curve pan and zoom, p50 frame time | 3.425 ms | 16.6 ms |
| 20-curve pan and zoom, p95 frame time | 3.620 ms | 16.6 ms |

The pan and zoom times come from the native 20-curve benchmark in `ui/perf_bench_tests.blood`, which `scripts/check-graph-perf.mjs` gates at a p95 of 16.6 ms. Frame times vary a little between runs and machines. The engine test count covers the `quotient_engine` tests, and the UI count covers the `ui/` suite, including the settings drawer tests. Timings in the latency table below also vary between runs.

Engine latency, native release build:

| Case | Median | Budget |
|---|---:|---:|
| 100,000-point `x^2` evaluation | 0.536 ms | 2.0 ms |
| 100,000-point `sin(x)` evaluation | 1.198 ms | 2.0 ms |
| 20-curve viewport update | 0.117 ms | 8.0 ms |
| 128x128 marching squares, `x^2 + y^2 = 9` | 8.841 ms | 12.0 ms |
| Quadratic solve with steps | 0.070 ms | 50.0 ms |
| Integral of `x^2*e^x` with steps | 0.005 ms | 50.0 ms |

Run `python3 scripts/bench-engine.py` to repeat the engine benchmarks. See the [benchmark notes](docs/BENCHMARKS.md).

## Build and test

### Prerequisites

On x86-64 Linux you need Clang 19, LLD 19 (which provides `wasm-ld`), Git, curl, Python 3, and Node.js 22. The browser checks also use Chrome or Chromium. The commands below install the pinned Blood 0.0.21 release inside the checkout.

```sh
git clone https://github.com/DanielMellen-University/Quotient.git
cd Quotient
mkdir -p build
bash scripts/install-blood.sh "$PWD/build/blood"
export PATH="$PWD/build/blood/toolchains/v0.0.21:$PATH"
export BLOOD_CC="$(command -v clang-19)"
export BLOOD_WASM_LD="$(command -v wasm-ld-19 || command -v wasm-ld)"
```

If Clang or `wasm-ld` is not on your PATH, set `BLOOD_CC` and `BLOOD_WASM_LD` to their full paths. The installer will not overwrite an existing directory, so reuse the installed compiler on later runs.

### Run all checks

```sh
bash scripts/check-engine.sh build/engine
bash scripts/check-ui.sh build/engine/ui
```

The engine check is offline and engine-only after preparing Binaryen. It tests the engine and its packs, builds the native library and the engine WASM module, checks the WASM size and memory budgets, runs the golden, corpus, and fuzz checks, and runs the engine benchmarks.

The UI check fetches the pinned Blood UI packages itself. It runs the UI tests, builds the web bundle, runs the graph performance and browser smoke checks, and builds the desktop binary. Either command can run on its own; the output paths above let the UI check reuse the modules built by the engine check.

### Web build

```sh
bash scripts/check-ui.sh
bash scripts/build-ui-web.sh build/ui-web
python3 -m http.server 8931 --directory build/ui-web
```

`check-ui.sh` fetches the pinned Blood UI packages, runs the UI tests, and builds the bundle into `build/ui-check/web`. `build-ui-web.sh` builds just the bundle into the directory you give it. Open <http://localhost:8931/> to use the app. Browsers do not load WebAssembly from a `file://` page, so serve the folder over HTTP.

To run the browser checks on their own:

```sh
node scripts/check-graph-perf.mjs build/ui-web
node scripts/check-e2e.mjs build/ui-web
```

### Linux desktop build

```sh
export BLOOD_CC="$PWD/scripts/clang-ui.py"
blood build quotient_ui.main -o build/quotient-ui
./build/quotient-ui
```

The desktop build uses `scripts/clang-ui.py` as the C compiler wrapper, because Blood's `pkg/ui` needs GNU inline assembly that the default flags turn off. Opening a window needs a display plus Vulkan, `wgpu-native` v29, and the Wayland, XCB, xkbcommon, FreeType, HarfBuzz, and Fontconfig development packages. Without the renderer and a display, the binary builds and exits with code 2 and a message explaining what is missing.

## Documentation

- [Changelog](CHANGELOG.md): release notes for each version
- [Design plan](docs/DESIGN.md): goals, architecture, and performance budgets
- [Engine API](docs/ENGINE_API.md): typed Blood API and the JSON interface over WASM
- [Angle modes](docs/ANGLE_MODES.md): radians and degrees in the browser and the wire protocol
- [v2 architecture](docs/V2_ARCHITECTURE.md): modular WASM packs, budgets, and wire protocol
- [Core pack](packs/core/README.md): core pack build, exports, and size budget
- [App shell](docs/APP_SHELL.md) and [design system](docs/DESIGN_SYSTEM.md): layout, themes, and components
- [Toolchain notes](docs/TOOLCHAIN.md): pinned versions and how to update them

## License

[MIT](LICENSE)
