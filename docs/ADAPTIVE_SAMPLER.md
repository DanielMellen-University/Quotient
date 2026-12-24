# Adaptive explicit-curve sampling

`quotient_engine.sampler.sample(expr, options)` samples an already-parsed,
bounded scalar `y = f(x)` expression. It supplies the variable `x` to the
numeric evaluator and returns `Curve.segments`, a list of nonempty ordered
polylines. Points contain only finite coordinates; a singleton is allowed
when there is one verified point but not enough evidence to draw a line.
Numeric domain failures (NaN or infinity) give gaps; a typed evaluator error,
such as an unknown symbol or unsupported expression, is returned to the caller.

`Options.new(x_min, x_max)` defaults to a vertical viewport of `[-10, 10]`,
radians, 48 uniform base intervals, and at most 2,048 emitted points,
4,096 evaluations and eight levels of subdivision. Both viewport axes must
have a positive, finite span. Callers can lower resource limits, select degree
mode, or configure the grid and tolerances up to the hard limits in
`sampler.blood` (512 base intervals, 8,192 points, 16,384 evaluations and a
depth of 16). The default midpoint tolerance is 0.002 of the viewport height.
The default slope-angle tolerance is 0.12 radians, computed after scaling
horizontal and vertical coordinates by their viewport spans.

The sampler probes a uniform grid including both endpoints before adding
adaptive work. It skips rounded duplicate x values, checks each representable
midpoint, and subdivides for midpoint deviation, changes in slope angle, or
evidence of a domain boundary or vertical pole. It preserves remaining base
and sibling midpoint probes when dividing its evaluation budget. A consumed
point budget can truncate the visible curve; when a midpoint cannot be
evaluated because the evaluation budget is spent, the sampler does not draw an
unverified chord. Counters and limit flags report emitted points and calls to
the numeric evaluator, including nonfinite results, and when a limit kept it
from doing more work. There is no host or clock dependency.

A sampled NaN or infinity always breaks the polyline. For poles between
samples, the sampler also breaks unresolved jumps with both a material endpoint
swing and substantial midpoint overshoot. This check compares differences
against the viewport height rather than classifying the endpoint signs or
positions relative to its center. An especially large swing needs a smaller
overshoot, but steepness or bowing alone does not cause a break. For a smaller
endpoint swing, an exceptionally distant midpoint can still indicate a pole
if the slope turns sharply and the already-sampled neighbors support the
abrupt jump rather than a continuous turnaround. This does not use more
evaluations. An unresolved same-side spike entirely beyond the viewport is
an additional conservative case.
A full-height jump between neighboring representable x values is left
disconnected when there is no midpoint to inspect. These are conservative
numerical heuristics, not a proof of continuity: a narrow feature that falls
between all probes can be missed, especially on an aliased or wholly nonfinite
interval. At finite budgets the sampler can also omit a genuinely continuous
steep chord. Increase the base grid or adapt the viewport when more detail is
needed; no finite point sampler can find all discontinuities.

The native fixtures cover `1/x`, `tan(x)`, `sqrt(x)`, and `sin(1/x)`,
including finite order, domain boundaries, separate pole branches, and
independent output and evaluation caps. This is an engine-only module, with
no UI or production ABI changes.

Use `bash scripts/check-sampler-wasm.sh [COMMIT]` to run the four sampler
fixtures against a temporary WASM build of the parser and sampler with the
pinned toolchain. It asserts that the fixture has no host imports without
requiring a sampler export in the production ABI. The engine
check also runs the sampler native test file by path, and invokes the WASM
fixture in `--source-tree` mode on the checked-out revision.
