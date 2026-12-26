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
- `viewport.blood`, `graph.blood`, `typeset.blood`: pure pan and
  zoom math, curve sampling, and fraction layout, each with unit
  tests.
- `input.blood`, `input_tests.blood`, `math_input_tests.blood`:
  QT-012 keyboard-first math input bar shared by Solve and Graph.
  Live `engine::api` parse on every keystroke, formatted preview,
  auto-closing brackets, `pi`/`sqrt`/`<=`/`>=` glyph replacements,
  exact error span underline plus hint, and surface interaction
  tests. Focused, valid, and error SVG goldens live in `goldens/`
  and are checked by `scripts/math_input_golden.py`. See
  [docs/MATH_INPUT.md](../docs/MATH_INPUT.md).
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
