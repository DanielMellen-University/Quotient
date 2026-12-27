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
  and friends) driven by the Blood JavaScript host.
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
- `web/index.html`: browser host page for the assembled bundle.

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
