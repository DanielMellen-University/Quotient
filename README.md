# Quotient

Quotient is a work-in-progress equation solver and graphing calculator in one app.
The current scaffold builds a Blood engine for Linux and WebAssembly plus a
Blood `pkg/ui` prototype with Solve and Graph tabs; it does not solve
equations yet.

## Demo

Solve tab, solved quadratic, in light and dark mode:

![Solve tab in light mode](docs/media/quotient-solve-light.png)
![Solve tab in dark mode](docs/media/quotient-solve-dark.png)

Graph tab with y = x^3 - 3x:

![Graph tab in light mode](docs/media/quotient-graph-light.png)
![Graph tab in dark mode](docs/media/quotient-graph-dark.png)

Step-by-step solving, then the graph with the roots pinned, zoomed and panned:

![Solve steps to graph with pinned roots](docs/media/demo-solve-to-graph.gif)

Taylor slider, implicit curves, and the derivative overlay in split view:

![Slider, implicit curves and derivative overlay](docs/media/demo-slider-implicit-derivative.gif)

The screenshots and GIFs are rebuilt with `node scripts/capture-media.mjs`
and `python3 scripts/build-media.py`. `scripts/check-media.py` checks that
they exist, are valid, stay under 3 MB, and that the GIFs loop.

## Build and test

On x86-64 Linux, install Clang 19, LLD 19 (with `wasm-ld`), Git, curl, Python 3
and Node.js 22. The commands below install the verified Blood 0.0.21 release
inside this checkout and run the same engine checks as CI.

```sh
mkdir -p build
bash scripts/install-blood.sh "$PWD/build/blood"
export PATH="$PWD/build/blood/toolchains/v0.0.21:$PATH"
export BLOOD_CC="$(command -v clang-19)"
export BLOOD_WASM_LD="$(command -v wasm-ld-19 || command -v wasm-ld)"
bash scripts/check-engine.sh
```

If the compiler or linker isn't on your PATH, set `BLOOD_CC` and
`BLOOD_WASM_LD` to the full paths before running the checks. Reuse the installed
compiler on later runs; the installer won't overwrite an existing destination.

The checks build `build/engine/libquotient.so` and
`build/engine/quotient_engine.wasm`, load both, and read the version they
report. The WebAssembly module must work without host imports, and the
checks also exercise its JSON request boundary end to end; see the
[engine API notes](docs/ENGINE_API.md). The [backlog](BACKLOG.md)
lists what comes next.

See the [toolchain notes](docs/TOOLCHAIN.md) for what is pinned and how to update it.

## Engine API

The Blood UI calls the typed `quotient_engine.api` module directly
(`version`, `parse`, `format`) with no JSON overhead. Tests, a future CLI,
and the Flutter fallback use the same operations through a versioned JSON
envelope over the WASM exports `blood_alloc`, `blood_free`,
`quotient_version`, and `quotient_call`:

```json
{ "v": 1, "op": "parse", "input": "2x^2 + 1/3" }
```

Malformed JSON returns an `INVALID_JSON` error envelope instead of trapping,
and the gzipped module is held to a 350,000 byte budget. The full contract,
error codes, and buffer ownership rules are in the
[engine API notes](docs/ENGINE_API.md).

## Design

The [design plan](docs/DESIGN.md) covers the proposed engine, graphing UI and
release milestones. The [first decision record](docs/adr/0001-blood-ui-and-flutter-fallback.md)
explains what the Blood UI prototype needed to prove before Flutter web was
considered, and the [UI spike report](docs/UI_SPIKE.md) records the measured
GO verdict: Quotient stays all-Blood. Run `bash scripts/check-ui.sh` to build
and test the prototype. The [design system](docs/DESIGN_SYSTEM.md) defines
the light and dark tokens, curve palette, typography, motion, and reusable
Q components the shell is built from, and the [app shell](docs/APP_SHELL.md)
covers the Solve and Graph top bar, Alt+1 and Alt+2 shortcuts, and the
responsive desktop and narrow layouts.

To check the design docs without building the engine or requesting external
links, run:

```sh
python3 scripts/check-design.py
python3 tests/test_design.py
```

The first command checks titles, numbered sections, and local Markdown links,
including simple heading anchors. It checks only the syntax of HTTP(S) links.
The tests also check that the mirror still matches the approved revision
pinned in the decision record. If the approved plan changes, update that pin
and the mirror together.
