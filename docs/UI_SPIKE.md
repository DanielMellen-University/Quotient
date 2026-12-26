# UI Spike Report (QT-009)

Blood 0.0.21 `pkg/ui` plus `ui.web` prototype, measured December 24, 2026.
Prototype: two-tab Solve and Graph shell, math input field with live
validation, pannable and zoomable `y = sin(x)` graph, light and dark mode
toggle, and a custom-drawn typeset fraction `(x^2 + 1) / 2` with a raised
superscript. The same Blood `draw` and `on` functions back the Linux
desktop entry point (`ui.run`) and the browser surface
(`ui.web.Surface<Msg>` through the `open_surface` Wasm exports in
`ui/web_frame.blood`).

## Verdict: GO

Quotient stays all-Blood on `pkg/ui` and `ui.web`. The Flutter fallback
tickets QT-014 to QT-016 stay dormant. Two conditions ride with the GO,
both recorded below: verify the WebGPU renderer and the Linux desktop
window on real GPU hardware before the QT-011 shell hardens, and keep
drawing the curve with quads until the Canvas 2D fallback paints strokes.

## Measured gates

Environment: headless Chromium (Playwright build) on Linux x86-64, no GPU.
The browser used the `ui.web` Canvas 2D fallback renderer. Frame deltas
are requestAnimationFrame intervals, so they floor at the 60 Hz vsync
interval of about 16.7 ms; the Blood frame build cost was measured
separately in Node through the same `openWindow` host the browser uses.

| Gate | Threshold | Measured | Result |
| --- | --- | --- | --- |
| Canvas pan frame time | p95 at or below 16.6 ms, smooth curve | Pan delta p95 16.9 ms, max 16.9 ms over 115 frames, no dropped frames, no long tasks; Blood step p95 0.34 ms over 200 pan steps | Pass, vsync bound |
| Canvas zoom frame time | p95 at or below 16.6 ms | Zoom delta p95 16.9 ms, max 18.2 ms over 85 wheel frames | Pass, vsync bound |
| Glyph rendering | Crisp at 1x and 2x DPR, legible stacked fraction, aligned superscript | Screenshots below at 1x and 2x; fraction rule, numerator and denominator centered, superscript raised | Pass |
| Math input latency | Keystroke to paint at or below 25 ms; selection, backspace, arrows work | p95 16.9 ms over 20 inserts (one frame); typing, backspace and select-all verified in the field; arrow keys use the native HTML input caret | Pass |
| Initial bundle | At or below 4 MB gzipped | 281,549 bytes gzipped total (Wasm surface 237,475, host JS and shader the rest) | Pass |
| Accessibility | Keyboard focus traversal, screen reader names on tabs and input | Tab order: Dark mode, Solve, Graph, Math input; names exposed for both tabs, the input, the dark toggle (role switch) and graph tools | Pass |
| Linux CI build | Reproducible `ui.web` build on GitHub Actions Ubuntu; desktop verified or documented | `scripts/check-ui.sh` runs as its own CI step (I016 split from the engine check): check, 18 unit tests, web bundle with budget, desktop build; desktop binary runs and exits 2 headless without wgpu-native | Pass with desktop window unverified |

## Screenshots

Solve tab at 1x DPR, dark mode, typeset fraction:

![Solve tab 1x](media/ui-spike-solve-1x.png)

Graph tab at 1x DPR after panning, dark mode:

![Graph tab 1x](media/ui-spike-graph-1x.png)

Graph tab in light mode:

![Graph tab light](media/ui-spike-graph-light-1x.png)

Solve tab at 2x DPR, light mode:

![Solve tab 2x](media/ui-spike-solve-2x.png)

## Findings and edges

- Canvas strokes do not paint in the Canvas 2D fallback. The first graph
  used `v.canvas` strokes (236 strokes in the surface frame, verified by
  unit test) and rendered blank in headless Chromium, because the
  fallback renderer in `pkg/ui/web/js/render.js` draws quads and labels
  only. The curve, grid and axes now draw as `paint_rect` quads, which
  paint on both renderers. The quad curve is slightly beaded at 1x
  compared with a stroked path; revisit when the fallback gains strokes
  or when WebGPU is the guaranteed path.
- WebGPU was not verified. Forcing SwiftShader WebGPU in headless
  Chromium lost the graphics device, and no real GPU was available in
  this environment. The WebGPU renderer, its anti-aliased strokes and
  glyph atlas still need a real-hardware pass.
- The Linux desktop binary builds and runs, exiting 2 with a clear
  message when wgpu-native v29 and a display are absent. Opening a real
  window needs Clang 19+, Vulkan, wgpu-native v29 and the Wayland, XCB,
  xkbcommon, FreeType, HarfBuzz and Fontconfig development packages;
  that window is unverified.
- The release Wasm link needs half float helpers on wasm-ld 19:
  `__extendhfsf2` and `__truncsfhf2` were undefined in CI while newer
  linkers resolve them from the Blood runtime. The browser host
  provides them as env imports (patched `ui/web/host/window.js`),
  `scripts/wasm-ld-ui.py` links with `--allow-undefined`, and
  `ui/half_shim.blood` pins the conversion semantics in tests.
- Building `pkg/ui` on Linux needs GNU inline assembly for its
  `.deplibs` entries, while Blood passes `-fno-gnu-inline-asm`.
  `scripts/clang-ui.py` filters that one flag; without it the native
  build fails in `shell_linux.c`.
- The `ui.kit` switch label painted near-white in light mode in the web
  host, and default buttons painted black in light mode. The prototype
  uses styled buttons with explicit theme colors for the dark toggle and
  graph tools.
- UI dependencies are fetched at the pinned Blood v0.0.21 tag and
  verified against `package.lock`, so the UI check cannot run offline
  like the engine checks. The browser host JS and shader are vendored
  unmodified under `ui/web/host` with their MIT license, after a CI run
  failed fetching them from raw.githubusercontent.com with curl exit 22.
- The graph canvas is a fixed 820 by 420 point surface in the spike.
  Responsive sizing belongs to QT-011.

## Reproduce

```sh
bash scripts/check-ui.sh
python3 -m http.server 8931 --directory build/ui-check/web
CHROME_BIN=/path/to/chrome node scripts/measure-ui-web.mjs \
  http://127.0.0.1:8931/index.html build/ui-measure
```

`scripts/measure-ui-web.mjs` prints the frame, input, editing,
accessibility and screenshot measurements used above as JSON.
