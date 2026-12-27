# Math Typesetter v1 (QT-013)

`quotient_ui.typeset` is Quotient's GPU math layout renderer over Blood `pkg/ui`
text measurement and draw primitives (`paint_rect` and `paint_text`).

## Architecture

- **Direct AST layout:** `typeset_expr` lays out `quotient_engine.ast.Expr`
  trees recursively into baseline-relative boxes with `MathMetrics`
  (`width`, `ascent`, `descent`). `typeset_source` parses expression strings
  through `quotient_engine.parser.parse` with Unicode plus-minus (`±`) support.
- **Box constructs:**
  - Stacked fractions (`Div` and non-integer `Rational`) centered on the math
    axis with crisp device-pixel-snapped vinculum bars and recursive script scaling.
  - Raised superscripts (`Pow`), lowered subscripts (`x_1`, `a_n`, `sub(a, n+1)`),
    and combined sub-superscripts (`x_1^2`).
  - Drawn square and nth root radicals (`sqrt`, `cbrt`, `root(n, x)`, `nthroot(n, x)`)
    with hook, downstroke, slanted upstroke, horizontal overbar, and optional index.
  - Height-scaling parentheses, square brackets (for matrices), and vertical bars
    (`abs`) that switch from single glyphs to curved strokes for tall children.
  - Tall scaling S-curve integral signs centered on the math axis with slanted
    lower/upper bound placement (`int_0^pi sin(x) dx`) and indefinite forms.
  - Leibniz derivative fractions (`d/dx`, higher-order `d^n/dx^n`, and partial
    `∂/∂x`) aligned on the math axis with height-scaling operand parentheses.
  - Display limits (`lim_{x->0} sin(x)/x`) with centered underscripts and
    directional `+`/`-` side superscripts.
  - Geometric capital sigma sums (`sum_{i=1}^n i^2`) with stacked lower and
    upper bounds centered on the math axis.
  - Auto-aligned bracketed matrices where columns center by max cell width and
    rows share max ascent/descent baselines.
- **STIX Two Math styling metadata:**
  - Uses `quotient_ui.design.FONT_MATH` (`STIX Two Math`) and resolves ink
    colors from the QT-010 light and dark theme tokens.
  - Distinguishes italic variables and user functions (`x`, `b`, `f`) from
    upright named functions (`sin`, `cos`, `ln`, `log`, `exp`), digits,
    operators, and delimiters.
  - Applies TeX-proportioned thin, medium (binary operator), and thick
    (relation) spacing around operators.
- **Rendering and snapshots:**
  - `paint_result` and `render_view` emit `DrawCmd.Rule`, `DrawCmd.Stroke`, and
    `DrawCmd.Text` directly into Blood `ui.View<Msg>`.
  - `to_svg` serializes any `TypesetResult` to a deterministic SVG snapshot at
    1x or 2x scale. Checked-in SVG goldens live in `ui/goldens/typeset-*.svg`
    and are verified by `scripts/typeset_golden.py --check`.

## Verification

Run the UI suite, I015 direct typesetter test gate, SVG golden checks, and
`ui.web` WASM bundle budget check from the repository root:

```sh
bash scripts/check-ui.sh
```
