# Inequality regions

`quotient_engine.api.plot_inequality(source, options)` plots one inequality
row and returns a `Region`.

## Forms

A row is explicit in y when one side is the bare variable `y` and the other
side does not use `y`, such as `y < 2x + 1` or `2x + 1 >= y`. It is explicit
in x when one side is the bare variable `x` and the other side does not use
`x`, such as `x >= y^2`. Every other inequality, such as `x^2 + y^2 <= 4`
or `x*y >= 1`, is implicit.

## Result

- `segments`: boundary polylines. Explicit boundaries are sampled on a
  uniform grid of `base_intervals` intervals across the independent axis,
  and non-finite values split the polyline. Implicit boundaries come from
  marching squares on the sign of `left - right` over the viewport grid.
  Saddle cells use the sign at the cell center to choose which corners to
  join. Cells with a non-finite corner are skipped.
- `strict`: true for `<` and `>`, whose boundary is dashed, and false for
  `<=` and `>=`, whose boundary is solid.
- `fill`: `below`, `above`, `left`, or `right` for explicit rows, and `mask`
  for implicit rows.
- `mask`: for implicit rows, one entry per grid cell in row-major order with
  row 0 at `y_min`. `0` is outside, `1` is inside, and `2` is undefined
  because the center is not finite. Explicit rows return an empty mask.

`quotient_engine.inequality.contains(region, x, y)` and
`quotient_engine.api.inequality_contains(source, x, y, options)` return
`Inside`, `Outside`, or `Undefined`. A point is undefined when either side
is not finite there, for example `sqrt(x)` at a negative x.

`Options.new()` uses the viewport `[-10, 10]` on both axes, 32 by 32 cells,
48 base intervals, radians, and no slider bindings. Set `variables` to bind
sliders. Grid sizes range from 1 to 128 cells per axis.

## Wire operation

`plot_inequality` takes a bare inequality row, or a JSON object string with
`expr` and optional `xMin`, `xMax`, `yMin`, `yMax`, `columns`, `rows`,
`baseIntervals`, `mode` (`rad` or `deg`), `vars` (slider values), and
`query` (`[x, y]`). The result has `form`, `relation`, `strict`, `boundary`
(`dashed` or `solid`), `fill`, `segments` of `{"x": ..., "y": ...}` points,
`columns`, `rows`, `mask`, and `undefinedCells`. When `query` is given, the
result adds `query` with `inside`, `outside`, or `undefined`.

Errors use `PARSE_ERROR`, `INEQUALITY_ERROR` for rows that are not
inequalities, `INVALID_OPTIONS`, `INVALID_REQUEST`, `INVALID_JSON`, and
`EVALUATION_ERROR` for unbound sliders.
