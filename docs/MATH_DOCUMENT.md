# Structured math document

The v2 editor edits a structured math tree instead of a flat string. The tree
is the source of truth, and engine source, plain text, and LaTeX are derived
from it. The contract is in [V2_ARCHITECTURE.md](V2_ARCHITECTURE.md), section 19.

## Modules

| File | Contents |
|---|---|
| `ui/web/app/math-doc.js` | Node constructors, slot access, cursor paths, `validateDocument` |
| `ui/web/app/math-edit.js` | Insert, delete, caret movement, selection, wrapping |
| `ui/web/app/math-serialize.js` | `toEngineSource`, `toPlainText`, `toLatex`, `toTree` |
| `ui/web/app/math-linear.js` | `fromLinearInput` |
| `ui/web/app/math-templates.js` | Keyboard templates and `insertTemplateByName` |

## Nodes and slots

Every slot holds a row. A row is empty only when it holds one placeholder.

| Node | Slots |
|---|---|
| `row` | Ordered children |
| `token` | None, with kind `number`, `identifier`, `operator`, or `symbol` |
| `placeholder` | None |
| `frac` | `numerator`, `denominator` |
| `sup`, `sub`, `subsup` | `base`, `upper`, `lower` |
| `sqrt`, `nthroot` | `radicand`, `index` |
| `logbase` | `base`, `argument` |
| `paren`, `bracket`, `abs`, `floor`, `ceil` | `body` |
| `bigop` (`integral`, `sum`, `product`, `limit`) | `body`, optional `lower`, `upper`, `variable` |
| `derivative` (`derivative`, `partial`) | `body`, optional `variable`, `order` |
| `piecewise` | `value:i`, `condition:i`, optional `otherwise` |
| `matrix` | `cell:r:c` |

A cursor path is a list of `{ index, slot }` steps from the root row to the
row that holds the caret. The caret offset is a gap between children.

## Editing

- `insertToken` and `insertNode` insert at the caret and replace a selection.
- `insertTemplate` inserts a structure and moves the caret into its first
  empty slot. With `baseSlot`, content before the caret moves into the base.
- `deleteBackward` and `deleteForward` remove tokens, enter a filled
  structure, and remove an empty structure.
- `moveLeft` and `moveRight` step through slots in reading order.
  `moveUp` and `moveDown` move between fraction, script, matrix, and
  piecewise slots.
- `setSelection`, `selectAll`, `deleteSelection`, and `wrapSelection`
  handle ranges. Wrapping puts the selection into a fraction numerator,
  radicand, base, or delimiter body.

## Serialization

`toEngineSource(doc)` returns `{ ok, source, incomplete, emptySlots }`.
When any slot is empty, `incomplete` is true, `source` is empty, and
`emptySlots` lists the slot paths, which the router reports as
`INCOMPLETE_INPUT`.

Engine spellings used for structures:

| Structure | Engine source |
|---|---|
| Fraction | `(a)/(b)` |
| Square root, nth root | `sqrt(x)`, `nthroot(n, x)` |
| Log base | `log(x, b)` |
| Absolute value, floor, ceiling | `abs(x)`, `floor(x)`, `ceil(x)` |
| Brackets | `(x)` |
| Subscript | `x_1` |
| Matrix | `[[1, 2], [3, 4]]` |
| Piecewise | `piecewise(v1, c1, v2, c2, otherwise)` |
| Integral | `int(f, x)`, `int(f, x, a, b)` |
| Sum, product | `sum(f, k, a, b)`, `product(f, k, a, b)` |
| Limit | `limit(f, x, a)` |
| Derivative, partial | `diff(f, x, n)`, `partial(f, x)` |

`fromLinearInput(text)` parses existing linear input with the engine grammar
and returns `{ ok, doc, error }`. `toLatex` writes `\square` for empty slots.

## Tests

`node --test tests/math-doc.test.mjs` runs the unit tests, and
`scripts/check-ui.sh` runs them in CI. When `quotient_core.wasm` is
available, the tests also check round trips and filled keyboard templates
against the core pack parser.

## WYSIWYG rendering (QT-134)

| File | Contents |
|---|---|
| `ui/web/app/math-render.js` | `renderMath(doc, caret)` turns a document into typeset HTML |
| `ui/web/app/math-typing.js` | `documentFromTyping` and `documentFromTypingAt` for linear typing |
| `ui/web/app/math-editor.js` | `attachMathEditor` draws the typeset view over a native input |

The Solve input and every Graph rail row keep their native `<input>`
element, so `input.value`, the `Math input` labels, focus, and Enter behave
as before. The input text is transparent and the typeset view sits under it.
Programmatic writes to `input.value` redraw the view through a wrapped
setter.

`renderMath` draws fractions with the bar on the math axis, scripts,
square and nth roots with an SVG radical that stretches to the radicand
height, stretchy delimiters, bracketed matrices, piecewise cases, big
operators, limits, derivatives, and a dashed box for every empty slot. All
sizes are in em, so the editor scales with the field font size.

`documentFromTyping` accepts half typed text: `x^` shows an empty
exponent, `2/` shows an empty denominator, and `sqrt(` shows an empty
radicand. It also turns `pi`, `<=`, `>=`, and `!=` into their symbols.
Each parsed node records its source span, and `documentFromTypingAt`
uses those spans to put the caret in the matching slot.

Tests: `node --test ui/web/app/tests/math-editor.test.mjs` and
`node scripts/check-math-editor-e2e.mjs`, which compares
`ui/web/e2e/goldens/math-editor-light.png` and `math-editor-dark.png`.
Pass `--update-goldens` to rewrite them.
