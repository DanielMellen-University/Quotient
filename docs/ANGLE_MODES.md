# Radians and degrees

Open **Math keyboard** and choose the **Numeric keypad** tab to switch between
**Radians** and **Degrees**. Radians is the default. The selected mode applies to
Solve and Graph, stays selected for the browser session, and updates the displayed
result and plot when it changes. While degrees is active, the keyboard button and
the graph show a degrees indicator.

## Numerical evaluation

- In degrees, `sin`, `cos`, `tan`, `csc`, `sec`, and `cot` read their arguments as
  degrees. Inverse trigonometric functions return degrees. For example,
  `sin(30) = 0.5` and `asin(0.5) = 30`.
- Hyperbolic functions and their inverses do not change with the angle mode.
- An explicit degree sign, such as `sin(30°)`, always denotes degrees. It is
  converted once in radians and not converted again in degrees. The degree key in
  the Basic keyboard tab follows the same rule.
- Polar angles use the selected unit for both the radius expression and the
  direction of the point. The default polar range is one full turn:
  0 to 2*pi in radians, or 0 to 360 in degrees.
- The parametric variable `t` is passed through unchanged. Only trigonometric
  functions apply the selected mode. The default range is 0 to 2*pi in radians
  and 0 to 360 in degrees. An explicit `tMin` and `tMax` are used as given.

## Symbolic results in the browser

In degrees, Auto and Simplify evaluate closed numerical expressions that contain
trigonometry or degree signs, using any slider values, and label the result
**Degrees**. An undefined numerical result, including `tan(90)`, is shown as an
error.

Symbolic trigonometry and calculus use radian identities, such as
`d/dx sin(x) = cos(x)`. In degrees, the browser asks the user to switch to radians
instead of showing a symbolic trigonometric result, solving a trigonometric
equation, or showing derivative or integral steps involving trigonometry.
Expressions that do not involve trigonometry keep their usual symbolic behavior.

Graph this plots the original trigonometric expression in degrees without adding
solution marks from the radian solver. Curve root and extrema actions calculate
numerical values within the current view.

## Wire protocol

A request without an angle mode uses radians. Supported values are `rad` and
`deg`; other values return an error.

| Version 1 operation | Input with an angle mode |
| --- | --- |
| `evaluate` | JSON object encoded as a string: `{"expression":"sin(30)","angleMode":"deg"}` |
| `eval_batch` | JSON object encoded as a string: `{"expression":"sin(x)","xs":[0,30,90],"angleMode":"deg"}` |
| `plot_explicit`, `plot_parametric`, `plot_implicit`, `find_roots` | Object: `{"expression":"...","angleMode":"deg"}` |
| `poi` | The usual `poi` object with `angleMode` |
| `plot_polar` | JSON object encoded as a string: `{"expression":"r = sin(theta)","angleMode":"deg"}` |
| `plot_inequality`, `find_extrema` | JSON object encoded as a string: `{"expr":"...","mode":"deg"}` |

`evaluate` returns `{"value": ...}`. `eval_batch` accepts up to 10,000 sample
values and returns `{"values": [...]}`, with `null` for values that are not
finite. Both accept an optional `bindings` object with at most 64 slider values.
Results are rounded to remove floating point noise below about 12 significant
digits.

`plot_explicit` also accepts the `expressions` array for piecewise and other
explicit curves. In version 2, set `"options": {"angleMode": "deg"}` or the
equivalent `args` field on `core.evaluate`, `core.eval_batch`, and the graph
operations above. If the input also specifies a different mode, the request is
rejected.

The core pack and standalone engine export
`quotient_eval_batch_angle(expr_ptr, expr_len, xs_ptr, count, out_ptr, angle) -> i32`.
It has the same buffer and error contract as `quotient_eval_batch`, which always
uses radians. `angle` is `0` for radians or `1` for degrees; any other value
returns `-1`.
