# Quotient app shell

Top-level minimalist shell (QT-011) over Blood `pkg/ui`: the same
`draw` and `on` in `ui/lib.blood` back the Linux desktop window
(`ui.App<Msg>` through `quotient_ui.main`) and the browser surface
(`ui.web.Surface<Msg>` in `ui/web_frame.blood`).

The production browser build uses the HTML and Canvas 2D app in
`ui/web/app`, which calls the same Blood modules through
`ui/web_bridge.blood`. The rest of this note describes the Blood shell
used by the desktop build and the `ui.web` surface exports.

## Top bar

- Quotient wordmark on the left, in the design system title size.
- Centered minimalist `Solve | Graph` segmented control
  (`q_segmented_tab`, pill variant) between spacers on desktop.
- Theme toggle (`Dark mode: on/off`, a switch for screen readers)
  and a `Settings` trigger on the right. Settings opens a panel
  card with the appearance state, the tab shortcuts, and a close
  action; it holds no state of its own.

## Tabs and state

Clicking the segmented control or pressing `Alt+1` (Solve) and
`Alt+2` (Graph) switches tabs. Plain digits never switch, so typing
in the expression field is safe. One shared model holds the typed
expression, graph viewport, theme, and settings flag, and a tab
pick changes only the tab: switching back and forth loses neither
the expression nor the graph pan and zoom position. Interaction
tests in `ui/shell_tests.blood` click the real controls on the
`ui.web` surface and send Alt digit key events through it.

The browser host delivers those chords too: `ui/web/host/host.js`
forwards Alt+1 and Alt+2, including from the focused math input and
from page focus, as key events with Alt modifier bit 4. Held-key
repeats, and Alt combined with Ctrl, Meta, or Shift, are not
forwarded. The digit is read from the physical key code, so macOS
Option+1 still maps to Solve.

## Responsive layout

`ui/shell.blood` is the pure layout module. Below the 720 point
breakpoint the shell is narrow: 16 point padding, wordmark and
actions on one row, the segmented control centered below, a short
graph label, and the graph canvas at the full padded width. At
desktop widths padding is 24, content caps at 1120 points and
centers, and the desktop window opens at 1280x800. The reference
frames are desktop 1280x800 and narrow 430x900; surface tests step
both sizes in light and dark for both tabs, and the graph canvas
and zoom math use the layout graph size for the live viewport.

## Goldens

`scripts/shell_golden.py` renders `ui/goldens/shell-desktop-light.svg`,
`shell-desktop-dark.svg`, `shell-narrow-light.svg`, and
`shell-narrow-dark.svg` from the design tokens, checked by
`scripts/check-ui.sh`, which fetches the pinned Blood UI packages
itself (I016). These are headless layout and palette
snapshots mirroring the shell, not raster screenshots of the GPU
surface; the Blood surface tests pin the live frame structure
(controls, names, quads) at the same sizes and themes.

## Edges

- The Linux desktop window is build-verified and run headless
  (exit 2 without wgpu-native and a display); a real desktop window
  on GPU hardware is unverified here, as in QT-009 and QT-010.
- Kit-internal fills follow the Blood palette until `ui.kit`
  accepts a custom theme (QT-010 edge, unchanged).
- Fonts are system stacks naming Inter, STIX Two Math, and
  JetBrains Mono first; no bundled subsets (QT-010 edge).
