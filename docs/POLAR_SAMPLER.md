# Polar curve sampler

`quotient_engine.polar.sample(source, options)` samples a polar row
`r = f(theta)` and projects it to Cartesian polylines. The source can be a
bare radius expression such as `2*cos(3*theta)`, or an equation with `r`
isolated on either side, such as `r = 1 + sin(theta)`. Coordinate pairs,
inequalities, domain restrictions in braces, and a lone `r` are rejected
with `NotPolar`; malformed math returns `Parse`.

Each sample evaluates the radius with `theta` bound to the current
parameter and any slider values from `Options.variables`. The point is
`(r*cos(theta), r*sin(theta))`. A negative radius reflects the point
through the origin, which is how rose petals on the opposite side appear.
The angle unit comes from `Options.mode`. In degree mode the evaluator
reads trigonometric arguments as degrees, and the projection converts
`theta` to radians first.

## Range and defaults

`Options.new()` leaves `theta_min` and `theta_max` unset. The sampler then
uses one full turn: `[0, 2*pi]` in radians or `[0, 360]` in degrees. A
caller can set either end; an unset end keeps its default. The range must be
finite with `theta_min` below `theta_max`, otherwise the call fails with
`InvalidRange`.

The default grid has 72 base intervals. Budgets default to 2,048 points,
4,096 evaluations and ten subdivision levels, with hard limits of 512 base
intervals, 8,192 points, 16,384 evaluations and depth 16. The viewport
(`[-10, 10]` on both axes by default) only sets the scale for flatness and
turn tests; points outside it are still returned.

## Adaptive refinement and breaks

The sampler starts from a uniform theta grid and inspects the midpoint of
each interval. It subdivides when the midpoint strays from the chord by more
than `chord_tolerance` (0.001 of the viewport), when the direction turns by
more than `turn_tolerance` (0.1 radians), or when the interval looks like an
asymptote.

A sampled radius that is NaN or infinite, or whose projection overflows,
breaks the polyline. Between samples, an asymptote such as `r = tan(theta)`
shows up as a midpoint far off the chord, as a midpoint radius much larger
than both endpoints, or as a radius sign change while the radius is far from
the origin. The sampler keeps subdividing such intervals and, when it cannot
split further, starts a new segment instead of drawing a chord across the
gap. Two consecutive emitted points with opposite radius signs, at least one
far outside the viewport, also start a new segment. A sign change through
zero, as between rose petals, stays joined.

These are numerical heuristics. A narrow spike that falls between all probes
can be missed, and a finite budget can stop refinement early. The result
reports point, evaluation and depth limit flags.

## API and wire

`quotient_engine.api.plot_polar(source, options)` is the typed entry point.

The `plot_polar` wire operation takes either a bare polar row as `input`, or
a JSON object encoded in the `input` string:

```json
{ "v": 1, "op": "plot_polar", "input": "{\"expr\": \"r = a*cos(3*theta)\", \"mode\": \"deg\", \"vars\": {\"a\": 2}}" }
```

Object keys: `expr` (required string), `thetaMin`, `thetaMax`, `mode`
(`"rad"` or `"deg"`), `vars` (object of finite numbers), `xMin`, `xMax`,
`yMin`, `yMax`, `baseIntervals`, `maxPoints`, `maxEvaluations`,
`maxDepth`, `chordTolerance`, `turnTolerance`. Unknown or duplicate keys
are rejected.

The result object holds `segments`, a list of polylines whose points carry
`x`, `y`, `theta` and `r`, plus `thetaMin`, `thetaMax`, `pointCount`,
`evaluationCount`, `pointLimitReached`, `evaluationLimitReached` and
`depthLimitReached`.

Errors: `INVALID_JSON` for a malformed JSON object input, `INVALID_REQUEST`
for bad option shapes or unknown keys, `PARSE_ERROR` for malformed math,
`POLAR_ERROR` for a row that is not polar, `INVALID_RANGE`,
`INVALID_OPTIONS`, and `EVALUATION_ERROR` for an unbound slider or an
unknown function.
