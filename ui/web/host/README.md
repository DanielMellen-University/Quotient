# Vendored Blood ui.web host

These files are copied from Blood 0.0.21, revision
37743b769c9addf5c6ed0357caede6d6e8979992: `pkg/ui/web/js/` (abi.js,
trap.js, host.js, window.js, render.js, editor.js) and
`pkg/ui/linux/shaders.wgsl.inc` (as ui.wgsl). They are MIT licensed;
see LICENSE in this directory. window.js carries one Quotient patch: half float env imports for
wasm-ld 19 links (see docs/UI_SPIKE.md). Vendoring keeps the ui.web
bundle build reproducible without a network fetch. Update them together with the
Blood toolchain pin.
