# ADR 0001: Try Blood's UI before the Flutter fallback

**Status:** Accepted. QT-009 measured GO on December 24, 2026; see
[docs/UI_SPIKE.md](../UI_SPIKE.md). The Flutter fallback stays dormant.

**Source:** The [approved design plan](../DESIGN.md) is a verbatim mirror of
[AgentBoard revision 1f352149f10d90b250c676b7e5c9414d77d327c4][source],
approved December 23, 2026. The source file's Git blob is
`a5ef615dacea63aa634fb8da35e29eb781575f6e`.

## Decision

Use Blood 0.0.21's `pkg/ui` and `ui.web` for the QT-009 prototype. The
browser is the primary target and Linux desktop is the bonus target. Keeping
the UI and engine in Blood allows direct engine calls during graph drawing;
the WebAssembly engine interface remains separate for headless tools and a
potential fallback. The UI toolkit is still pre-alpha, so the prototype
must earn the decision to build the full UI.

Record the measurements and the go/no-go decision in the planned
`docs/UI_SPIKE.md`:

| Check | Go threshold |
| --- | --- |
| Canvas pan and zoom | Chrome p95 at or below 16.6 ms, with smooth, anti-aliased curves |
| Glyph rendering | Crisp at 1x and 2x DPR, with legible stacked fractions and aligned superscripts |
| Math input | Keystroke-to-paint at or below 25 ms; selection, backspace and arrow navigation work |
| Initial browser bundle | At or below 4 MB gzipped |
| Accessibility | Keyboard focus traversal and screen-reader names on the tabs and input |
| Build | Reproducible `ui.web` build on GitHub Actions Ubuntu; verify or document Linux desktop |

Go means all thresholds pass. If a critical threshold fails and no clean fix
is available, record **NO-GO**, notify Daniel, and activate QT-014 through
QT-016. The fallback is **Flutter 3.50.4 web**, not a rewrite of
`engine/`. Flutter loads the same `wasm32-unknown-unknown` build and calls
`blood_alloc`, `blood_free`, `quotient_version`, `quotient_call`, and
`quotient_eval_batch` through typed `external` extension types in
`dart:js_interop`, not dynamic method calls.

No toolkit installation, Flutter scaffold, or go/no-go result is part of
QT-002. The full acceptance details stay in section 4 of the design plan.

[source]: https://github.com/DanielMellen-University/AgentBoard/blob/1f352149f10d90b250c676b7e5c9414d77d327c4/plans/QUOTIENT.md
