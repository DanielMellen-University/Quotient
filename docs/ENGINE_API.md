# Engine API and WASM boundary

Quotient exposes the math engine at two levels:

1. A typed Blood module, `quotient_engine.api`, that the Blood UI calls
   directly with no JSON overhead.
2. A versioned JSON contract over a small WASM (and native cdylib) ABI for
   tests, a future CLI, and the Flutter fallback if the UI spike is a no-go.

The wire operations here parse, format, classify, and sample parametric curves.
Call names in parsed input are kept as data, never executed.

## Typed Blood API

```blood
quotient_engine.api.version() -> str
quotient_engine.api.protocol_version() -> u32
quotient_engine.api.parse(source: str)
    -> Result<quotient_engine.parser.Parsed, quotient_engine.parser.ParseError>
quotient_engine.api.format(expr: quotient_engine.ast.Expr, style: FormatStyle)
    -> Result<str, quotient_engine.ast.ExprError>
quotient_engine.api.classify(source: str)
    -> Result<quotient_engine.classifier.Classification, quotient_engine.classifier.ClassifyError>
quotient_engine.api.plot_parametric(source: str, bindings: Map<str, f64>, options: parametric.Options)
    -> ParametricPlot fails { ParametricError }
quotient_engine.api.simplify_source(source: str)
    -> SimplifiedInput fails { SimplifyInputError }
quotient_engine.simplifier.simplify(tree: quotient_engine.ast.Expr)
    -> Simplified fails { SimplifyError }
```

`version()` is the engine identity (`1.0.0`). `protocol_version()` is the
JSON wire version described below (currently `1`). They change independently.

### Exact scalar simplification

The typed simplifier accepts one real scalar expression and returns the rewritten
AST, a `StepLog`, and a list of expressions that must remain **defined and
nonzero**. The source wrapper also returns the original domain restrictions.
Apply both sets to the result. For example, `x^5 / x^2` becomes `x^3` only where
`x` is nonzero; the rewrite does not fill the hole at zero. Similarly, `x^0`
becomes `1` with the original nonzero-base condition. Numeric `0^0`, zero to a
negative exact rational power, and division by an exact zero return typed errors
when reached by the scalar rewrites.

The supported rules include neutral elements, signed exact rational arithmetic,
collection of matching monomials, and positive-integer multiplication,
nesting, and cancellation of variable powers. Opaque function names remain
data, and the simplifier does not discard a factor merely because it is
multiplied by zero when that factor may be undefined. It does not distribute
products, solve equations, operate on matrices, or approximate exact values.

Steps show before/after text and LaTeX for the entire expression. If only the
tree layout changed and its displays are identical, no redundant visible step
is emitted. A fixed rewrite budget (96), a 128-operand bound per container,
4,096-bit exact components, bounded powers, domain conditions, and existing
AST and StepLog limits prevent unbounded growth. Exhausting a limit gives a
typed failure, not a partially simplified answer.

This is a typed engine API, not a new `quotient_call` operation. The temporary
compiled WASM fixture exercises the same implementation on that target without
changing the production export or request envelope.

### Parametric curves

`plot_parametric(source, bindings, options)` parses one ordered pair
`(x(t), y(t))` and samples it over the parameter range in `options`.
`parametric.Options.default()` covers `[0, 2*pi]`. Slider bindings supply
values for names other than the parameter `t`; `t`, `pi`, `e` and `tau`
cannot be slider names. The result holds `segments` of `(x, y)` points,
`point_count`, and the range that was sampled. A pair with domain clauses,
a single expression, or a system is a shape error.

The sampler starts from an even parameter grid and splits an interval when
the chords on either side of its midpoint turn by more than
`angle_tolerance` radians or the midpoint strays from its chord by more
than `deviation_tolerance` of the chord length. Samples with a NaN or
infinite coordinate end the current segment. A finite sample that stands
in for infinity, such as `tan(pi/2)`, is dropped and splits the segment
when it lies more than 1e9 typical radii from the curve's median center.
Point, evaluation and depth limits bound the work.

### Points of interest

`poi(curves, bindings, options)` takes active explicit curves, each with a
caller id and a source row, and returns the points of interest inside the
viewport. `intersections(curves, bindings, options)` returns only the
pairwise intersections. A curve is a bare `f(x)`, `y = f(x)`, `f(x) = y`,
or a vertical line `x = c`.

Each point has a `kind` (`root`, `y-intercept`, `minimum`, `maximum`, or
`intersection`), coordinates `x` and `y`, and `expr_ids`. Roots,
intercepts, and extrema carry the id of their curve. Intersections carry
the ids of the two curves, in input order.

Zeros come from sign changes on a 512 interval grid, refined with Brent's
method and a bisection fallback, plus local minima of the absolute value
to catch even-multiplicity tangencies. Candidates at poles, jumps, and
undefined points are dropped, and runs where two curves overlap are not
reported as points. Extrema come from sign changes of the central
difference derivative, refined with golden-section search; inflection
points are ignored.

## JSON contract, version 1

A request is one JSON object with exactly three keys, each appearing once:

```json
{ "v": 1, "op": "parse", "input": "2x^2 + 1/3" }
```

- `v` is the integer protocol version. Only `1` is supported.
- `op` is one of `version`, `parse`, `format`, `classify`, `record_steps`, `matrix`,
  `plot_implicit`, `plot_inequality`, `plot_parametric`, `plot_polar`, or
  `find_extrema`.
- `input` is a string. It must be empty for `version`. For `parse`,
  `format`, and `classify` it is math source text, subject to the parser limits
  (8192 bytes, 1024 tokens, bounded depth).

Unknown, duplicate, or missing keys are rejected, as are wrong value types,
trailing content after the object, unescaped control characters, invalid
string escapes, lone UTF-16 surrogates in `\u` escapes, and invalid UTF-8.
Requests larger than 32,768 bytes are rejected before parsing.

Every response is one JSON object with the same shape:

```json
{ "v": 1, "ok": true, "result": { }, "steps": [], "error": null }
```

`steps` is empty for operations without a recorded explanation. On failure
`steps` is empty, `ok` is `false`, `result` is `null`,
and `error` is an object:

```json
{
  "v": 1,
  "ok": false,
  "result": null,
  "steps": [],
  "error": { "code": "INVALID_JSON", "kind": "", "message": "...", "start": 0, "end": 0 }
}
```

`start` and `end` are UTF-8 byte offsets into the math input for
`PARSE_ERROR`, and `0` for every other code. `kind` names the parser error
kind for `PARSE_ERROR` (for example `UnexpectedToken` or
`UnclosedDelimiter`) and is empty for every other code. Error codes:

| Code | Meaning |
| --- | --- |
| `INVALID_JSON` | The request is not syntactically valid JSON. |
| `INVALID_REQUEST` | Valid JSON, but not a valid version 1 envelope. |
| `UNSUPPORTED_VERSION` | `v` is an integer other than `1`. |
| `UNKNOWN_OP` | `op` is not one of the supported operations. |
| `REQUEST_TOO_LARGE` | The request exceeds 32,768 bytes. |
| `PARSE_ERROR` | The math input did not parse; see `start` and `end`. |
| `CLASSIFY_ERROR` | A graph row is not scalar, or classification exceeds structural limits. |
| `FORMAT_ERROR` | A parsed expression could not be rendered within limits. |
| `MULTIPLE_STATEMENTS` | `format` received more than one statement. |
| `INVALID_STEPS` | An unsupported rule or action, invalid group order, or non-single-statement step endpoint. |
| `STEP_LIMIT` | Step input or recorded display data exceeds its bounds. |
| `OUTPUT_LIMIT` | The response would exceed 262,144 bytes. |
| `POLAR_ERROR` | `plot_polar` received a row that is not a polar radius. |
| `EVALUATION_ERROR` | `plot_polar` could not evaluate the radius, for example an unbound slider. |

Malformed JSON and math syntax errors return an error envelope. They never
trap the WASM module.

### Operations

`version` returns the engine identity and protocol version:

```json
{ "engine": "1.0.0", "protocol": 1 }
```

`parse` accepts one or more statements and returns their count plus the plain
text and LaTeX rendering of each statement expression, joined with `; `.
Statement restrictions are retained by the typed API but are not rendered in
version 1.

```json
{ "statements": 1, "text": "2 * x^2 + 1 / 3", "latex": "2 x^{2} + \\frac{1}{3}" }
```

`format` accepts exactly one statement and returns only its renderings:

```json
{ "text": "(x + 1) / 2", "latex": "\\frac{x + 1}{2}" }
```

`classify` accepts exactly one graph row, including a parenthesized coordinate pair.
The typed variant returns the same information without JSON. Values are not evaluated.

```json
{ "v": 1, "op": "classify", "input": "y = a*x^2 + b" }
```

```json
{ "kind": "explicit", "dependentVar": "y", "independentVar": "x", "freeParams": ["a", "b"] }
```

| Kind | Example | Dependent | Independent |
| --- | --- | --- | --- |
| `explicit` | `y = a*x^2 + b` or bare `sin(x)` | Isolated axis, `y` for a bare expression of `x` | Other Cartesian axis |
| `implicit` | `x^2 + y^2 = r^2` | `null` | `null` |
| `parametric` | `(cos(t), a*sin(t))` | `null` (two coordinates) | `t` |
| `polar` | `r = a*cos(theta)` | `r` | `theta` |
| `inequality` | `y < 2x` or `x^2 + y^2 <= 4` | Isolated axis, or `null` | Other axis, or `null` |
| `constant` | `pi + 2` or `a + b` without a Cartesian coordinate | `null` | `null` |
| `slider_def` | `a = -2.5` | Defined slider name | `null` |

A slider definition has a nonreserved identifier on the left and a signed
numeric literal on the right. The defined name does not appear in
`freeParams`. An isolated radius is polar only when the other side does
not use Cartesian coordinates or depend on the radius itself.
Names are unique and ordered by first appearance: the body first, then any
trailing domain restrictions. Role-specific coordinates, built-in constants,
and function names are excluded. Unknown call names are never evaluated.
Matrices and nested relations are not graphable scalar values.

### `plot_parametric`

`input` is either the pair source as a string, sampled over the default
`[0, 2*pi]`, or an object. The object requires `expression`. Optional
`bindings` is an object of at most 64 slider names and finite values.
Optional `tMin` and `tMax` default to `0` and `2*pi` and must be finite
with `tMin < tMax`. In degrees the default `tMax` is `360`. Optional `angleMode` is `rad` or `deg`. See
[angle modes](ANGLE_MODES.md) for the operations that accept object input.

```json
{
  "v": 1,
  "op": "plot_parametric",
  "input": {
    "expression": "(a*cos(t), sin(t))",
    "bindings": { "a": 2 },
    "tMin": 0,
    "tMax": 6.283185307179586
  }
}
```

The result is `{ "segments": [ [[x, y], ...], ... ], "pointCount": n,
"tMin": lo, "tMax": hi }`. Segments stay separate at undefined gaps and
asymptotes.

| Code | Meaning |
| --- | --- |
| `PLOT_EXPRESSION_SHAPE` | The source is not one ordered pair, or it has domain clauses. |
| `PLOT_BINDING_ERROR` | A slider name or value is invalid. |
| `PLOT_RANGE_ERROR` | The parameter range is not finite and strictly increasing. |
| `PLOT_EVALUATION_ERROR` | A coordinate cannot be evaluated, for example an unbound slider. |

### `poi`

`input` is an object. It requires `expressions`, an array of at most 32
objects `{ "id": ..., "expression": ... }` with nonempty unique ids.
Optional `bindings` is an object of at most 64 slider names and finite
values. Optional `xMin`, `xMax`, `yMin`, and `yMax` default to `-10` and
`10`. Optional `angleMode` is `rad` or `deg`.

```json
{
  "v": 1,
  "op": "poi",
  "input": {
    "expressions": [
      { "id": "p", "expression": "x^2" },
      { "id": "l", "expression": "x + 2" }
    ],
    "xMin": -5,
    "xMax": 5,
    "yMin": -5,
    "yMax": 5
  }
}
```

The result is `{ "points": [ { "kind": ..., "x": ..., "y": ...,
"exprIds": [...] }, ... ] }`.

| Code | Meaning |
| --- | --- |
| `INVALID_REQUEST` | The input is not an object, a key is missing or unknown, or curve ids are empty or repeated. |
| `POI_EXPRESSION_SHAPE` | A curve is not explicit in x or a vertical line. |
| `POI_RANGE_ERROR` | Viewport bounds are not finite and strictly increasing. |
| `POI_BINDING_ERROR` | A slider name or value is invalid. |
| `POI_EVALUATION_ERROR` | A curve cannot be evaluated, for example an unbound slider. |

### Angle modes

Numerical evaluation, batch evaluation, plotting, and curve analysis use radians
unless the request selects degrees. See [angle modes](ANGLE_MODES.md) for the
version 1 and version 2 request fields and for the browser's symbolic policy.
The core pack and the standalone engine also provide the numerical operations
`evaluate` and `eval_batch` documented there.

## WASM ABI

Build the standalone module with no host imports:

```sh
cd engine
blood build quotient_engine --target wasm32-unknown-unknown \
  --emit cdylib --opt z -o quotient_engine.wasm
```

Exports used by hosts:

| Export | Signature | Meaning |
| --- | --- | --- |
| `memory` | memory | The module linear memory. |
| `blood_alloc` | `(len: u32, align: u32) -> u32` | Allocate `len` bytes; `0` on failure. |
| `blood_free` | `(ptr: u32, len: u32) -> ()` | Free a buffer from `blood_alloc` or `quotient_call`. |
| `quotient_version` | `() -> u32` | JSON protocol version, currently `1`. |
| `quotient_call` | `(ptr: u32, len: u32) -> u64` | Run one JSON request. |

`quotient_call` returns the response location packed into a `u64`:
`(response_ptr << 32) | response_len`. In JavaScript the return value is a
`BigInt`; convert each half with `Number()`. A return of `0` means the
response could not be allocated.

Ownership rules:

- The host allocates the request buffer with `blood_alloc(len, 1)`, writes
  the UTF-8 JSON bytes, and frees it with `blood_free(ptr, len)` after the
  call.
- The response buffer is owned by the host after the call and must be freed
  exactly once with `blood_free(response_ptr, response_len)`.
- Pointers are only valid until the matching `blood_free`. Rebuild any
  `Uint8Array` view over `memory.buffer` after a call, because allocation may
  grow memory and detach the old buffer.
- Passing a null pointer with a nonzero length, or a length beyond the
  allocated buffer, is host misuse and may trap. Every well-formed buffer
  containing malformed JSON returns an error envelope instead.

The packed return value is a wasm32 shape. The native Linux cdylib also
exports `quotient_version`, but native hosts should use the typed Blood API
rather than `quotient_call`; a small C shim (`engine/blood_alloc_shim.c`)
provides the allocation names the native link needs, because the Blood
runtime only exports them on wasm32.

The standalone module must stay at or below the raw and gzipped ceilings
in the `standalone` entry of [packs/budgets.json](../packs/budgets.json). `scripts/check-engine-api-wasm.mjs` and
`scripts/check-wasm-memory-audit.mjs` enforce both raw and gzipped budgets,
exercise the allocation, call, and free cycle end to end, and verify zero
WASM linear memory growth across 10,000 `quotient_call` iterations. CI runs
both checks through `scripts/check-engine.sh`.

The [engine test harness](../engine/tests/README.md) describes how to add
versioned goldens and run the shared native and WASM parser corpus locally.

### Viewport roots

`find_roots` locates the x-intercepts of an explicit curve and its
y-intercept inside the viewport x range. The input is the curve text, read
over `[-10, 10]`, or an object with the same keys as `plot_implicit`:
`expression`, `xMin`, `xMax`, `bindings`, `angleMode`, and `columns` or
`resolution` for the sample count (default 256, between 8 and 4096).

A bare expression is read as `f(x)`. `y = f(x)` and `f(x) = y` use the
other side, and any other equation `LHS = RHS` uses `LHS - RHS`.

The curve is sampled on an even grid. Each sign change is refined with
Brent's method, falling back to bisection, until the bracket is at most
`1e-9` wide. A bracket whose refined value is not close to zero, such as a
sign change across a pole of `1/x` or `tan(x)`, is dropped. Local minima of
`|f(x)|` are refined with a golden-section search to catch tangent roots of
even multiplicity such as `x^2 = 0`. Roots closer than the viewport epsilon,
`(xMax - xMin) * 1e-7` but at least `1e-9`, are merged.

```json
{ "v": 1, "op": "find_roots", "input": "x^2 - 4" }
```

```json
{ "roots": [[-2, 0], [2, 0]], "yIntercept": [0, -4] }
```

`yIntercept` is `null` when `0` lies outside `[xMin, xMax]` or `f(0)` is not
finite. Roots are sorted left to right. Errors use `PARSE_ERROR`,
`ROOT_EXPRESSION_SHAPE`, `ROOT_BINDING_ERROR`, `ROOT_VIEWPORT_ERROR`,
`ROOT_OPTIONS_ERROR`, and `ROOT_EVALUATION_ERROR`.

The typed API exposes the same search without JSON:

```blood
quotient_engine.api.find_roots(source: str, bindings: Map<str, f64>, options: quotient_engine.roots.Options)
    -> quotient_engine.roots.Roots fails { quotient_engine.roots.RootError }
quotient_engine.api.find_roots_expression(move expr: quotient_engine.ast.Expr, bindings: Map<str, f64>, options: quotient_engine.roots.Options)
    -> quotient_engine.roots.Roots fails { quotient_engine.roots.RootError }
```

## Recorded solver explanations

Typed solvers can create `quotient_engine.steps.StepLog.new()`, append a
transition with `push`, and use paired `begin_group` and `end_group` calls
for nested explanations. `snapshot_expr` renders both plain text and LaTeX
from a checked AST. A solver that already has both renderings may use
`snapshot` instead. `finish` returns typed `Step` records, and `to_json`
returns the same shape as the protocol's `steps` array. Both reject
unfinished groups. Each leaf or group uses a fixed, plain-English template
selected by its rule. Identical display pairs are omitted; if an unchanged
group has meaningful changes inside, those children remain in order.

`quotient_engine.api.record_steps` accepts typed `StepAction` values with
math-source endpoints and builds the same log. Its wire operation,
`record_steps`, takes a JSON **string** containing an array of action
tuples. Use `JSON.stringify(actions)` for `input`; the version 1 envelope
itself still has exactly three keys. The action forms are:

- `["push", rule, before, after]`: record one change.
- `["begin", rule, before]`: open a group.
- `["end", after]`: close the most recent group.

For example:

```js
const actions = [
  ["begin", "simplify", "1+1"],
  ["push", "evaluate", "1+1", "2"],
  ["end", "2"],
];
const request = { v: 1, op: "record_steps", input: JSON.stringify(actions) };
```

The response has `result: { step_count: 2 }` and a `steps` array with
the `simplify` parent and its `evaluate` child. Each item has
`rule`, `title`, `explanation`, `before_text`, `before_latex`,
`after_text`, `after_latex`, and `substeps`. A leaf has a
`substeps: []` array. This API records the supplied transformations; it
does not solve them or certify their algebraic correctness. Invalid math
uses `PARSE_ERROR`, with byte offsets relative to the offending endpoint.
A failed program never returns a partial explanation.

Supported rule IDs: `simplify`, `combine_like_terms`, `reduce_fraction`,
`distribute`, `factor`, `substitute`, `balance`, `evaluate`, `zero_power`,
`multiply_powers`, `power_of_power`, `extract_radical`, `combine_radicals`, `multiply_radicals`, `rationalize_radical`, `binomial_expansion`, and `power_of_product`, plus `factor_gcf`, `factor_difference_squares`,
`factor_square_trinomial`, `factor_rational_quadratic`, `factor_cubes`, `factor_grouping`, and
`factor_root_deflate`. A log allows up to 256 actions,
128 retained steps including groups, and 12
open groups; each display form can be at most 2,048 bytes, the combined
raw display data at most 24,576 bytes, and the inner step input at most
24,576 bytes. The outer protocol request and response bounds also apply.

### Exact radicals in the typed simplifier

The same typed `simplify_source` entry point reduces real integer radicals and
records each visible rewrite. It recognizes `sqrt(n)`, `cbrt(n)`, and
`root(n, k)` (radicand first). For example, square and cube roots reduce
`sqrt(72)` to `6 * sqrt(2)` and `cbrt(54)` to `3 * cbrt(2)`.
Matching terms and products stay exact. The engine converts `1/sqrt(2)`
to `sqrt(2)/2` and `1/(1 + sqrt(2))` to `sqrt(2) - 1`. The current AST
text formatter renders the latter sum as `sqrt(2) + -1`; both displays
denote the same exact value.

Extraction supports integer radicands from -1,000,000 to 1,000,000 and
integer degrees 2 through 16, with at most 32 visible root forms in a
simplification. Definite negative even roots, zero denominators, and
out-of-budget exact roots fail explicitly. Negative odd roots remain
real. Unknown signs, unsupported degrees with symbolic values,
unsupported fractional radicands, and products outside the bounded
radicand range are not replaced with decimals. Rationalization applies to
a single known square root, a two-term sum with one rational term and
one known square-root term, or a sum of two distinct known square-root
terms. For example, `1/(sqrt(2) + sqrt(3))` becomes `sqrt(3) - sqrt(2)`.
Symbolic radicands remain unchanged.
The production JSON operations and WASM exports are unchanged.


### Exact expression expansion (typed engine)

`engine::api::expand_source(source)` expands a single exact scalar expression.
In this operation only, an attached numeric coefficient and coordinate letter
before an additive group naming that letter at its outer level (for example `3x(x+1)`) imply
multiplication. The general parser and other function calls are unchanged.
It distributes scalar products, expands binomial powers of degrees 2 through
12, and uses the exact simplifier to collect like terms. If exact algebra
reveals an integer power, such as in `((x+y)^2)^2` or `(x+y)^(1+2)`, the
engine expands it in a later bounded pass. For example, the
expanded forms of `(x+2)(x-3)`, `(2x-1)^3`, and `3x(x^2-4x+5)` are
`x^2-x-6`, `8x^3-12x^2+6x-1`, and `3x^3-12x^2+15x`.
The AST's text formatter may render subtraction as addition of a negative.

Use `result.expression` and `result.steps` together with both
`original_restrictions` and `result.required_nonzero` on the input's domain.
Distribution does not open denominators or arbitrary calls; simplification
retains domain conditions if it removes a potential hole. Noninteger or
negative powers are not expanded. This is scalar algebra, not a numeric
fallback or an equation solver. The traversal limits working expressions to
512 nodes, projected sums to 24 terms, products to 24 factors, polynomial
degree to 64, and the total number of distribution and power rewrites to 32
across at most four exact normalization passes. Exact coefficient, accumulated
condition, and existing StepLog bounds also apply. A typed failure yields no partial
result. `ExpandInputError` distinguishes parse, statement and rewrite errors.

The production JSON operation list and exports are unchanged. The focused
WASM test compiles a temporary fixture for the typed API and checks that its
module has no host imports. Run it and the named native tests through
`bash scripts/check-engine.sh`, which is offline and engine-only;
UI checks run separately through `bash scripts/check-ui.sh`.


### Exact polynomial factoring (typed engine)

`quotient_engine.api.factor_source(source)` accepts one exact univariate
polynomial and returns its factored expression, a `StepLog`, an optional note,
and the original source restrictions. Keep those restrictions attached to the
answer. Constants and monomials do not gain artificial explanation steps.

The engine takes out signed rational coefficient content and any common
variable power. It then tries to factor a quadratic remainder over the
rationals. It distinguishes differences of squares, square trinomials, and
the general case using exact rational roots. An irreducible quadratic stays
unfactored and carries a note rather than an invented rewrite. Above degree two,
the engine recognizes signed sums and differences of monomial cubes and
four-term grouping. Otherwise, it tries reduced signed rational candidates
from the divisors of the primitive polynomial's constant and leading terms.
When a substitution is exactly zero, synthetic division produces the linear
factor and exact remainder polynomial. Every emitted rewrite is checked by
exactly recomposing the polynomial coefficients.

The typed result's `root_trials` array records the degree of the remaining
polynomial, tested `value`, and exact `remainder` in the order tried.
`explanation()` distinguishes a successful substitution from a nonzero remainder.
A failed trial is evidence, not an expression rewrite. A zero factor already
removed with the common variable power does not generate a fictitious trial.

The rational-root search handles degree at most 12 for the remaining
polynomial, primitive endpoint magnitudes at most 65,536, at most 2,048
numerator/denominator pairs per search, and at most 96 actual substitutions
across a request. On exhaustion or a search limit, the optional note explains
why the residual was left alone. No rational root is not proof against
higher-degree factors. This is not a general polynomial factorization engine.

Only exact polynomial shapes are accepted. Exponents must be nonnegative integer literals. Calls and symbolic denominators are refused.
Zero powers without a nonzero rational literal base are also
refused rather than having their domains silently widened. Input work and exact
coefficient sizes are bounded, along with the existing polynomial limits.
This typed feature adds no production JSON operation or WASM export.

## Polar sampling

`quotient_engine.api.plot_polar(source, options)` samples `r = f(theta)`
and returns Cartesian segments. The `plot_polar` operation takes a polar
row in `input` and uses the default options. See [POLAR_SAMPLER.md](POLAR_SAMPLER.md) for the request fields,
the result shape, and how segments break at asymptotes.
## Inequality regions

`quotient_engine.api.plot_inequality(source, options)` returns the boundary,
strictness, and fill direction or cell mask of one inequality row. The
`plot_inequality` operation takes a bare inequality row, or a JSON object
string, in `input`. See [INEQUALITY.md](INEQUALITY.md) for request fields,
the result shape, and error codes.

## Viewport extrema

`quotient_engine.api.find_extrema(source, options)` returns the local minima
and maxima of one explicit curve inside the viewport. The `find_extrema`
operation takes a bare curve, or a JSON object string, in `input`. See
[EXTREMA.md](EXTREMA.md) for the method, request fields, the result shape,
and error codes.

### Rational expressions and partial fractions (typed engine)

`quotient_engine.api.simplify_rational_source(source)` accepts one exact
rational expression in a single variable. It reads the expression as one
fraction of polynomials, cancels the monic polynomial GCD of the top and
bottom, and makes the denominator monic. Sums and differences are combined
over the product of their denominators before that reduction, which gives the
least common denominator once common factors cancel. For example,
`(x^2 - 1)/(x^2 - 2x + 1)` becomes `(x + 1)/(x - 1)`, and
`1/(x - 1) + 1/(x + 1)` becomes `2x/(x^2 - 1)`.

The result lists the rational values of the variable where an original
denominator is zero, including values removed by cancellation and values
inside nested denominators or negative powers. `required_nonzero` holds the
product of those original denominators, so callers can also state the
condition when some roots are irrational. `excluded_complete` is false only
when the rational-root search stops at a size limit.

`quotient_engine.api.partial_fractions_source(source)` reduces the fraction,
divides when the numerator degree is at least the denominator degree, and
splits the proper remainder over distinct or repeated linear factors by
solving for the unknown numerators exactly. Denominators with a factor that
has no rational root are refused with `UnsupportedFactor`.

Both results carry a `StepLog` and plain notes. A zero denominator anywhere
in the input is a `ZeroDenominator` error, and inputs that are not rational
functions of one variable are refused.

## Completing the square

The algebra pack accepts the complete_square operation. The input is a quadratic expression, or a quadratic equation whose sides are moved to the left. The result holds vertex, the vertex form a(x + h)^2 + k, and solutions, the roots found by completing the square. Fractional coefficients stay exact. A negative discriminant is written with i. The steps show the factored form, the completed square, the vertex form, and the solutions.

The same operation is available as algebra.complete_square on wire protocol v2. It is not part of the standalone engine dispatch.

## Arithmetic

The standalone engine and the algebra pack accept the arithmetic operation. The input is a numeric expression, or one named call. The result holds text, the exact answer, and the steps.

A numeric expression is evaluated one operation at a time in the order of operations: parentheses first, then exponents, then multiplication and division from the left, then addition and subtraction from the left. Mixed numbers such as 2 1/3 are rewritten as improper fractions first. Fractions with different denominators are rewritten over their least common denominator before they are added or subtracted. A fraction that is not in lowest terms is reduced at the end.

Named calls:

- to_mixed(x) writes x as a mixed number, and to_improper(x) writes a mixed number as an improper fraction.
- to_decimal(x) writes the decimal expansion, with a repeating block in parentheses. to_fraction(x) writes the exact fraction.
- round(x, places) rounds half away from zero to the given number of decimal places.
- ratio(a, b) simplifies a ratio, and compare_ratio(a, b, c, d) says whether a:b is less than, equal to, or greater than c:d.
- proportion(a, b, c) solves a/b = c/x for x.
- percent_of(p, w) and percent_part(p, w) compute p percent of w. percent_change(old, new) gives the percent change. percent_whole(part, p) finds the whole when part is p percent of it.
- simple_interest(principal, rate, time) gives the simple interest.
- compound_interest(principal, rate, n, time) gives the compound interest, and future_value(principal, rate, n, time) gives the amount, with n compoundings per year. present_value(amount, rate, n, time) gives the present value. The number of periods n * time must be a whole number.

Division by zero is reported as UNDEFINED. The same operation is available as algebra.arithmetic on wire protocol v2.

## Number theory

The standalone engine and the algebra pack accept the number_theory operation. The result holds text and the steps.

- factors(n) lists every divisor of n, including negative divisors, and reports the even, odd, positive, and negative divisors and the biggest divisor.
- factor(n) writes the prime factorization with exponents, splitting off one prime factor per step. Negative n starts with -1.
- gcd(a, b, ...) and lcm(a, b, ...) work on two or more integers. The gcd steps show the Euclidean algorithm.
- mod(a, n) gives the remainder from 0 to n - 1.
- modpow(a, e, n) gives a^e mod n. A negative exponent uses the modular inverse.
- inverse(a, n) gives the inverse of a modulo n, with Euclidean algorithm steps.
- congruence(a, b, n) solves a x = b (mod n) and lists every solution modulo n, or says no solution.
- base(x, to) converts a base 10 integer to another base, and base(x, from, to) converts between bases 2 to 36. x can be a fraction, and digits that are not valid for the base are rejected.

Zero is reported as UNDEFINED where the operation is not defined. The same operation is available as algebra.number_theory on wire protocol v2.

## Quadratic equations

`quotient_engine.api.solve_quadratic(source)` solves one equation of degree
two or less. The `solve_quadratic` operation takes the equation text in
`input`, for example `x^2 - 5x + 6 = 0`. A bare polynomial is read as equal
to zero. Both sides are expanded and moved to the left, so rearranged forms
such as `x^2 = 5x - 6` and products such as `(x - 1)(x + 3) = 5` work, and
fractional coefficients are kept exact.

When the discriminant is a perfect square the solver factors the quadratic
and uses the zero-product rule. Otherwise it applies the quadratic formula,
simplifies the square root, and reduces the fraction. A negative
discriminant gives two complex conjugate roots written with `i`. When the
leading coefficient is zero the equation is solved as linear, or reported as
true for every value or as having no solution.

The result object holds `variable`, `outcome` (`two_real`, `repeated`,
`two_complex`, `unique`, `all_values`, `no_solution`), `method`
(`factoring`, `quadratic_formula`, `linear`, `identity`, `contradiction`),
`coefficients` (`a`, `b`, `c`), `discriminant`, `original`, `standard`,
`factored` (empty unless the roots are rational), `solution`, `roots`
(each with `exact`, `latex`, `real`, `imag`), and `explanations`, the
plain-English steps.

Errors: `PARSE_ERROR` for malformed input, `INVALID_REQUEST` for an empty
input or more than one statement, `NOT_EQUATION` for a relation other than
`=` or a restriction, `AMBIGUOUS_VARIABLE` for more than one variable, and
`NOT_QUADRATIC` for degree above two or a non-polynomial equation.

## Higher-degree polynomial equations (typed engine)

`quotient_engine.api.solve_polynomial(source)` and
`quotient_engine.api.solve_polynomial_source(source)` solve one polynomial
equation of any degree in one unknown. A bare polynomial is read as equal to
zero, and both sides are expanded and moved to the left. The unknown is the
one free name in the equation, or `x` when there is none.

The solver picks a method from the standard form:

- A degree four equation with only even powers, such as `x^4 - 5x^2 + 4 = 0`,
  is biquadratic. The substitution `u = x^2` turns it into a quadratic in
  `u`, and each value of `u` gives two square roots. Positive values of `u`
  give real roots, negative values give imaginary roots, and zero gives a
  repeated root at zero. For example, `x^4 - 5x^2 + 4 = 0` gives
  `x = -2, x = -1, x = 1, x = 2`, `x^4 - 1 = 0` gives
  `x = -1, x = 1, x = -i, x = i`, and `x^4 + 5x^2 + 4 = 0` gives four
  imaginary roots.
- Otherwise the rational root theorem lists candidate rational roots. Each
  root found is divided out by synthetic division, including zero roots and
  repeated roots, until the remaining factor has degree two or less. The
  remaining linear or quadratic factor is solved exactly, so radical and
  complex roots of that factor stay exact. For example,
  `x^3 - 6x^2 + 11x - 6 = 0` gives `x = 1, x = 2, x = 3`.
- When no rational root is found and the remaining factor has degree three or
  more, the real roots are found numerically. The solver scans the Cauchy
  root bound for sign changes, refines each bracket with safeguarded
  bisection, and checks the zeros of the derivative for roots where the graph
  touches the axis. These roots are numeric approximations: `approximate` is
  true on the root, the solution text uses `≈`, and the steps say so. For
  example, `x^5 - x - 1 = 0` gives `x ≈ 1.16730398`. Only real roots are
  reported in this case.

The result is a `PolySolution`:

- `variable`, `degree`, `outcome` (`roots`, `all_values`, `no_solution`), and
  `method` (`deflation`, `biquadratic`, `numeric`, `direct`, `identity`,
  `contradiction`).
- `numeric` is true when any reported root is a numeric approximation.
- `original` text and `standard` text, and `rational_roots`, the rational
  roots divided out, in the order found.
- `roots`, sorted with real roots first, each with `exact`, `text`, `latex`,
  `real`, `imag`, `multiplicity`, and `approximate`.
- `solution_text`, such as `x = 1, x = 2, x = 3`, with `(multiplicity 2)`
  after a repeated root.
- `steps`, the plain-English steps, and `log`, the same steps as a `StepLog`.

Malformed input fails with `Parse`, input that is not one equation fails with
`Statement` or `NotEquation`, more than one variable fails with
`AmbiguousVariable`, and equations that are not polynomial, such as
`sin(x) = 0`, fail with `NotPolynomial`.

### Trigonometric simplification and expansion (typed engine)

`quotient_engine.api.simplify_trig_source(source)` simplifies one
trigonometric expression. A call of `sin`, `cos`, `tan`, `csc`, `sec`, or
`cot` whose angle is a rational multiple of `pi` by sixths or quarters is
replaced by its exact value, including negative angles and angles outside
`[0, 2*pi)` through periodicity. For example, `sin(pi/6)` becomes `1/2`,
`cos(pi/4)` becomes `sqrt(2)/2`, and `tan(pi/3)` becomes `sqrt(3)`. At a pole
such as `tan(pi/2)` the call fails with `Undefined { function, angle }`.
Angles that are not special stay as written.

The simplifier also applies parity (`sin(-x)` becomes `-sin(x)`, `cos(-x)`
becomes `cos(x)`, `tan(-x)` becomes `-tan(x)`), the Pythagorean identities
(`sin(x)^2 + cos(x)^2` becomes `1`, `1 - cos(x)^2` becomes `sin(x)^2`,
`1 - sin(x)^2` becomes `cos(x)^2`, `1 + tan(x)^2` becomes `sec(x)^2`), and
the quotient identities (`sin(x)/cos(x)` becomes `tan(x)`, `cos(x)/sin(x)`
becomes `cot(x)`). Double angles and sums are left as written.

`quotient_engine.api.expand_trig_source(source)` first expands double angles
(`sin(2*x)` becomes `2*sin(x)*cos(x)`, `cos(2*x)` becomes
`cos(x)^2 - sin(x)^2`, `tan(2*x)` becomes `2*tan(x)/(1 - tan(x)^2)`) and sums
or differences (`sin(a + b)`, `sin(a - b)`, `cos(a + b)`, `cos(a - b)`,
`tan(a + b)`, `tan(a - b)`), then applies the same simplification rules.

Both return a `TrigSourceResult`. Its `result.expression` is the rewritten
tree, `result.steps` lists one entry per rewrite with a rule name, a title, a
plain-English explanation, and the text and LaTeX before and after, and
`result.log` is the same sequence as a `StepLog`. `original_restrictions`
holds the domain restrictions written on the input statement.

### Symbolic differentiation (typed engine)

`quotient_engine.api.differentiate_source(source, variable)` parses one
expression and returns its first derivative with respect to `variable`.
`quotient_engine.api.differentiate(expr, variable)` does the same for an
expression that is already parsed. Any symbol other than `variable` is
treated as a constant, so `a*x^3 + b` differentiated with respect to `x`
gives `3 * a * x^2`, and `x^2 + t^2` differentiated with respect to `t`
gives `2 * t`.

The engine applies the constant, variable, constant multiple, power, sum,
product, and quotient rules. The power rule accepts integer, negative, and
rational exponents, and a symbolic exponent that does not depend on the
variable. A power whose base is not the variable itself, such as
`(x + 1)^3`, multiplies by the derivative of the base.

Function calls use the chain rule. When the input is the variable itself,
the function rule is one step. Otherwise the step is a `diff_chain` group
whose first sub-step differentiates the outer function with respect to its
input, followed by the sub-steps that differentiate the input. For example,
`d/dx(sin(x^2))` is `cos(x^2) * 2 * x`, and its chain rule group shows
`cos(x^2)` as the outer derivative and `2 * x` from the power rule on the
inner `x^2`.

The supported functions are:

- `sin`, `cos`, `tan`, `csc`, `sec`, and `cot`. For example,
  `d/dx(tan(x))` is `sec(x)^2` and `d/dx(cot(x))` is `-csc(x)^2`.
- `asin`, `acos`, `atan`, `acsc`, `asec`, and `acot`. The inverse cosecant
  and secant derivatives use `abs`, so `d/dx(asec(x))` is
  `1 / (abs(x) * sqrt(x^2 + -1))`.
- `exp`, `ln`, `log10`, and `sqrt`. The name `log` is treated as the
  natural logarithm, the same as `ln`. `d/dx(log10(x))` is
  `1 / (x * ln(10))`.
- A constant base raised to an exponent that depends on the variable, such
  as `2^x`, which gives `2^x * ln(2)`. The base `e` gives `e^x`, the base
  `1` gives `0`, and a numeric base that is zero or negative is refused
  with `Undefined`.
- A variable base raised to a variable exponent, such as `x^x`, which uses
  logarithmic differentiation and gives `x^x * ln(x) + x^x`.

Other functions, such as `sinh(x)` and `abs(x)`, and calls with more than
one argument are refused with `Unsupported`.

The result holds the simplified derivative as `expression`, `text`, and
`latex`, the derivative before simplification as `raw`, the conditions
attached to the input as `original_restrictions`, and a `StepLog`. Each
rule application is one step. Sum, product, and quotient steps are groups
whose sub-steps differentiate the terms, factors, top, and bottom. A final
`simplify` step leads to the simplified derivative. For example,
`d/dx(3x^4 - 2x + 7)` is `12 * x^3 + -2`, `d/dx(x^2 * (x + 1))` is
`3 * x^2 + 2 * x`, and `d/dx((x + 1)/(x - 1))` is `-2 / (x + -1)^2`.

The step rules are `diff_constant`, `diff_variable`,
`diff_constant_multiple`, `diff_power`, `diff_sum`, `diff_product`, and
`diff_quotient`, `diff_chain`, `diff_trig`, `diff_inverse_trig`, `diff_exp`,
`diff_log`, and `diff_sqrt`. Differentiation is available through the typed
API only.

### Higher-order derivatives and critical points (typed engine)

`quotient_engine.api.differentiate_nth_source(source, variable, order)` parses
one expression and differentiates it `order` times with respect to
`variable`. `quotient_engine.api.differentiate_nth(expr, variable, order)`
does the same for an expression that is already parsed. The order is a
signed integer. Order 0 returns the simplified expression, a negative order
is refused with `NegativeOrder`, and an order above 20 is refused with
`OrderTooLarge`.

The result holds the simplified derivative as `expression`, `text`, and
`latex`, the text of the expression at every order from 0 up to the
requested order in `order_texts`, plain-English `steps` with one step for
each derivative taken, the same steps as a `StepLog` in `log`, and the
conditions attached to the input as `original_restrictions`. For example,
the third derivative of `x^4 + sin(x)` is `24 * x + -cos(x)`, and its steps
name `d/dx`, `d^2/dx^2`, and `d^3/dx^3` in turn.

`quotient_engine.api.analyze_critical_points_source(source, variable)` and
`quotient_engine.api.analyze_critical_points(expr, variable)` analyze a
polynomial. The analysis computes the first and second derivatives, solves
the first derivative equal to zero with the linear, quadratic, or
polynomial solver depending on its degree, and keeps the real roots as
critical points. Each critical point is classified with the second
derivative test: a negative second derivative means `LocalMax` and a
positive one means `LocalMin`. When the second derivative is zero, the sign
of the first derivative on each side decides between `LocalMax`,
`LocalMin`, and `StationaryInflection`, the flat point of a curve such as
`x^3` at `x = 0`. The analysis then solves the second derivative equal to
zero and keeps a root as an inflection point only when the second
derivative changes sign across it.

For example, `x^3 - 3*x` has a local maximum at `x = -1`, a local minimum
at `x = 1`, and an inflection point at `x = 0`. `x^4` has a local minimum
at `x = 0` and no inflection point, because its second derivative
`12 * x^2` does not change sign there. Each critical point records `x_text`,
`x_value`, `y_text`, `y_value`, `kind`, `second_value`, and `test_name`.
Each inflection point records `x_text`, `x_value`, `y_text`, and `y_value`.
The result also holds the derivative texts, `every_point_critical` for a
constant function, and plain-English `steps` with the matching `log`.
Non-polynomial inputs are refused with `NotPolynomial`. Both features are
available through the typed API only.

### Trigonometric equations (typed engine)

`quotient_engine.api.solve_trig(source)` and
`quotient_engine.api.solve_trig_source(source)` solve one equation that is a
linear rearrangement of `sin(ax + b) = c`, `cos(ax + b) = c`, or
`tan(ax + b) = c`. Examples include `2*sin(x) - 1 = 0` and
`sqrt(2)*cos(x) = 1`. The unknown is `x` when it appears, otherwise the one
free name in the equation.

The result is a `TrigSolution`:

- `outcome` is `Solutions`, `NoRealSolution`, or `AllReal`.
- `principal` lists the solutions in `[0, 2*pi)` in increasing order, and
  `families` lists the general periodic solutions. Each angle has `text`,
  `latex`, and a `numeric` value.
- `principal_text` and `general_text` join those lists for display. Both read
  `No real solution` when sine or cosine would need a value outside
  `[-1, 1]`, as in `sin(x) = 2`.
- When `c` is a special value (`0`, `+-1/2`, `+-sqrt(2)/2`, `+-sqrt(3)/2`,
  `+-1` for sine and cosine, and `0`, `+-sqrt(3)/3`, `+-1`, `+-sqrt(3)` for
  tangent), angles are exact fractions of `pi`. For example, `sin(x) = 1/2`
  gives principal solutions `x = pi/6, x = 5*pi/6` and general families
  `x = pi/6 + 2*pi*k, k in Z; x = 5*pi/6 + 2*pi*k, k in Z`.
- For other values of `c`, angles use `asin`, `acos`, or `atan`, and the
  numeric value is still filled in. For example, `sin(x) = 1/3` gives
  `x = asin(1/3), x = pi - asin(1/3)`.
- `steps` records each stage with a title, a plain-English explanation, and
  the text before and after, and `log` holds the same stages as a `StepLog`.

Malformed input fails with `Parse`, input that is not one equation fails with
`Statement` or `NotEquation`, and equations outside this form, such as
`sin(x)^2 = 1` or `sin(x) + cos(x) = 1`, fail with `Unsupported`.

### Indefinite integration (typed engine)

`quotient_engine.api.integrate_source(source, variable)` parses one expression
and integrates it with respect to the named variable.
`quotient_engine.api.integrate(expr, variable)` does the same for an already
parsed expression. An empty variable name picks the only free variable, or `x`
when the integrand is constant. Any other symbol is treated as a constant, so
integrating `x^2` with respect to `t` gives `x^2 * t`.

The integrator splits sums and differences into separate integrals and moves
constant factors, including numeric coefficients and symbols that do not
depend on the variable, in front of each integral. Each term is then matched
against the elementary table:

- constants and powers of the variable, `v^n` for a rational `n` other than
  `-1`, including negative powers and roots such as `sqrt(v)`, become
  `v^(n + 1) / (n + 1)`, written as a fraction when the new exponent is negative
- `1 / v` and `v^(-1)` become `ln(abs(v))`
- `sin(v)` becomes `-cos(v)`, `cos(v)` becomes `sin(v)`, `sec(v)^2` becomes
  `tan(v)`, `csc(v)^2` becomes `-cot(v)`, `sec(v) * tan(v)` becomes `sec(v)`,
  and `csc(v) * cot(v)` becomes `-csc(v)`
- `e^v` and `exp(v)` become `e^v`, and `a^v` for a constant base `a` becomes
  `a^v / ln(a)`
- `1 / (1 + v^2)` becomes `atan(v)`, and `1 / sqrt(1 - v^2)` becomes `asin(v)`

For example, `3x^2 - 4x + 5` integrates to `x^3 - 2x^2 + 5x + C`, and
`cos(x) + e^x` integrates to `sin(x) + e^x + C`. A term that is a product or
power of polynomials, such as `(x + 1)^2`, is expanded first.

The result is an `Integral`. `antiderivative` is the antiderivative tree
without the constant, `antiderivative_text` and `antiderivative_latex` are its
two renderings, and `result_text` and `result_latex` add ` + C`.
`steps` lists each recorded step with a rule name, a plain-English title and
explanation, and the text and LaTeX before and after. `log` holds the same
sequence as a `StepLog`. `original_restrictions` keeps the domain restrictions
written on the input statement.

A term that the table does not match is tried as a rational function of the
variable before expansion. When the numerator and denominator are polynomials
with rational coefficients and the denominator has degree at least one, the
integrator reduces the fraction and uses these rules:

- if the numerator has degree at least as large as the denominator, polynomial
  long division writes the fraction as a quotient plus a remainder over the
  denominator, and the step `long_division` records the quotient and remainder
- the denominator is factored into rational linear factors `(x - r)^k` and
  irreducible quadratic factors `(x^2 + b x + c)^m`, and a proper fraction with
  more than one term is split into partial fractions, recorded as
  `partial_fractions`
- `A / (x - r)` integrates to `A ln(abs(x - r))`, and `A / (x - r)^k` for
  `k > 1` integrates to `A / ((1 - k) (x - r)^(k - 1))`
- `(A x + B) / (x^2 + b x + c)` is split into a multiple of the derivative of
  the quadratic, which gives a logarithm, plus a constant over the quadratic,
  which gives an arctangent after completing the square
- higher powers of an irreducible quadratic use the reduction formula

The step `rational_terms` records the integrated terms. For example,
`1/(x^2 - 1)` integrates to `(1/2) ln(abs(x - 1)) - (1/2) ln(abs(x + 1)) + C`,
`(x^2 + 1)/(x - 1)` integrates to `x^2/2 + x + 2 ln(abs(x - 1)) + C`, and
`1/(x^2 + 4)` integrates to `(1/2) atan(x/2) + C`. A rational function whose
denominator has an irreducible factor of degree three or more, or a quadratic
factor with irrational real roots, is not handled this way.

When the table and rational integration do not match a term, and before a
product is expanded, the integrator tries integration by parts, the integral of
`u dv` equals `u v` minus the integral of `v du`. It handles a polynomial in
the variable times `e^(a v)`, `sin(b v)`, or `cos(b v)`, a polynomial times
`ln(c v)`, the standalone functions `ln(c v)`, `atan(c v)`, and `asin(c v)`
with `dv = 1 d(variable)`, and `e^(a v)` times `sin(b v)` or `cos(b v)`. The polynomial
may have rational coefficients and degree up to 8.

The factor `u` is chosen by the LIATE order: logarithms, inverse trigonometric
functions, algebraic factors, trigonometric functions, then exponentials. Each
`integration_by_parts` step records the choice in the step fields `u_text`,
`du_text`, `dv_text`, and `v_text`, where `du_text` and `dv_text` end with
`d` and the variable. Other steps leave these fields empty. A polynomial of
degree two or more is reduced by the tabular method, which repeats integration
by parts until the polynomial differentiates to zero. An exponential times a
sine or cosine is integrated by parts twice, and the `cyclic_solve` step moves
the copy of the original integral to the left side and divides by its
coefficient.

For example, `x * e^x` integrates to `(x - 1) e^x + C`, `ln(x)` integrates to
`x ln(x) - x + C`, `x^2 * sin(x)` integrates to
`-x^2 cos(x) + 2 x sin(x) + 2 cos(x) + C`, and `e^x * cos(x)` integrates to
`(1/2) e^x (sin(x) + cos(x)) + C`.


When the table, rational integration, integration by parts, and expansion do not integrate a term,
the integrator tries u-substitution in `quotient_engine.integrate_usub`.
It collects candidate inner expressions `u = g(x)`: arguments of functions
such as `sin`, `cos`, `exp`, and `sqrt` that are not just the variable,
exponents of constant bases such as `e^(3x)`, bases of powers such as
`(3x + 2)^4` or `sin(x)^3`, denominators, and logarithms such as `ln(x)`.
For each candidate it divides the integrand by `g'(x)` and cancels common
factors. If the result can be rewritten with every occurrence of `g(x)`
replaced by `u`, and no `x` remains, the substitution works. The rewritten
expression is integrated with respect to `u` by the same rules, and `u` is
replaced by `g(x)`.

The substitution records three steps. `u_substitution` shows the rewritten
integral in `u`, and its `substitution_u` and `substitution_du` fields hold
`u = g(x)` and `du = g'(x) dx` for a substitution callout. The other steps
leave those fields empty. `integrate_substituted` integrates in `u`, and
`back_substitute` writes the result in the original variable. For example,
`2x*cos(x^2)` integrates to `sin(x^2) + C` with `u = x^2` and
`du = 2 * x dx`, `e^(3x)` integrates to `(1/3) e^(3x) + C`, `ln(x)/x`
integrates to `(1/2) ln(x)^2 + C`, and `cos(x)*sin(x)^3` integrates to
`(1/4) sin(x)^4 + C`. A reciprocal square root of a linear expression, such
as `1/sqrt(x + 1)`, is left unsupported.

An integrand outside these rules, such as `e^(x^2)`, `tan(x)`, or
`sin(x)*cos(x)`, fails with `Unsupported { integrand }`. A bad
variable name, or an empty name with more than one free variable, fails with
`InvalidVariable`. This is a typed engine API and does not add a
`quotient_call` operation.

### Systems of linear equations (typed engine)

`quotient_engine.api.solve_linear_system(source)` and
`quotient_engine.api.solve_linear_system_source(source)` solve a system of
linear equations separated by commas or semicolons, for example
`2x + y = 5, x - y = 1` or `x + y + z = 6; 2x - y + z = 3; x + 2y - z = 2`.
Variable names are arbitrary and are listed in order of first appearance.
Terms on both sides are moved to the left, and coefficients, including
fractions and decimals, are kept as exact rationals.

The system is reduced to reduced row echelon form with exact rational
Gaussian elimination, swapping rows when a pivot is zero. The result is a
`SystemSolution`:

- `outcome` is `Unique`, `NoSolution`, or `Infinite`. `outcome_key` turns it
  into `unique`, `no_solution`, or `infinite`.
- `solution_text` reads `x = 2, y = 1` for a unique solution, `No solution`
  for an inconsistent system, and a parametric form such as
  `x = 3 - y, y is free` when there are infinitely many solutions.
- `variables`, `values`, and `free_variables` describe each variable. A
  unique value is also available as an exact rational in `value`.
- `contradiction` holds the reduced row that is never true, such as `0 = 3`,
  when the system has no solution.
- `operations` lists each row operation with its `kind` (`swap`, `scale`,
  `eliminate`), a plain-English `description`, and the system `before` and
  `after` it. `steps` holds the same work as a `StepLog`.
- For a unique solution, `checks` substitutes the values into every original
  equation, and `verified` is true when every equation holds.

Overdetermined systems are accepted: consistent ones give their unique
solution, and inconsistent ones report the contradictory row.

Errors: `Empty` for blank input, `Malformed` for an empty equation between
separators, a trailing separator, or unbalanced brackets, `Parse` for
expressions the parser rejects, `NotEquation` for a piece that is not an
equation or uses a relation other than `=`, `NotLinear` for products of
variables, powers, functions, or division by a variable, `Undefined` for
division by zero, and `Limit` for more than 16 equations or 12 variables.

This is a typed engine API only. It is not exposed through the JSON wire
contract.

### Exponential and logarithmic equations (typed engine)

`quotient_engine.api.solve_explog(source)` and
`quotient_engine.api.solve_explog_source(source)` solve one exponential or
logarithmic equation. The unknown is `x` when it appears, otherwise the one
free name in the equation.

Exponential equations have a constant multiple of one exponential on each
side, or one exponential and a constant, after constant terms are moved.
Exponents must be linear in the unknown. Examples:

- `2^x = 8` gives `x = 3`, because 8 is `2^3`.
- `e^(2x - 1) = 5` gives `x = (ln(5) + 1) / 2`.
- `3^(x + 1) = 7` gives `x = ln(7) / ln(3) + -1`.
- `2^(x+1) = 4^(x-1)` is rewritten with base 2 and gives `x = 3`.
- `e^x = -1` and `2^x = 0` give `No real solution`, because a positive base
  raised to a real power is always positive.
- `e^x = e` gives `x = 1`, and `2^x = e` gives `x = 1 / ln(2)`.
- When the bases differ and neither is a rational power of the other, both
  sides are rewritten with natural logarithms. `2^x = 3^(x+1)` gives
  `x = ln(3) / (ln(2) + -ln(3))`, and `e^x = 2^x` gives `x = 0`.

Logarithmic equations are sums and differences of logarithms with the same
base, each multiplied by an integer, equal to a rational constant or to
logarithms of the same base. Logarithms are written `ln(u)`, `log10(u)`,
`log2(u)`, `log3(u)` and similar, `log(u)` for base 10, or `log(u, b)`.
The logarithms are combined into one, the equation is rewritten in
exponential form, and the resulting linear or quadratic equation is solved.
Every candidate is then checked against the original equation: each
logarithm argument must be positive. Examples:

- `ln(2x - 3) = 0` gives `x = 2`.
- `log10(x) + log10(x - 3) = 1` gives candidates `x = -2` and `x = 5`.
  The domain is `x > 0` and `x > 3`, so `x = -2` is rejected as extraneous
  and the solution is `x = 5`.
- `ln(x + 1) - ln(x - 1) = ln(2)` gives `x = 3`.
- `log2(x + 1) = 3` gives `x = 7`.
- A logarithm may carry an integer coefficient. `2*log10(x) = 2` gives
  candidates `x = 10` and `x = -10`, and `x = -10` is rejected because
  `x > 0`.

The result is an `ExpLogSolution`:

- `kind` is `Exponential` or `Logarithmic`, and `outcome` is `Solutions`,
  `NoRealSolution`, or `AllReal`.
- `solutions` lists the accepted solutions in increasing numeric order, each
  with `text`, `latex`, and a `numeric` value. `solution_text` joins them
  for display, or reads `No real solution` or `All real numbers`.
- `rejected` lists candidates that solve the rewritten equation but fail a
  domain check, each with a plain-English `reason`.
- `domain` lists the conditions from the original logarithms, such as
  `x > 3`.
- `steps` records each stage with a title, a plain-English explanation, and
  the text before and after, and `log` holds the same stages as a `StepLog`.

Malformed input fails with `Parse`, input that is not one equation fails with
`Statement` or `NotEquation`, a logarithm whose base or constant argument is
invalid fails with `Undefined`, and equations outside these forms fail with
`Unsupported`.

This is a typed engine API only. It is not exposed through the JSON wire
contract.

### Numeric equation solving (typed engine)

`quotient_engine.api.solve_numeric(source)` and
`quotient_engine.api.solve_numeric_source(source)` approximate the real
roots of one equation numerically, for equations such as `cos(x) = x` or
`e^x = 3x` where no closed form is used. `LHS = RHS` is rewritten as
`f(x) = LHS - RHS`, and a bare expression is read as that expression equal
to zero. The unknown is `x` when it appears, otherwise the one free name.

`quotient_engine.api.solve_numeric_with(source, options)` and
`quotient_engine.api.solve_numeric_source_with(source, options)` take an
`Options` value with `min`, `max`, `variable`, and `tolerance`.
`Options.defaults()` uses the interval `[-100, 100]` and tolerance `1e-10`,
and an empty `variable` picks the unknown automatically.

The solver scans the interval, using smaller steps between `-10` and `10`,
and brackets every sign change. Each bracket is refined with safeguarded
Newton-Raphson, which falls back to bisection when a Newton step would
leave the bracket, until the bracket is smaller than the tolerance. Local
minima of `|f|` are checked for tangent touches such as `(x - 1)^2 = 0`,
where the curve meets zero without changing sign. Sign changes caused by a
pole or a jump, such as `1/x = 0`, are rejected. Roots closer together than
the deduplication gap are reported once, in increasing order.

The result is a `NumericSolution`:

- `outcome` is `Roots`, `NoRootInInterval`, or `AllReal` when the equation
  holds at every sampled point, as in `x = x` or
  `sin(x)^2 + cos(x)^2 = 1`. Then `roots_text` reads `All real numbers`.
- `roots` lists each root with its `value`, the `residual` of `LHS - RHS`
  there, display `text`, and `tangent` when it is a touch.
- `roots_text` joins the roots for display, for example
  `x = 0.6190612867, x = 1.5121345517` for `e^x = 3x`, or reads
  `No real root found in the interval`.
- `brackets`, `rejected_poles`, and `samples` describe the scan.
- `steps` records four stages: moving every term to one side, the note that
  no closed-form algebraic solution was found and a numeric approximation
  was used, the brackets found, and the refined residuals. `log` holds the
  same stages as a `StepLog`, with the plain-English text in each snapshot.

Malformed input fails with `Parse`, several statements fail with
`Statement`, a relation other than equality fails with `NotEquation`,
several free names without `x` fail with `AmbiguousVariable`, a bad
interval, tolerance, or variable fails with `InvalidOptions`, and an
expression with another free name that has no value fails with `Undefined`.

### Implicit differentiation and tangent lines (typed engine)

`quotient_engine.api.implicit_differentiate_source(source)` parses one
equation in `x` and `y` and returns `dy/dx`. A bare expression is read as
`F(x, y) = 0`, and `LHS = RHS` is read as `F = LHS - RHS`.
`quotient_engine.api.implicit_differentiate(expr)` does the same for an
expression or equation that is already parsed.

The engine computes the partial derivatives `F_x` and `F_y` with the
differentiation engine, treating the other variable as a constant, and
returns `-F_x / F_y`. When the numerator and denominator are polynomials in
`x` and `y`, common numeric factors, common powers of `x` and `y`, and the
greatest common divisor are cancelled. For example, `x^2 + y^2 = 25` gives
`-x / y`, `x*y + y^2 = 1` gives `-y / (x + 2 * y)`, `sin(y) + x = 0` gives
`-1 / cos(y)`, and `e^y + x*y = 1` gives `-y / (e^y + x)`.

The result is an `ImplicitDerivative` with `equation_text`, `f_text`,
`fx_text`, `fy_text`, the simplified derivative as `expression`, `text`,
and `latex`, and `steps`, a list of plain-English steps with a title, an
explanation, and the text before and after. The steps write the equation as
`F(x, y) = 0`, differentiate both sides with respect to `x` using the chain
rule for terms that contain `y`, group the `dy/dx` terms, solve for
`dy/dx`, and simplify. `log` holds the same steps as a `StepLog`.

An equation that does not involve `y` fails with `IndependentOfY`. A
relation other than equality fails with `NotEquation`. Several statements
fail with `Statement`, and input that does not parse fails with `Parse`.

`quotient_engine.api.tangent_line_explicit_source(source, x0)` returns the
tangent line to an explicit curve `y = f(x)`, or a bare `f(x)`, at
`x = x0`. It evaluates `y0 = f(x0)` and the slope `m = f'(x0)`, then writes
`y = m * x + b` with `b = y0 - m * x0`. For example, `y = x^2` at `x = 3`
gives `y = 6 * x + -9`, and at `x = 0` it gives the horizontal line
`y = 0`. A curve that is not explicit fails with `NotExplicit`.
`quotient_engine.api.tangent_line_explicit(expr, x0)` takes a parsed curve.

`quotient_engine.api.tangent_line_implicit_source(source, x0, y0)` returns
the tangent line to an implicit curve at `(x0, y0)`.
`quotient_engine.api.tangent_line_implicit(expr, x0, y0)` takes a parsed
curve. The point must lie on the curve, exactly or within `1e-9`, otherwise
the call fails with `OffCurve`. The slope is `dy/dx` evaluated at the
point. When `F_y` is zero and `F_x` is not, the tangent is vertical and the
line is `x = x0`, as for `x^2 + y^2 = 25` at `(5, 0)`. When both partial
derivatives are zero, the point is singular and the call fails with
`Singular`. For example, `x^2 + y^2 = 25` at `(3, 4)` gives
`y = (-3/4) * x + 25/4`.

A `TangentLine` has `kind` (`Sloped`, `Horizontal`, or `Vertical`), the
point `x0` and `y0`, the slope and intercept as expressions and text (none
for a vertical line), the line as an equation in `equation`, `text`, and
`latex`, and plain-English `steps` that check the point, find the slope,
find the intercept, and write the line. A point that is not finite fails
with `InvalidPoint`.

Implicit differentiation and tangent lines are available through the typed
API only.

### Nonlinear 2x2 systems (typed engine)

`quotient_engine.api.solve_nonlinear_system(source)` and
`quotient_engine.api.solve_nonlinear_system_source(source)` solve two
equations in two variables, separated by a comma or semicolon, for example
`y = x + 1, x^2 + y^2 = 25`. The equations must together use exactly two
variables. When both `x` and `y` appear, points are reported as `(x, y)`.

The solver first tries symbolic substitution:

- When both equations give the same variable explicitly, as in
  `y = x^2, y = 2x + 3`, it sets the two expressions equal.
- Otherwise it isolates a variable that one equation gives explicitly, or a
  variable that appears linearly, and substitutes it into the other equation.

The resulting one-variable equation is solved with the polynomial solver,
clearing denominators first when it is a rational equation. Each root is
substituted back to find the other variable. The result is
`(x, y) = (-4, -3), (3, 4)` for the example above, `(x, y) = (-1, 1), (3, 9)`
for `y = x^2, y = 2x + 3`, one point for a tangent line, and
`No real solution` when the curves do not meet.

When substitution does not lead to a polynomial equation, for example
`y = exp(x) - 1, x^2 + y^2 = 4` or `sin(x) - y = 0, x^2 + y^2 = 1`, the
solver falls back to damped 2D Newton-Raphson. The Jacobian is estimated by
central finite differences, the step is halved while the largest residual
does not shrink, and the iteration starts from every point of a grid from -4
to 4 in steps of 1. Roots are deduplicated and kept only when the largest
residual of the two equations is below 1e-8. These results are numeric:
`approximate` is true on the solution and on every point, and the steps say
that the values are numeric approximations.

The result is a `NonlinearSolution`:

- `outcome` is `Solutions`, `NoSolution`, or `Infinite` (both equations
  describe the same curve). `method` is `Substitution`, `ExplicitPair`, or
  `Newton`.
- `points` lists each solution with numeric `first` and `second` values,
  exact or decimal text in `first_text` and `second_text`, the largest
  residual, and `approximate`.
- `solution_text` is a readable list such as `(x, y) = (-4, -3), (3, 4)`,
  using `≈` for numeric results.
- `steps` lists plain-English steps, and `log` holds the same steps as a
  `StepLog`.

Errors: `Empty` for blank input, `Malformed` for an empty equation between
separators, a trailing separator, or unbalanced brackets, `Parse` for
expressions the parser rejects, `NotEquation` for a piece that is not an
equation, `EquationCount` when the input does not have exactly two equations,
and `NotTwoVariables` when the equations do not use exactly two variables.

This is a typed engine API only. It is not exposed through the JSON wire
contract.

### Partial derivatives and gradients (typed engine)

`quotient_engine.api.partial_differentiate_source(source, variable)` parses
one expression and returns its partial derivative with respect to
`variable`. `quotient_engine.api.partial_differentiate(expr, variable)`
does the same for an expression that is already parsed. Every variable
other than `variable` is treated as a constant, so the partial derivative
of `x^2*y + sin(x*y)` with respect to `x` is
`2 * x * y + cos(x * y) * y`, and the partial derivative with respect to
`y` is `x^2 + cos(x * y) * x`. A partial derivative with respect to a
variable that does not appear is `0`.

`quotient_engine.api.mixed_partial_differentiate_source(source, variables)`
and `quotient_engine.api.mixed_partial_differentiate(expr, variables)` take
the partial derivatives in the given order, left to right. The list
`["x", "y"]` means `d/dy(d/dx(f))`, and `["x", "y", "x"]` takes three
partial derivatives in that order. For `x^3*y^2`, `["x", "y"]` gives
`6 * x^2 * y` and `["x", "y", "x"]` gives `12 * x * y`. An empty list is
refused with `EmptyOrder`, and a list longer than 8 is refused with
`Limit`.

`quotient_engine.api.gradient_source(source)` and
`quotient_engine.api.gradient(expr)` return the gradient vector over all
free variables. The variables are listed in sorted order, and the
mathematical constants `e` and `pi` are not variables. The gradient of
`x^2 + y^3` is `[2 * x, 3 * y^2]` over `x, y`, and the gradient of
`x*y*z` is `[y * z, x * z, x * y]` over `x, y, z`. An expression with no
free variables has the empty gradient `[]`.

`quotient_engine.api.gradient_source_in(source, variables)` and
`quotient_engine.api.gradient_in(expr, variables)` use an explicit variable
list and keep its order. A listed variable that does not appear gives a
component of `0`, so `x^2 + y^3` with the list `["y", "x", "z"]` gives
`[3 * y^2, 2 * x, 0]`.

The module `quotient_engine.partial_diff` also has
`directional_derivative_source`, which returns the gradient dotted with a
direction, `jacobian_source`, which returns the matrix of partial
derivatives of several expressions, and `hessian_source`, which returns
the matrix of second partial derivatives.

A partial derivative result holds the simplified expression as
`expression`, `text`, and `latex`, the variables in the order they were
used as `variables`, the differentiation steps of every stage as `steps`,
conditions attached to the input as `original_restrictions`, and
plain-English notes as `notes`. Each note names the stage and says that
the other variables are treated as constants, or says that the expression
does not depend on the variable. A gradient result holds `variables`,
`components`, `texts`, `latex`, `notes`, and `original_restrictions`.

Errors are `Diff`, which wraps a parse, statement, unsupported, or
undefined failure from differentiation, `InvalidVariable` for a bad
variable name, `EmptyOrder`, `Shape` when a direction has the wrong
length, `Limit`, and `Internal`.

These functions are available through the typed API only. They are not
exposed through the JSON wire contract.

### Rational and radical equations (typed engine)

`quotient_engine.api.solve_rational_or_radical(source)` and
`quotient_engine.api.solve_rational_or_radical_source(source)` solve one
equation in a single unknown that is rational (it has the unknown in a
denominator) or that contains square roots. The unknown is the one free name
in the equation, or `x` when there is none.

The result is a `RatRadSolution`:

- `kind` is `Rational` or `Radical`.
- `outcome` is `Solutions`, `NoSolution`, or `AllExceptExcluded`.
- `excluded` lists the values where a denominator is zero.
- `candidates` lists every candidate found after clearing denominators or
  squaring, each with `text`, `value`, `accepted`, and a `reason` when it was
  rejected.
- `solution_text` joins the accepted solutions, or reads `No solution`.
- `steps` records each stage with a title, a plain-English explanation, and
  the text before and after, and `log` holds the same stages as a `StepLog`.

For a rational equation the solver records the excluded values, clears the
denominators, and solves the resulting linear or quadratic equation. For a
square-root equation it isolates a square root and squares both sides,
repeating when a square root remains. Every candidate is then substituted
back into the original equation, checking that no denominator is zero, that
every expression under a square root is zero or positive, and that both sides
are equal. A candidate that fails is rejected with a step that says it is
extraneous. For example, `1/(x - 1) = x/(x - 1)` gives the candidate `x = 1`,
which is rejected, so the result is `No solution`. `sqrt(x + 3) = x - 3`
gives `x = 6` and rejects `x = 1`, and `sqrt(x + 5) - sqrt(x) = 1` gives
`x = 4`.

Malformed input fails with `Parse`, input that is not one equation fails with
`Statement` or `NotEquation`, an equation with two unknowns fails with
`AmbiguousVariable`, and equations outside these forms fail with
`Unsupported`.

### Limits at a finite point (typed engine)

`quotient_engine.api.limit_source(source)` parses one statement of the form
`limit(expression, variable -> point)` and evaluates the limit as the variable
approaches the finite rational point. A `+` or `-` written right after the
point asks for the right-hand or left-hand limit, as in `limit(1/x, x -> 0+)`.
`quotient_engine.api.limit(expr, variable, point, side)` does the same for an
already parsed expression, a point expression, and a side of `.Both`, `.Left`,
or `.Right`.

The engine first substitutes the point. When the result is defined, that value
is the limit. When substitution gives `0/0`, a rational quotient is reduced by
cancelling the common polynomial factor, and a quotient with a square-root
difference on the top or bottom is multiplied by the conjugate before
cancelling. When the bottom tends to zero and the top does not, the sign of
each side decides whether the limit is `+inf` or `-inf`. Absolute values are
rewritten as the expression or its negative on each side, so jump limits such
as `abs(x)/x` at `0` are handled.

For example, `limit((x^2 - 4)/(x - 2), x -> 2)` is `4`,
`limit((sqrt(x + 1) - 1)/x, x -> 0)` is `1/2`, `limit(1/x, x -> 0+)` is
`+inf`, `limit(1/x, x -> 0-)` is `-inf`, and `limit(1/x, x -> 0)` does not
exist because the two sides disagree.

The result is a `LimitResult`. `kind` is `Finite`, `PositiveInfinity`,
`NegativeInfinity`, or `DoesNotExist`, and `value_text` is the matching text,
such as `4`, `1/2`, `+inf`, `-inf`, or `Does not exist`. `value` holds the
finite value expression when there is one. For a two-sided limit, `left`,
`left_text`, `right`, and `right_text` record each one-sided result. `steps`
is a `StepLog` of the recorded rewrites, and `notes` lists one plain-English
sentence or two for each step.

A statement that is not in the `limit(...)` form fails with `Malformed`, a bad
variable name fails with `InvalidVariable`, a point that is not a finite
rational fails with `InvalidPoint`, and a form this engine does not handle,
that none of these methods and not L'Hopital's rule can settle fails with
`Unsupported`. This is a typed engine API and does not add a `quotient_call`
operation.

### Limits at infinity and L'Hopital's rule (typed engine)

The same two functions also accept an infinite approach point. The point may
be written `inf`, `+inf`, `-inf`, `infinity`, `+infinity`, or `-infinity`, as
in `limit(1/x, x -> inf)` or `limit(x, x -> -infinity)`. The typed
`limit(expr, variable, point, side)` call accepts `inf` and `-inf` as the
point expression. `LimitResult.point` is a rational, so for an infinite point
it holds `0`; read the direction from the notes, which say whether the
variable approaches `+inf` or `-inf`.

At infinity, rational and algebraic expressions are compared by dominant
terms. Each top and bottom is replaced by its leading term, including the
sign that a square root takes on the negative side, and the quotient of those
terms gives the limit. For example, `limit((3x^2 + 1)/(2x^2 - 5), x -> inf)`
and the same limit as `x -> -inf` are both `3/2`,
`limit((x + 1)/(x^2 + 1), x -> inf)` is `0`,
`limit((x^3 + 1)/(2x^2 - 1), x -> inf)` is `+inf` while the limit as
`x -> -inf` is `-inf`, and `limit(sqrt(4x^2 + 1)/(x + 1), x -> inf)` is `2`
while the limit as `x -> -inf` is `-2`. Simple limits follow directly:
`limit(1/x, x -> inf)` is `0`, `limit(e^(-x), x -> inf)` is `0`, and
`limit(atan(x), x -> inf)` is `pi / 2`, or `-(pi / 2)` as `x -> -inf`.

When a quotient is the indeterminate form `0/0` or `inf/inf` and the earlier
methods do not apply, the engine applies L'Hopital's rule: it differentiates
the top and the bottom separately and takes the limit of the new quotient.
Each round adds a note naming the form, the round number, and the new
quotient `f'(x) / g'(x)`. At most 6 rounds are tried. If the form is still
indeterminate after 6 rounds, as with a quotient whose derivatives cycle, the
call fails with `Unsupported`.

For example, `limit(sin(x)/x, x -> 0)` is `1` after one round,
`limit((1 - cos(x))/x^2, x -> 0)` is `1/2` after two rounds,
`limit((e^x - 1)/x, x -> 0)` is `1`, `limit((e^x - 1 - x)/x^2, x -> 0)` is
`1/2` after two rounds, and `limit(x/e^x, x -> inf)`,
`limit(x^2/e^x, x -> inf)`, and `limit(ln(x)/x, x -> inf)` are all `0`.


## Inequality solver (typed engine)

`quotient_engine.api.solve_inequality(source)` and
`quotient_engine.api.solve_inequality_source(source)` solve one
single-variable inequality with `<`, `<=`, `>`, or `>=`. Both sides must be
rational expressions in one unknown. The unknown is the one free name, or
`x` when there is none.

The solver moves every term to the left side and writes the difference as one
fraction compared with zero.

- When the denominator is constant and the numerator has degree one or less,
  the inequality is linear. The solver isolates the variable and records the
  division step. Dividing or multiplying by a negative number reverses the
  inequality sign. For example, `-2x + 4 <= 10` gives `x >= -3`, written
  `[-3, inf)` in interval notation.
- Otherwise the solver uses a sign chart. The critical points are the real
  zeros of the numerator and the real poles of the denominator, including
  factors that cancel, since those points are still undefined. Each open
  subinterval is tested at a rational point. A numerator zero is included
  for `<=` and `>=` and left out for `<` and `>`. A pole is never included.
  For example, `x^2 - 4 < 0` gives `(-2, 2)`, and `(x - 1)/(x + 2) >= 0`
  gives `(-inf, -2) U [1, inf)`.
- A repeated root can give a single point or a gap. `(x - 1)^2 <= 0` gives
  `[1, 1]`, and `(x - 1)^2 > 0` gives `(-inf, 1) U (1, inf)`.
- An empty solution set is reported as `empty`, as for `x^2 + 1 < 0`. A
  solution set of every real number is reported as `(-inf, inf)`, as for
  `x^2 >= 0`.

The result is an `InequalitySolution`. `intervals` lists the solution pieces
in order. Each `Interval` has `lower`, `lower_closed`, `upper`, and
`upper_closed`. Each `Endpoint` has a `kind` of `NegativeInfinity`,
`Finite`, or `PositiveInfinity`, plus `text`, `latex`, a numeric `value`,
and `approximate`. `inequality_text` is the solution as an inequality, such
as `x < -2 or x >= 1`, and `interval_notation` is the same set in interval
notation. `critical_points` lists the zeros and poles, and `sign_chart`
lists each tested subinterval with its test point, sign, and whether it
satisfies the inequality. `steps` holds the plain-English steps, and `log`
holds the same steps as a `StepLog`. `outcome` is `Intervals`, `Empty`, or
`AllReals`, and `method` is `Linear` or `SignChart`.

An input that is not an inequality fails with `NotInequality`. Two or more
unknowns fail with `AmbiguousVariable`. Sides that are not rational, such as
`sin(x) < 1`, fail with `NotRational`. This is a typed engine API and does
not add a `quotient_call` operation.

### Matrix algebra (typed engine)

The matrix algebra engine works with exact rational matrices. A
`quotient_engine.matrix_algebra.Matrix` has `rows`, `cols`, and `entries`,
a list of rows of `Rational` values.
`quotient_engine.api.parse_matrix(source)` reads a matrix literal such as
`[[1, 2], [3/2, -4]]`. Entries may be integers, fractions, decimals, or
constant arithmetic such as `1+2` or `2^3`.

These entry points are typed and do not add a `quotient_call` operation:

- `quotient_engine.api.matrix_add(a, b)` and `quotient_engine.api.matrix_sub(a, b)` add or subtract two matrices of the same size.
- `quotient_engine.api.matrix_scale(k, a)` multiplies every entry by the exact scalar `k`.
- `quotient_engine.api.matrix_mul(a, b)` multiplies an m by n matrix by an n by p matrix.
- `quotient_engine.api.matrix_transpose(a)` swaps rows and columns.
- `quotient_engine.api.matrix_det(a)` returns a `DetResult` with the exact `value`, the `method` (`cofactor` or `row reduction`), and `steps`. Matrices up to 3 by 3 use cofactor expansion along row 1. Larger matrices are reduced to upper triangular form, and the steps track row swaps.
- `quotient_engine.api.matrix_rref(a)` returns an `RrefResult` with the reduced row echelon form in `matrix`, the `rank`, and `steps`.
- `quotient_engine.api.matrix_inv(a)` returns an `InvResult` with the inverse in `matrix` and the Gauss-Jordan steps on the augmented matrix `[A | I]`.

Each step in `steps` has a `kind` (`start`, `swap`, `scale`, `eliminate`,
`expand`, `cofactor`, or `result`), a plain-English `description`, and the
matrix `before` and `after` the step. For example, the determinant of
`[[1, 2], [3, 4]]` is `-2`, and its inverse is `[[-2, 1], [3/2, -1/2]]`.

`quotient_engine.matrix_algebra.matrix_to_text(m)` formats a matrix with one
bracketed row per line, `matrix_to_inline(m)` puts it on one line in literal
form, and `matrix_to_latex(m)` writes a LaTeX `bmatrix` with fractions as
`\frac`. `matrix_from_rows`, `matrix_from_ints`, `matrix_identity`,
`matrix_eq`, `matrix_get`, and `matrix_clone` build and compare matrices.

Failures are returned as `MatrixError` values instead of panics.
`DimensionMismatch` means the sizes do not fit the operation.
`NotSquare` means a determinant or inverse was asked for a non-square matrix.
`SingularMatrix` means the matrix has no inverse. `EmptyMatrix` and
`RaggedRows` mean the input has no entries or rows of different lengths.
`InvalidEntry` means an entry is not a constant rational value, `NotMatrix`
means the source is not one matrix literal, `Parse` carries a parser error,
and `Limit` means an exact value grew past the rational size limit.

### Matrix expression wire operation

`{"v":1,"op":"matrix","input":"[[1, 2], [3, 4]]^T"}` evaluates matrix,
vector, index, transpose, and inverse syntax and returns `text` and
`latex`. The core pack also accepts `core.matrix` in v2.
`quotient_engine.matrix_syntax.evaluate_document(doc)` performs the same
evaluation on a parsed document. See [PARSER.md](PARSER.md) for the syntax.
Errors return `INVALID_REQUEST` with a `kind` such as
`DimensionMismatch`, `IndexOutOfRange`, `InvalidIndex`, `NotSquare`,
or `SingularMatrix`. This operation's index base is 1;
`matrix_get` above remains zero based.

## Statistics and regression (typed engine)

```blood
quotient_engine.api.summary_stats(values: Vec<f64>)
    -> stats_regression.SummaryStats fails { stats_regression.StatsError }
quotient_engine.api.correlation(xs: Vec<f64>, ys: Vec<f64>)
    -> f64 fails { stats_regression.StatsError }
quotient_engine.api.fit_linear(xs: Vec<f64>, ys: Vec<f64>)
    -> stats_regression.FitResult fails { stats_regression.StatsError }
quotient_engine.api.fit_polynomial(xs: Vec<f64>, ys: Vec<f64>, degree: u64)
    -> stats_regression.FitResult fails { stats_regression.StatsError }
quotient_engine.api.fit_exponential(xs: Vec<f64>, ys: Vec<f64>)
    -> stats_regression.FitResult fails { stats_regression.StatsError }
```

`summary_stats(values)` describes one numeric column. The result holds
`count`, `mean`, `median`, `min`, `max`, `variance_population`,
`variance_sample`, `std_dev_population`, and `std_dev_sample`. The median
sorts a copy of the column, so the caller's order is kept; an odd length
returns the middle value and an even length returns the average of the two
middle values. Population variance divides the sum of squared deviations by
`n`, and sample variance divides by `n - 1`. Each standard deviation is the
square root of the matching variance. For a single value the sample variance
and sample standard deviation are `.None`. The same numbers are available one
at a time from `stats_regression.mean`, `median`, `min`, `max`, `count`,
`variance_population`, `variance_sample`, `std_dev_population`, and
`std_dev_sample`.

`correlation(xs, ys)` returns the Pearson correlation coefficient `r` of two
paired columns, between `-1` and `1`.

Each fit returns a `FitResult` with `kind` (`Linear`, `Polynomial`, or
`Exponential`), `degree`, `coefficients`, an `equation` string,
`residuals`, `sse`, `sst`, and `r_squared`. Residuals are
`y_i - y_hat_i` in input order. `sse` is the sum of squared residuals,
`sst` is the sum of squared deviations of `y` from its mean, and
`r_squared` is `1 - sse/sst`. When `y` is constant, `r_squared` is `1`
if the fit is exact and `0` otherwise.

Coefficient order depends on the kind:

- Linear `y = m*x + b`: `[m, b]`.
- Polynomial: ascending powers `[c0, c1, ..., cd]`, so `x^2 + 1` is
  `[1, 0, 1]`. The degree must be 2, 3, or 4.
- Exponential `y = a*e^(b*x)`: `[a, b]`. The fit is the least-squares line
  through `(x, ln(y))`, and every `y` must be positive. Residuals, `sse`,
  `sst`, and `r_squared` are measured on the original `y` scale, not on
  the log scale.

Polynomial fits solve the normal equations with Gaussian elimination and
partial pivoting. A fit needs at least `degree + 1` points and at least
`degree + 1` distinct `x` values; a line and an exponential need at least
two of each.

Failures are `StatsError` values: `Empty` for an empty column,
`LengthMismatch` when paired columns differ in length, `NotFinite` for a
NaN or infinite value or result, `TooFewPoints` when there are too few
points or distinct `x` values, `ZeroVariance` when a correlation column is
constant, `NonPositiveY` when an exponential fit sees a `y` of zero or
less, `InvalidDegree` when the polynomial degree is outside 2 to 4, and
`Singular` when elimination finds a zero pivot.

This is a typed engine API and does not add a `quotient_call` operation.

## First-order ODE solver

`quotient_engine.api.solve_ode(source)` and
`quotient_engine.api.solve_ode_source(source)` solve one first-order
equation for `y` as a function of `x`. The derivative can be written
`y'`, `dy/dx`, or `diff(y, x, 1)`. An initial condition can follow as a
second statement, as in `y' = x*y, y(0) = 1`, or be passed separately to
`quotient_engine.api.solve_ode_ivp(source, x0, y0)`.

- A separable equation `y' = g(x) h(y)` is solved by separating variables
  and integrating both sides. When the left side integrates to a multiple
  of `ln(abs(y))`, the result is explicit. For example, `y' = x*y` gives
  `y = C * e^((1/2) * x^2)`, and `y' = k*y` gives `y = C * e^(k * x)`.
  Otherwise the result is implicit. For example, `y' = -x/y` gives
  `(1/2) * y^2 + (1/2) * x^2 = C`. When the right side depends only on
  `x`, the solution is the antiderivative plus `C`.
- A first-order linear equation `y' + P(x) y = Q(x)` is solved with the
  integrating factor `mu(x) = exp(integral of P dx)`. For example,
  `y' + y = e^x` gives `y = (1/2) * e^x + C * e^(-1 * x)`, and
  `y' + (1/x)*y = x` gives `y = (1/3) * x^3 * x^(-1) + C * x^(-1)`.
- With an initial condition, the constant is found by substitution. For
  example, `y' + y = e^x, y(0) = 2` gives
  `y = (1/2) * e^x + (3/2) * e^(-1 * x)`.

The result is an `OdeSolution`. `method` is `Separable` or `Linear`.
`solution_text` and `solution_latex` hold the solution equation, and
`explicit` says whether it is written as `y = ...`. `particular` is true
when an initial condition was applied, and `constant_text` then holds the
value of `C`. `steps` holds the plain-English derivation, and `log` holds
the same steps as a `StepLog`.

A derivative of order two or higher fails with `NotFirstOrder`. An equation
that is neither separable nor first-order linear, or that is not linear in
`y'`, fails with `Unsupported`. An input without `=` fails with
`NotEquation`. This is a typed engine API and does not add a
`quotient_call` operation.

### User-defined functions (typed engine)

A workspace can define named functions such as `f(x) = x^2 + 1` and use them
in later expressions. The definitions live in a
`quotient_engine.user_fn.FunctionScope`, created with
`quotient_engine.api.user_function_scope()`. This is a typed engine API and
does not add a `quotient_call` operation.

`quotient_engine.api.define_user_function(mut scope, source)` parses
`name(arg1, ...) = body` and registers it. Defining a name again replaces the
earlier body and parameter list in place. `quotient_engine.user_fn.define`
takes the name, parameters, and body directly, `lookup` returns a definition,
`remove` drops one, and `names` lists the defined names in order.

`quotient_engine.api.expand_user_functions(scope, source)` replaces every user
call by its body with the arguments substituted, which is the Solve path
before other symbolic steps. `simplify_user_functions` also distributes and
simplifies the result, and `differentiate_user_functions` expands first and
then differentiates, which covers `f'(x)` because the parser has no prime
syntax. `quotient_engine.api.evaluate_user_functions(scope, source, bindings,
angle_mode)` is the Graph path: it expands the user calls and evaluates the
result numerically.

A definition that depends on itself is rejected with `RecursiveDefinition`,
whether the call is direct (`f(x) = f(x) + 1`), mutual (`f(x) = g(x)` and
`g(x) = f(x)`), or through a longer chain. The rejected definition leaves the
scope unchanged. Expansion also tracks the functions being expanded and stops
a cycle with the same error, and a chain deeper than 32 expansions fails with
`ExpansionDepth`. A call with the wrong number of arguments fails with
`ArityMismatch`, a name that belongs to a built-in function or constant fails
with `BuiltinCollision`, and repeated parameter names fail with
`DuplicateParameter`. `quotient_engine.api.user_function_error_code(error)`
returns the stable spelling, such as `RECURSIVE_DEFINITION`.

## Taylor and Maclaurin series

`quotient_engine.api.taylor(expr, variable, center, order)` computes the
Taylor polynomial of a typed expression around a typed center up to the given
order by repeated symbolic differentiation.
`quotient_engine.api.taylor_source(source, variable, center, order)` parses
the function and the center from source text first. A center of zero gives
the Maclaurin polynomial.

For each order k from 0 to n, the engine differentiates the function k times,
evaluates the derivative at the center, and divides by k! to get the
coefficient of (x - a)^k. Terms with coefficient zero are left out of the
polynomial. For example, the Maclaurin polynomial of `sin(x)` to order 5 is
`x - x^3/6 + x^5/120`, and the Taylor polynomial of `ln(x)` around 1 to order
3 is `(x - 1) - (x - 1)^2/2 + (x - 1)^3/3`.

The result is a `TaylorSeries`. `polynomial` is the polynomial AST, which the
Graph tab can plot next to the function, and `text` and `latex` are its
rendered forms. `terms` lists every order with the derivative, its value at
the center, k!, the coefficient, and the term. `steps` lists one
plain-English sentence for each of those parts, and `log` is the matching
`StepLog`.

Orders above 12 fail with `OrderTooLarge`, and negative orders fail with
`NegativeOrder`. When the function or one of its derivatives is undefined at
the center, such as `ln(x)`, `1/x`, or `sqrt(x)` around 0 for order 1 or
higher, the call fails with `Undefined`. A center that depends on the
variable fails with `InvalidCenter`. This is a typed engine API and does not
add a `quotient_call` operation.

### Explicit Curve Batch Evaluation

`plot_explicit` samples one or more explicit curves (`f(x)`, `y = f(x)`, or `f(x) = y`)
with shared slider bindings. The typed Blood API is
`quotient_engine.api.plot_explicit(expressions: [str], bindings: Map<str, f64>, options: sampler.Options)`
plus `quotient_engine.api.eval_explicit_batch_into(source, xs, mut out, bindings, mode)`.

JSON `quotient_call` accepts either a single expression string or an object:

```json
{
  "v": 1,
  "op": "plot_explicit",
  "input": {
    "expressions": ["a*x^2 + b", "y = sin(x)"],
    "bindings": { "a": 1, "b": 0 },
    "xMin": -10,
    "xMax": 10,
    "yMin": -10,
    "yMax": 10,
    "angleMode": "rad"
  }
}
```

Result shape:

```json
{ "segments": [ [ [x, y], ... ], ... ], "pointCount": 130 }
```

### Flat `f64` WASM Batch Export

`quotient_eval_batch(expr_ptr, expr_len, xs_ptr, count, out_ptr) -> i32` evaluates a UTF-8
explicit expression across `count` little-endian `f64` values at `xs_ptr` and writes `count`
`f64` y-values directly into WASM linear memory at `out_ptr`. The host owns all buffers
via `blood_alloc` / `blood_free`; repeated calls hold zero retained memory (`delta=0 B`).

Return codes:

| Code | Meaning |
| --- | --- |
| `0` | Success (`count` `f64` values written to `out_ptr`; domain gaps write IEEE 754 `NaN`/`Infinity`). |
| `-1` | Invalid pointer, length, count, or UTF-8 input. |
| `-2` | Expression parse error. |
| `-3` | Expression is not a single explicit curve `f(x)` or `y = f(x)`. |
| `-4` | Evaluation error (unbound variable, unknown function, wrong arity, or unsupported AST node). |

`quotient_eval_batch_angle(expr_ptr, expr_len, xs_ptr, count, out_ptr, angle) -> i32`
uses the same buffers and return codes. The final argument is a `u32`: `0` for
radians and `1` for degrees. Other values return `-1`. Both the core pack and
the standalone engine export this function.

## JSON contract, version 2

Wire protocol v2 is implemented by the core pack (`packs/core`) and the host
codec `ui/web/app/wire-v2.js`. The standalone engine keeps answering version 1
only. The contract follows [V2_ARCHITECTURE.md](V2_ARCHITECTURE.md), sections
14 and 15.

### Backward compatibility

- A request without `v`, or with `v: 1`, is handled exactly as version 1, and
  the response keeps `"v": 1`. The core pack returns the same bytes as the
  standalone engine for every version 1 request.
- A request with `v: 2` is a version 2 request. Any other integer `v` returns
  `UNSUPPORTED_VERSION` with the version 1 envelope.
- Requests over 32,768 bytes and requests that are not valid UTF-8 or not
  valid JSON return the version 1 error envelope.
- A version 1 operation name sent with `v: 2` is accepted as an alias of its
  `core.<name>` id.
- `quotient_version` and `quotient_pack_info` keep reporting protocol 1,
  because the pack loader accepts protocol 1 packs. Version 2 support is
  negotiated by sending `v: 2`.

### Request

```json
{
  "v": 2,
  "id": "r-17",
  "op": "core.parse",
  "input": { "source": "x^2 + 1" },
  "options": { "steps": false }
}
```

| Field | Meaning |
| --- | --- |
| `v` | Must be `2`. |
| `id` | Optional string correlation id, echoed in the response. |
| `op` | Operation id, either `<domain>.<name>` or a version 1 alias. |
| `input` | `{ "source": "..." }` or `{ "tree": { ... } }`, never both. A plain string is accepted as source. |
| `options` | Optional object of operation settings. |
| `args` | Optional alias of `options`. Sending both is `INVALID_REQUEST`. |

`input.tree` is the JSON tree written by `toTree` in
`ui/web/app/math-serialize.js`: the document root row, or a document with a
`root` member. The core pack decodes it with the same rules as
`toEngineSource`, so a tree and its serialized source give the same result.
An empty slot returns `INCOMPLETE_INPUT`, and `error.slot` names the slot
with the editor path key, for example `0.numerator`.

The core pack answers `version`, `parse`, `format`, `classify`, `record_steps`,
`evaluate`, `eval_batch`, and `matrix`, with or without the `core.` prefix. Other operation ids
return `UNKNOWN_OP` from the core pack until their domain pack exists.

### Response

```json
{
  "v": 2,
  "id": "r-17",
  "ok": true,
  "result": { "kind": "expression", "statements": 1, "text": "x^2 + 1", "latex": "x^{2} + 1" },
  "steps": [],
  "error": null
}
```

`id` is `null` when the request had none.

### Typed results

Every successful result starts with `kind`, one of nine tags.

| Kind | Fields |
| --- | --- |
| `expression` | `text`, `latex`, and `statements` for `parse`. |
| `equation_set` | `variable`, `solutions` (list of `{ text, latex }`). |
| `interval` | `text`, `latex`, `lower` and `upper` (`{ value, latex, closed }`, `value: null` when unbounded). |
| `matrix` | `rows`, `cols`, `entries` (rows of `{ text, latex }`), `text`, `latex`. |
| `vector` | `orientation` (`row` or `column`), `entries` (list of `{ text, latex }`). |
| `set` | `elements` (list of `{ text, latex }`), `text`. |
| `truth_table` | `variables`, `rows` (list of `{ inputs, result }` with booleans). |
| `plot` | `shape` (`explicit`, `implicit`, `parametric`, `polar`, `inequality`) plus the plot payload. |
| `text` | `text`, plus operation fields. |

In the core pack, `parse` and `format` return `expression`, or `matrix` when
the input is a single matrix literal. `version`, `classify`, and
`record_steps` return `text`. For `classify`, the version 1 `kind` field
(the graph shape) moves to `shape`.

### Errors

```json
{
  "v": 2,
  "id": "r-18",
  "ok": false,
  "result": null,
  "steps": [],
  "error": {
    "code": "PARSE_ERROR",
    "kind": "UnexpectedToken",
    "message": "Expected expression",
    "start": 4,
    "end": 5,
    "span": { "start": 4, "end": 5 },
    "slot": null,
    "pack": "core",
    "retryable": false
  }
}
```

The error keeps the version 1 fields `code`, `kind`, `message`, `start`, and
`end`. `span` repeats `start` and `end`. `slot` names the empty editor slot
for `INCOMPLETE_INPUT` and is `null` otherwise. `pack` names the producer
(`core`, or `host` for errors raised by the JS codec). `retryable` is false
for pack errors. Version 2 adds `INCOMPLETE_INPUT` to the version 1 codes.

### Golden pairs

These pairs are checked against the compiled core pack by
`ui/web/app/tests/wire-v2.test.mjs` from
`ui/web/app/tests/wire-v2.golden.json`.

| Case | Request | Response |
| --- | --- | --- |
| v1 parse stays v1 | `{"v":1,"op":"parse","input":"x^2 + 1"}` | `{"v":1,"ok":true,"result":{"statements":1,"text":"x^2 + 1","latex":"x^{2} + 1"},"steps":[],"error":null}` |
| v2 parse from source | `{"v":2,"id":"r-17","op":"core.parse","input":{"source":"x^2 + 1"}}` | `{"v":2,"id":"r-17","ok":true,"result":{"kind":"expression","statements":1,"text":"x^2 + 1","latex":"x^{2} + 1"},"steps":[],"error":null}` |
| v2 parse from tree | `{"v":2,"op":"parse","input":{"tree":{"type":"row","children":[{"type":"sup","base":{"type":"row","children":[{"type":"token","kind":"identifier","value":"x"}]},"upper":{"type":"row","children":[{"type":"token","kind":"number","value":"2"}]}},{"type":"token","kind":"operator","value":"+"},{"type":"token","kind":"number","value":"1"}]}}}` | `{"v":2,"id":null,"ok":true,"result":{"kind":"expression","statements":1,"text":"x^2 + 1","latex":"x^{2} + 1"},"steps":[],"error":null}` |
| v2 matrix literal | `{"v":2,"op":"core.parse","input":{"source":"[[1, 2], [3, 4]]"}}` | `{"v":2,"id":null,"ok":true,"result":{"kind":"matrix","rows":2,"cols":2,"entries":[[{"text":"1","latex":"1"},{"text":"2","latex":"2"}],[{"text":"3","latex":"3"},{"text":"4","latex":"4"}]],"text":"[[1, 2], [3, 4]]","latex":"\\begin{bmatrix}1 & 2 \\\\ 3 & 4\\end{bmatrix}"},"steps":[],"error":null}` |
| v2 format alias | `{"v":2,"op":"format","input":"(x+1)/2"}` | `{"v":2,"id":null,"ok":true,"result":{"kind":"expression","text":"(x + 1) / 2","latex":"\\frac{x + 1}{2}"},"steps":[],"error":null}` |
| v2 classify | `{"v":2,"op":"core.classify","input":{"source":"y = a*x^2 + b"}}` | `{"v":2,"id":null,"ok":true,"result":{"kind":"text","shape":"explicit","dependentVar":"y","independentVar":"x","freeParams":["a","b"]},"steps":[],"error":null}` |
| v2 version | `{"v":2,"op":"version","input":{"source":""}}` | `{"v":2,"id":null,"ok":true,"result":{"kind":"text","engine":"1.0.0","protocol":1},"steps":[],"error":null}` |
| v2 parse error | `{"v":2,"id":"r-18","op":"core.parse","input":{"source":"2 + * 3"}}` | `{"v":2,"id":"r-18","ok":false,"result":null,"steps":[],"error":{"code":"PARSE_ERROR","kind":"UnexpectedToken","message":"Expected expression","start":4,"end":5,"span":{"start":4,"end":5},"slot":null,"pack":"core","retryable":false}}` |
| v2 unknown operation | `{"v":2,"op":"algebra.solve","input":{"source":"x = 1"}}` | `{"v":2,"id":null,"ok":false,"result":null,"steps":[],"error":{"code":"UNKNOWN_OP","kind":"","message":"Unknown operation","start":0,"end":0,"span":{"start":0,"end":0},"slot":null,"pack":"core","retryable":false}}` |
| v2 incomplete tree | `{"v":2,"op":"core.parse","input":{"tree":{"type":"row","children":[{"type":"frac","numerator":{"type":"row","children":[{"type":"placeholder"}]},"denominator":{"type":"row","children":[{"type":"token","kind":"number","value":"2"}]}}]}}}` | `{"v":2,"id":null,"ok":false,"result":null,"steps":[],"error":{"code":"INCOMPLETE_INPUT","kind":"","message":"Structured input has an empty slot","start":0,"end":0,"span":{"start":0,"end":0},"slot":"0.numerator","pack":"core","retryable":false}}` |
| v2 source and tree together | `{"v":2,"op":"core.parse","input":{"source":"x","tree":{"type":"row","children":[]}}}` | `{"v":2,"id":null,"ok":false,"result":null,"steps":[],"error":{"code":"INVALID_REQUEST","kind":"","message":"Input holds source or tree, not both","start":0,"end":0,"span":{"start":0,"end":0},"slot":null,"pack":"core","retryable":false}}` |
