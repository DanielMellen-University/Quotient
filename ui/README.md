# Quotient UI

Blood `pkg/ui` app shell (QT-011, on the QT-009 spike): Solve and Graph tabs, math
input with live validation, pannable and zoomable `y = sin(x)` graph,
light and dark mode, and a typeset fraction. The verdict and measurements
are in [docs/UI_SPIKE.md](../docs/UI_SPIKE.md): GO, Quotient stays
all-Blood.

## Layout

- `lib.blood`: model, messages, draw and update shared by both targets,
  plus the Linux desktop entry point (`quotient_ui.main`).
- `web_frame.blood`: `ui.web` browser surface exports (`open_surface`
  and friends) and the `open_bridge`, `bridge_call`, `bridge_read`, and
  `bridge_bind` exports used by the browser app.
- `web_bridge.blood`, `web_bridge_tests.blood`: JSON calls that run solve,
  graph plans, curve sampling, and curve actions for the browser app.
- `version.blood`, `version_tests.blood`: release version reported by the UI, read from the engine identity.
- `viewport.blood`, `graph.blood`, `input.blood`: pure pan and zoom
  math, curve sampling and input validation, each with unit tests.
- `typeset.blood`, `typeset_tests.blood`: QT-013 custom math typesetter
  v1 with recursive box-metric layout over `quotient_engine.ast.Expr`,
  stacked fractions, superscripts, subscripts, square/nth root radicals,
  height-scaling delimiters, STIX Two Math styling metadata, Blood
  `pkg/ui` GPU draw emission, and deterministic SVG snapshots. See
  [docs/TYPESETTER.md](../docs/TYPESETTER.md).
- `viewport_state.blood`: QT-028 `ViewportState` with world bounds,
  canvas size, a square aspect lock (on by default, optional unlocked
  aspect), world and screen transforms, anchor zoom, pixel and world
  pan, home reset, fit bounds, resize, and span clamps from `1e-9` to
  `1e9`, with unit tests.
- `graph_grid.blood`: QT-029 coordinate plane over `ViewportState`.
  Adaptive 1-2-5 major tick spacing that keeps major lines 60 to 120 px
  apart whenever a 1-2-5 step fits that band (about 51 to 129 px in the
  few gaps where none does), minor subdivisions (5 for mantissas 1 and
  5, 4 for 2), axes drawn with heavier weight, and tabular monospace
  labels with no negative zero, no trailing fraction zeros, and
  scientific notation outside 1e-4 to 1e6. Labels sit beside the axes
  and pin to the canvas edge when an axis is panned off-screen. Colors
  come from the QT-010 tokens for light and dark, and label contrast
  clears WCAG AA. Draw-command goldens for the default, zoomed-in and
  off-origin views in both themes live in `goldens/graph-grid-*`, with
  SVG renderings checked by `scripts/graph_grid_golden.py`.
- `graph_interaction.blood`, `graph_interaction_tests.blood`: QT-030
  graph navigation over `ViewportState`. Pointer drag pans 1:1 and, on
  a fast release, glides to a soft stop with exponential inertia
  (frame-rate independent, off under `reduced_motion`). Wheel and
  trackpad scroll zoom exponentially around the cursor. Two-finger
  pinch scales by the finger distance around the previous midpoint and
  pans with the midpoint. Double click zooms in 2x around the clicked
  point, animated over the 180 ms ease-out motion token by ticks, or at
  once under `reduced_motion`. Arrow keys pan, `+` and `-` zoom around
  the center, and `0` or `Home` resets. The controller takes explicit
  events and tick times, so ui.web and desktop hosts drive it the same
  way, and `grid_commands` returns the QT-029 grid for the current view.
- `polar_grid.blood`, `viewport_controls.blood`, `polar_controls_tests.blood`: QT-037 polar coordinate grid and top-right floating viewport controls. Draws concentric 1-2-5 radius rings (elliptical when non-square) and 12 radial spokes at `pi/6` (30 deg) increments with radian or degree labels. The floating pill cluster provides `+`, `-`, `Home` (reset to `[-10, 10]`), and a `Viewport` popover for exact `xMin/xMax/yMin/yMax` bounds with validation, square aspect lock, and `Cartesian` / `Polar` / `Off` grid switching. SVG goldens live in `goldens/polar-controls-*.svg` and are checked by `scripts/polar_controls_golden.py`.
- `design.blood`, `components.blood`, `showcase.blood`: the QT-010
  minimalist design system. Theme tokens for light and dark, spacing,
  typography and motion tokens, QButton, QChip, QSurfaceCard, QDivider
  and QSegmentedTab over `ui.kit`, and a component showcase with
  headless golden tests. See
  [docs/DESIGN_SYSTEM.md](../docs/DESIGN_SYSTEM.md). Fonts use system
  stacks naming Inter, STIX Two Math and JetBrains Mono first; no font
  files are bundled.
- `shell.blood`, `shell_tests.blood`: QT-011 responsive layout
  (desktop 1280x800, narrow 430x900), Alt+1 and Alt+2 tab shortcuts,
  state preservation, and surface interaction tests that click the
  real controls. See [docs/APP_SHELL.md](../docs/APP_SHELL.md).
  Shell SVG goldens for both sizes in light and dark live in
  `goldens/` and are checked by `scripts/shell_golden.py`.
- `web/index.html` and `web/app/`: the browser app page, styles, and
  Canvas 2D graph renderer.
- `web/host/`: the vendored Blood `ui.web` host, kept for the surface
  exports but no longer copied into the bundle.

## Build and test

From the repository root, with Blood 0.0.21 on PATH:

```sh
bash scripts/check-ui.sh
```

That checks and tests the package, builds the browser bundle into
`build/ui-check/web` with the 4 MB gzipped budget, builds the Linux
desktop binary and runs it headless. Serve the bundle directory over
HTTP or localhost to open it in a browser. The desktop window needs
wgpu-native v29, Vulkan and the Wayland, XCB, xkbcommon, FreeType,
HarfBuzz and Fontconfig development packages; without them the binary
exits 2 with an explanation instead of opening a window.
