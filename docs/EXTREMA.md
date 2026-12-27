# Viewport local extrema

`quotient_engine.api.find_extrema(source, options)` finds the local minima
and maxima of one explicit curve inside the active viewport.

## Curves

The row can be a bare expression in `x`, such as `x^3 - 3x`, or an
equation that isolates `y`, such as `y = x^2` or `x^2 = y`. Implicit
rows, inequalities, equations that isolate `x`, coordinate pairs, and rows
with domain restrictions are rejected with `EXTREMA_SHAPE`.

## Method

1. Sample the curve on a uniform grid across `[xMin, xMax]`. Undefined
   values become gaps.
2. Estimate the derivative at interior grid points with a central finite
   difference. A stencil that touches a gap, or that jumps like a pole or a
   discontinuity, is treated as undefined.
3. Walk the derivative samples and bracket each sign change, skipping flat
   runs where the slope is zero.
4. Refine each bracket with a golden-section search: minimise the curve for
   a minimum, maximise it for a maximum.
5. Confirm each candidate against points on both sides. Inflection points
   such as `x^3` at `x = 0`, flat stretches, and poles such as `1/x`
   near `x = 0` fail this check and are dropped.
6. Drop repeats within `1e-6 * max(1, xMax - xMin)` and sort the rest from
   left to right. Points outside `[yMin, yMax]` are not reported.

## Options

| Field | Default | Meaning |
| --- | --- | --- |
| `xMin`, `xMax` | -10, 10 | Viewport x range, finite and increasing |
| `yMin`, `yMax` | -10, 10 | Viewport y range, finite and increasing |
| `samples` | 256 | Base intervals across x, from 16 to 4096 |
| `mode` | `rad` | `rad` or `deg` for trigonometric calls |
| `vars` | `{}` | Slider values by name |

## Wire operation

`find_extrema` takes a bare curve, or a JSON object string with an
`expr` field and the options above, in `input`.

```json
{ "v": 1, "op": "find_extrema", "input": "{\"expr\":\"x^3 - 3x\",\"xMin\":-3,\"xMax\":3}" }
```

The result lists each point with its kind and the total count:

```json
{ "extrema": [
  { "x": -1, "y": 2, "kind": "maximum" },
  { "x": 1, "y": -2, "kind": "minimum" }
], "count": 2 }
```

## Errors

| Code | Cause |
| --- | --- |
| `INVALID_JSON` | The object input is not valid JSON |
| `INVALID_REQUEST` | Missing `expr`, unknown or duplicate key, or a bad field type |
| `PARSE_ERROR` | The curve does not parse |
| `EXTREMA_SHAPE` | The row is not an explicit curve in x |
| `INVALID_OPTIONS` | Viewport axes or sample count out of range |
| `EVALUATION_ERROR` | The curve cannot be evaluated, for example an unbound slider |
