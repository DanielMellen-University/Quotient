# Release verification

This page records the pre-release bug bash, the error-message audit, and
the clean-checkout and Linux desktop build results.

## Error-message audit

User-facing errors are formatted in `ui/`. The engine is unchanged, so the
engine WASM size stays at 954,633 raw bytes (budget 955,000) and 343,329
gzip bytes (budget 345,000).

`ui/error_messages.blood` rewrites engine parser and router messages into
plain sentences before they reach the screen. It covers:

- The live math input hint under the shared math bar, including the
  expression rail rows.
- Solve tab results, including calculus requests typed into the Solve tab.
- Calculus actions run from the command palette.
- The Solve to Graph link used by split-screen mode, which now shows the
  specific failure instead of a generic message.

Examples of the rewrites:

| Engine message | Shown to the user |
|---|---|
| `Expected expression` | Something is missing here. Add a number, variable, or expression. |
| `Unclosed parenthesis` | A parenthesis is not closed. Add the missing ). |
| `Invalid character` | This character is not supported in math input. Remove it or replace it with a math symbol. |
| `order` | That order is outside the supported range. Use a derivative order from 1 to 12, or a series order from 0 to 10. |
| `ODE` | This differential equation is not supported yet. Try a first-order equation such as y' = x + y. |
| `undef` | The expression is undefined at that point. Try a different point. |

Other panels had short lowercase messages, which now read as sentences:
the area overlay integral readout, the viewport bounds fields, the
tangent explorer, the Taylor slider, the regression fit degree, the
slider bounds editor, and the lightweight input status text. The web
shell now shows a plain explanation when startup fails, and keeps the
original browser message in the console.

### Bug found and fixed

The Solve tab treated calculus requests such as `diff(x^2, x)`,
`int(x)`, `limit(sin(x)/x, x, 0)`, and `y' = y` as plain expressions and
echoed them back as a simplified result. With the Auto action, the Solve
tab now sends requests that the engine recognizes as calculus to the
calculus router, so they are computed or report a specific error.

### Audit tests

`ui/error_messages_tests.blood` checks the rewritten messages and runs
the user-facing error paths for empty input, syntax errors, unbalanced
parentheses, unknown functions, division by zero, domain errors,
singular and non-square matrices, unsupported integrals and series,
invalid derivative orders, invalid bounds, slider bounds, share links,
and the tangent explorer. One test walks every audited path and fails if
a message does not read as a sentence or still contains an internal
label such as `ODE`, `undef`, or `int_a^b`.

`scripts/check-ui.sh` requires all 17 audit tests to run and pass.

## Local check results

Run on Debian GNU/Linux 13 (x86_64) with Blood 0.0.21, clang 19.1.7,
Node.js 24.24.0, Python 3.13.5, and Google Chrome 157.

```sh
export PATH="/path/to/blood/toolchains/v0.0.21:$PATH"
bash scripts/check-engine.sh build/engine
bash scripts/check-ui.sh build/ui-check
```

`scripts/check-engine.sh` and `scripts/check-ui.sh` are separate checks.
Run both to cover both suites. The first is offline and checks the engine
and packs; the second fetches its own pinned Blood UI packages.

| Check | Result |
|---|---|
| Workspace native tests (`blood test` over engine and UI) | 2,537 passed, 0 failed |
| Golden suite | 254 fixtures across 14 categories, 37/37 direct native tests passed |
| WASM goldens | 41 passed |
| Step log WASM goldens | 8/8 goldens and 9 boundary cases passed |
| WASM parser corpus | 5,000 passed, zero traps |
| Native parser corpus | 5,000 passed |
| Fuzz regression corpus | 94 passed across 7 files, zero traps |
| WASM fuzz campaign | 25,000 inputs plus 1,000 batch inputs passed, zero traps |
| Native fuzz suite | 25,000 engine inputs, 5,000 wire frames, 13 reproducers passed |
| Engine WASM size | 954,633 raw / 343,310 gzip bytes |
| UI native tests | 1,121 passed, 0 failed, including 17/17 error-message audit tests and 8/8 web bridge tests |
| UI goldens and contrast audit | all match, 106 contrast pairs, 0 violations |
| Web app theme contrast | 30 pairs at WCAG AA or better |
| Web app helper tests | 6 passed |
| Graph perf | native p95 4.059 ms (budget 16.6 ms), browser pan and zoom p95 16.7 ms |
| Browser smoke suite | 7/7 scenarios passed, 0 page errors, 0 console errors, 0 WASM traps |
| UI web bundle | 1,180,551 gzip bytes (budget 4,194,304) |
| Compiler warnings | none reported |

## Linux desktop build

```sh
export PATH="/path/to/blood/toolchains/v0.0.21:$PATH"
export UI_CLANG=$(command -v clang)
export BLOOD_CC="$PWD/scripts/clang-ui.py"
blood build quotient_ui.main -o build/quotient-ui
timeout 10 build/quotient-ui
```

Result: the desktop binary builds (`ok: built quotient_ui.main`). Running
it exits with code 2 and prints:

```text
ui linux: built without the wgpu-native v29 renderer; rebuild with webgpu/webgpu.h and webgpu/wgpu.h on the include path.
```

The same exit code 2 happens under `xvfb-run`. The build machine has the
Vulkan loader (`libvulkan1` 1.4.309), Mesa 25.0.7, Wayland, XCB, and
xkbcommon runtime libraries, but no Vulkan ICD and no wgpu-native v29
headers or library. The desktop window therefore cannot open here, and
exit 2 is the documented headless result that `scripts/check-ui.sh`
accepts. A desktop window on a machine with wgpu-native v29 and a GPU or
software Vulkan driver is still unverified.

Prerequisites for a real desktop window, from `ui/README.md`: wgpu-native
v29, Vulkan, and the Wayland, XCB, xkbcommon, FreeType, HarfBuzz, and
Fontconfig development packages.

## Clean-checkout verification

This run predates the browser app overhaul, so its UI counts and bundle
size are the earlier ones.

```sh
git clone --branch E/quotient-bug-bash <repository> /tmp/quotient-clean-verify
cd /tmp/quotient-clean-verify
export PATH="/path/to/blood/toolchains/v0.0.21:$PATH"
bash scripts/check-engine.sh build/engine
bash scripts/check-ui.sh build/ui-check
```

Both commands completed without errors on the fresh clone, with the same
results as the working tree:

- Engine: 2,527 native tests passed, golden suite 254 fixtures (37/37
  direct tests), 41 WASM goldens, parser corpora 5,000 WASM and 5,000
  native, fuzz regression corpus 94, WASM fuzz 25,000 inputs, native fuzz
  suite passed. Engine WASM 954,633 raw / 343,329 gzip bytes.
- UI: 1,111 native tests passed, including 17/17 error-message audit
  tests. All UI goldens match and the contrast audit reports 0
  violations. Native graph perf p95 3.980 ms within the 16.6 ms budget.
  Browser smoke suite 7/7 passed with 0 page errors, 0 console errors,
  and 0 WASM traps. UI web bundle 1,163,090 gzip bytes.
- No compiler warnings were reported.
- The Linux desktop binary built and exited 2, as described above.

The temporary clone was removed after the run.

## Version 1.0.0

The engine identity changed from `0.1.0-dev` to `1.0.0` in
`engine/lib.blood`. The native ABI smoke check, the WASM ABI smoke
check, the WASM API smoke check, the API golden fixture, and the engine
unit tests now expect `1.0.0`. The synthetic native libraries in
`tests/test_native_smoke.py` use 5-byte version strings to match.

The UI had no version of its own. `ui/version.blood` adds
`app_version()`, which returns the engine identity, and
`ui/version_tests.blood` checks that it equals `1.0.0`. The browser page
title is now `Quotient`, and the Settings panel shows `Quotient 1.0.0`.

### Release artifacts

Built outside the tracked tree with `scripts/build-ui-web.sh` and
`blood build quotient_ui.main`.

| Artifact | Size |
|---|---:|
| Engine WASM, raw | 954,633 bytes (budget 955,000) |
| Engine WASM, gzip | 343,310 bytes (budget 345,000) |
| Web bundle, gzip total | 1,180,551 bytes (budget 4,194,304) |
| Linux desktop binary | 3,959,736 bytes |

The raw engine WASM size is unchanged by the version bump, and the gzip
size dropped by 19 bytes. The desktop binary is an ELF 64-bit x86-64
executable. Run headless, it exits with code 2 and reports that it was
built without the wgpu-native v29 renderer, which is the documented
result on this machine.

## Browser app

The browser build now serves the app in `ui/web/app`. It fills the
window and was checked in headless Chrome at 1440x900, 1024x768, and
390x844 in both themes. Every solve, curve sample, and curve action goes
through `ui/web_bridge.blood` into the same Blood modules the desktop UI
uses.

`scripts/measure-ui-web.mjs` on the built bundle reported a p95 of
16.8 ms for keystroke to paint, 16.7 ms for pan frames, and 16.8 ms for
zoom frames, with no long tasks.

`scripts/capture-media.mjs` and `scripts/build-media.py` produce every
file under `docs/media` from the live app:

| File | Size |
|---|---|
| `quotient-solve-light.png`, `quotient-solve-dark.png` | 1440x900 |
| `quotient-graph-light.png`, `quotient-graph-dark.png` | 1440x900 |
| `demo-solve-to-graph.gif` | 960x600, 12 frames, 383,892 bytes, loops |
| `demo-slider-implicit-derivative.gif` | 960x600, 19 frames, 303,790 bytes, loops |
