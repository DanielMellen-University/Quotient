# Quotient math input bar

Keyboard-first math input (QT-012) shared by the Solve and Graph
tabs over one model field (`ui/lib.blood` `math_bar`, core rules in
`ui/input.blood`). The UI package depends on the workspace engine
package and calls the typed `quotient_engine.api` directly, with no
JSON or WASM boundary in the typing path.

## Live validation and preview

Every keystroke re-parses the field through `engine::api::parse`
(`analyze` in `ui/input.blood`) and refreshes the model analysis on
the same edit:

- Valid input shows a formatted preview from `engine::api::format`,
  with math glyphs in the preview text: `x^2 + 3x` previews as
  `x^2 + 3 * x`, `sin(x)/x` as `sin(x) / x`, and whole-word `pi`
  and `sqrt` plus `<=` / `>=` render as π, √, ≤, and ≥.
  Restrictions and multiple statements stay in the preview, for
  example `1/x {x >= 0}` previews as `1 / x {x ≥ 0}`.
- Invalid input keeps the exact `ParseError` byte span and message.
  The bar paints a danger-red underline under that span and shows
  the parser message as the inline hint with an Error chip. A
  zero-width span at the end of input underlines one cell so it
  stays visible.
- Empty input is its own state with a typing hint, never an error.
- A latency test pins live analysis of a typical expression inside
  the 25 ms per-keystroke budget.

## Editing rules

The field is a Blood `ui.TextField`, so arrow and word movement,
shift selection, clipboard copy/cut/paste, IME commits, and undo
come from the host editor. Quotient adds math rules on typed text
(`apply_edit` in `ui/input.blood`):

- Typing `(`, `[`, or `{` inserts the closing partner and leaves
  the caret inside, wrapping any selection.
- Typing a closer that is already next steps over it instead of
  doubling it, and Backspace inside an empty pair deletes both
  brackets.
- Typing `pi` replaces it with π, `sqrt` with √, and `<=` / `>=`
  with ≤ / ≥. The word forms only fire at a word boundary, so
  names like `pine` stay literal. The engine lexer reads every
  glyph back, so parsing and error spans stay exact in bytes.

## Tests and goldens

- `ui/input_tests.blood`: live parse and preview, exact error
  spans, glyphs, auto-close and wrap, symbol replacements, pair
  deletion, underline geometry, and the latency budget.
- `ui/math_input_tests.blood`: surface interaction tests that click
  the real field and type valid and invalid expressions, check
  auto-close and symbols, selection, clipboard and undo edits,
  browser arrow/selection edits, and focused, valid, and error
  frames.
- `scripts/math_input_golden.py` renders focused, valid, and error
  SVG goldens in light and dark from the design tokens, checked by
  `scripts/check-ui.sh`. These are headless layout and palette
  snapshots mirroring the bar, not raster GPU screenshots.

## Edges

- The underline x and width use the deterministic mono metric
  (0.55 em per grapheme cell at the field size) from the exact byte
  span; a host that shapes the mono face differently can shift the
  painted underline slightly, while the span and hint stay exact.
- The Linux desktop window is build-verified and run headless;
  a real desktop window on GPU hardware is unverified, as in
  QT-009 to QT-011. Fonts are system stacks (QT-010 edge).
