# Solve tab workspace (QT-060)

The Solve tab is a centered minimalist column, capped at 760px,
holding the math input bar, action chips, and one result card. The
same draw and update functions back the Linux desktop window and
the ui.web browser surface.

## Layout

- Column width is `min(content width, 760)` from
  `ui/solve.blood` (`column_width`), centered by the shell root
  column. Narrow frames use the full padded width.
- Action chips: `Auto`, `Simplify`, `Factor`, `Expand`, `Solve`.
  Auto lets the QT-059 router detect intent (equation, system,
  inequality, or simplify); the rest pin one router operation.
- Primary trigger is the **Solve now** button or Enter in the
  input bar. After a submission, **New problem** clears input and
  result back to the empty state.

## Empty and solved states

Before the first submission the tab shows a calm empty state with
four starter examples, each one click from a solved result:

- `x^2 - 5x + 6 = 0`
- `factor(x^3 - 8)` (pins the Factor chip; function-style calls
  such as `simplify(...)` unwrap the same way)
- `2x + y = 5, x - y = 1`
- `x^2 - 4 < 0`

A successful run replaces the typeset preview with an Answer card:
the router answer rendered through the QT-013 custom typesetter,
the submitted input, and a meta line naming the operation that ran
and whether explanation steps were recorded for QT-061. A failed
run shows a calm error card with the router message in plain
English; parse errors keep the engine message.

## Checks

- `ui/solve_tests.blood`: action and example tables, column cap,
  wrapper unwrapping, router runs for all four starters, model
  submit/clear/example messages, and surface interaction tests
  that click a starter example, click **Solve now**, and press
  Enter, asserting the rendered result state each time.
- `scripts/solve_golden.py`: empty and solved SVG goldens in light
  and dark (`ui/goldens/solve-*.svg`), painted with the design
  token hexes. Headless layout and palette snapshots, not raster
  screenshots of the GPU surface.
- Both run in `scripts/check-ui.sh` (I015), which is its own CI
  step since the I016 split.

## Edges

- The input bar is the shared shell field with live validation;
  the QT-012 keyboard-first math input bar is a separate ticket
  and swaps in behind the same `Msg.Input` route.
- Step-by-step rendering (QT-061) and exact/decimal plus copy
  controls (QT-062) build on the recorded outcome; this ticket
  only names the operation and step presence.
- Goldens are SVG layout snapshots; real GPU desktop rendering is
  verified by the desktop build in check-ui, headless exit 2
  without a display.
