# Expression trees

The [AST](../engine/src/ast.blood) records symbolic expressions without parsing,
simplifying, or evaluating them. It keeps exact rationals, binary64 leaves,
symbols and named constants distinct. Add and multiply store ordered lists.
Divide and power own two boxed operands; negate owns one. Divide has an explicit
variant so a quotient is not rewritten as a product with a reciprocal.

Calls store a name and ordered arguments. Relations store an operator and two
operands. Derivatives store their subject, coordinate name and order. Integrals
store integrand, coordinate and optional bounds. Limits store their body,
coordinate, target and approach side. Matrices store rectangular rows; piecewise
expressions store ordered value/condition pairs and an optional default.

Use the checked [operations](../engine/src/ast_ops.blood) to clone or compare
trees and collect free names. Equality is structural: order is significant and
float leaves compare their bits, including signed zero and NaN payloads. Free
names are listed once in first occurrence order. A definite integral or limit
binds its coordinate only in its body, not in bounds or targets. Derivatives
don't introduce a binder. An indefinite integral leaves its coordinate free.
Validation borrows each box before any owned copy; checked reads and clone use
Blood's Box.get to return separate owned children.

The [formatters](../engine/src/ast_format.blood) preserve arithmetic precedence
and use braces for LaTeX fractions and exponents. LaTeX escapes symbol names.
Formatting is for display, not a promise that a future parser reproduces the
identical tree. Operations fail with a typed error rather than rendering or
copying past their limits: depth 64, 4,096 nodes/row slots, 16 KiB of names,
and 128 KiB per formatted output. An empty box or ragged matrix is also rejected.

Run `bash scripts/check-engine.sh` with the pinned Blood compiler to execute
the [native AST fixtures](../engine/src/ast_tests.blood) along with the other
engine checks. The existing production WASM smoke still exposes only its
version ABI.
