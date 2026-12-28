# Release verification

This page records the pre-release bug bash, the error-message audit, and
the clean-checkout and Linux desktop build results.

## Error-message audit

User-facing errors are formatted in `ui/`. The engine is unchanged, so the
engine WASM size stays at 954,633 raw bytes (budget 955,000) and 343,329
gzip bytes (budget 345,000).

`ui/error_messages.blood` rewrites engine parser and router messages into
plain sentences before they reach the screen. It covers:

- The live math input hint under the shared math bar, including the
  expression rail rows.
- Solve tab results, including calculus requests typed into the Solve tab.
- Calculus actions run from the command palette.
- The Solve to Graph link used by split-screen mode, which now shows the
  specific failure instead of a generic message.

Examples of the rewrites:

| Engine message | Shown to the user |
|---|---|
| `Expected expression` | Something is missing here. Add a number, variable, or expression. |
| `Unclosed parenthesis` | A parenthesis is not closed. Add the missing ). |
| `Invalid character` | This character is not supported in math input. Remove it or replace it with a math symbol. |
| `order` | That order is outside the supported range. Use a derivative order from 1 to 12, or a series order from 0 to 10. |
| `ODE` | This differential equation is not supported yet. Try a first-order equation such as y' = x + y. |
| `undef` | The expression is undefined at that point. Try a different point. |

Other panels had short lowercase messages, which now read as sentences:
the area overlay integral readout, the viewport bounds fields, the
tangent explorer, the Taylor slider, the regression fit degree, the
slider bounds editor, and the lightweight input status text. The web
shell now shows a plain explanation when startup fails, and keeps the
original browser message in the console.

### Bug found and fixed

The Solve tab treated calculus requests such as `diff(x^2, x)`,
`int(x)`, `limit(sin(x)/x, x, 0)`, and `y' = y` as plain expressions and
echoed them back as a simplified result. With the Auto action, the Solve
tab now sends requests that the engine recognizes as calculus to the
calculus router, so they are computed or report a specific error.

### Audit tests

`ui/error_messages_tests.blood` checks the rewritten messages and runs
the user-facing error paths for empty input, syntax errors, unbalanced
parentheses, unknown functions, division by zero, domain errors,
singular and non-square matrices, unsupported integrals and series,
invalid derivative orders, invalid bounds, slider bounds, share links,
and the tangent explorer. One test walks every audited path and fails if
a message does not read as a sentence or still contains an internal
label such as `ODE`, `undef`, or `int_a^b`.

`scripts/check-ui.sh` requires all 17 audit tests to run and pass.
