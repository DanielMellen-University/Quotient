# Changelog

All notable changes to Quotient are recorded here.

## 1.0.0 (December 27, 2026)

First release. Quotient is a step-by-step equation solver and a graphing
calculator in one app, written in Blood. It runs in the browser as
WebAssembly and as a native Linux desktop app. The highlights below follow
the six phases of the project.

### Core engine and parsing

- Exact arithmetic on arbitrary-size integers and reduced rational
  numbers, so symbolic results stay as fractions instead of rounded
  decimals.
- A math lexer with source spans and Unicode normalization, a bounded
  recursive expression tree, and a Pratt parser that handles operator
  precedence, implicit multiplication, and precise syntax errors.
- A typed engine API, plus a versioned JSON interface over a standalone
  WebAssembly module for tests and other tools.
- A fast floating-point evaluator with variable bindings, constants, and
  elementary functions.
- Custom user-defined functions such as `f(x) = ...`, with a guard
  against recursive definitions.

### Symbolic algebra and solvers

- A deterministic canonical form, and a simplifier that records each
  rewrite as a plain-English step.
- Exact radical simplification, denominator rationalization, expansion,
  and polynomial algebra with Euclidean division and polynomial GCD.
- Factoring over the rationals: common factors, difference of squares,
  quadratics, grouping, sum and difference of cubes, and the rational
  root theorem.
- Rational expression simplification with common denominators and
  partial fractions, plus trigonometric simplification with exact
  special-angle identities.
- Equation solvers for linear, quadratic, higher-degree polynomial,
  rational, radical, trigonometric, exponential, and logarithmic
  equations. Radical and rational solutions are checked for extraneous
  roots, and a numeric fallback handles transcendental equations.
- Systems of linear equations solved by exact rational row reduction,
  nonlinear 2x2 systems, and inequalities shown in interval notation.
- A Solve router that detects the intent of the input automatically.

### Calculus, ODEs, linear algebra, and statistics

- Symbolic differentiation with the product, quotient, and chain rules,
  trigonometric, exponential, and logarithmic derivatives, higher-order
  derivatives, and critical point analysis.
- Implicit differentiation with tangent line equations, and partial
  derivatives with gradient vectors.
- Indefinite integration by table rules, u-substitution, integration by
  parts, and partial fractions. Definite integrals use the fundamental
  theorem of calculus, with adaptive Simpson quadrature as a fallback.
- Limits by substitution, cancellation, rationalization, one-sided
  limits, L'Hopital's rule, and limits at infinity.
- Taylor and Maclaurin series, and first-order separable and linear
  differential equations with optional initial conditions.
- Matrix addition, multiplication, transpose, determinant, inverse, and
  row reduction, with steps.
- Summary statistics and linear, polynomial, and exponential regression
  fits.

### 2D graphing, sliders, regressions, and interactive canvas

- Adaptive sampling for explicit curves, with asymptote splitting, plus
  parametric and polar curve samplers.
- Implicit curves traced with marching squares, and shaded inequality
  regions.
- Viewport root, extrema, and intersection finders, shown as clickable
  points of interest.
- A GPU graph canvas with adaptive gridlines and labeled axes, polar
  grid mode, smooth pan, cursor-centered wheel zoom, pinch zoom, and
  inertia.
- An expression list with reordering, visibility, and colors, parameter
  sliders with animation, domain restrictions, and piecewise plots.
- A hover crosshair with a live coordinate trace, a tangent and secant
  explorer, a shaded area overlay with draggable bounds, and a Taylor
  polynomial slider.
- Function data tables with inline editing, and regression fits drawn
  over table points with the equation, R^2, and residuals.
- Graph export as high-DPI PNG or standalone SVG.
- 3D graphing is not part of 1.0.0.

### Web UI shell, accessibility, polish, and browser smoke suite

- A minimalist design system with light and dark themes, and a shell
  with Solve and Graph tabs.
- A keyboard-first math input bar with live validation, a collapsible
  math keypad, and a custom math typesetter for fractions, roots,
  exponents, integrals, limits, sums, and matrices.
- Solve tab results with collapsible step cards, calculus step cards,
  an exact and decimal toggle, copy as text or LaTeX, a verification
  badge, a number-line view for inequalities, and a matrix editor.
- One-click Solve to Graph and Graph to Solve handoffs, split-screen
  mode on wide screens, saved workspaces with history, shareable URLs,
  JSON import and export, a settings drawer, and a command palette.
- Accessibility work: WCAG AA contrast checks, keyboard navigation,
  focus rings, and spoken math for screen readers.
- First-run onboarding hints, a keyboard shortcut sheet, a mobile
  layout with a bottom sheet and touch controls, and a visual polish
  pass for animations and empty or error states.
- Plain-English error messages across the input bar, Solve tab, and
  other panels.
- A browser smoke suite that runs 7 scenarios against the production
  web build.
- A full-window browser app with Solve, Graph, and Split-Screen views,
  light and dark themes, example presets, and layouts for desktop,
  tablet, and phone widths.
- A Canvas 2D graph drawn at the display's pixel ratio, with adaptive
  1-2-5 gridlines, labeled axes, smooth curves that break at
  discontinuities, pinned solution callouts, hover tracing, and
  floating zoom controls.
- Solve results shown as an answer card with numbered step cards and
  rule tags, and a Graph expression list with visibility toggles and
  parameter sliders.
- Demo screenshots and GIFs captured from the live browser app.

### Documentation, benchmarks, and release verification

- A README with the feature overview, architecture, benchmarks, and
  build guide, plus demo GIFs and screenshots.
- Design notes, the engine API contract, and toolchain notes under
  `docs/`.
- An engine benchmark suite for evaluation, sampling, and solve latency.
- A golden test suite with more than 200 fixtures, parser and ABI fuzz
  campaigns with a regression corpus, and an engine memory audit.
- A pre-release bug bash with a clean-checkout verification recorded in
  `docs/verification.md`.
- The engine and UI now report version 1.0.0.

### Release checks

Measured on this repository with Blood 0.0.21 on x86-64 Linux.

| Check | Result | Budget |
|---|---:|---:|
| Engine WASM size, raw | 954,633 bytes | 955,000 bytes |
| Engine WASM size, gzip | 343,310 bytes | 345,000 bytes |
| Web bundle size, gzip | 1,180,551 bytes | 4,194,304 bytes |
| Engine native tests | 1,447 passed | all pass |
| UI native tests | 1,121 passed | all pass |
| Browser smoke scenarios | 7 of 7 passed | all pass |

The Linux desktop binary builds. On a machine without the wgpu-native
v29 renderer it exits with code 2 and says which renderer is missing.
