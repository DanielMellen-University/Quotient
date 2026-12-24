# Exact univariate polynomials

`quotient_engine.polynomial` works over the existing reduced `Rational`
type. It is an internal algebra module, not a solver, numerical evaluator
or exported native/WASM API.

## Representation and operations

`Poly.new([a0, a1, ...])` stores coefficients from the constant term up.
Only trailing zeros are removed; a missing coefficient is exactly zero.
The zero polynomial is empty and has no degree. The variable is implicit:
use the same target for expressions that will be combined.

- `poly_add`, `poly_sub` and `poly_mul` use exact coefficient arithmetic.
- `poly_div_rem(p, d)` returns `(q, r)`. For nonzero `d`, the result
  satisfies `p = q*d + r`, and `r` is zero or has smaller degree than
  `d`. Division by the zero polynomial is an error.
- `poly_deriv` computes the formal derivative.
- `poly_monic` divides a nonzero polynomial by its leading coefficient
  and leaves zero unchanged. `poly_gcd` returns the monic Euclidean GCD;
  `gcd(0, 0)` is zero.

For example, division of `x^3 - 1` by `x - 1` produces quotient
`x^2 + x + 1` and remainder `0`. The GCD of `x^2 - 1` and
`x^2 - 2x + 1` is `x - 1`.

## AST conversion and domain

`poly_from_ast(expr, name)` accepts exact rational coefficients, the
named variable, addition, unary negation, products, nonnegative integral
powers, and division or reciprocals of nonzero exact constants.
It has no ambient bindings; another name, approximate coefficients,
and calls are rejected. A denominator that reduces to a nonzero
constant is allowed, but a nonconstant denominator is not canceled,
even in `x/x` or under multiplication by zero. Explicit zero
denominators and the zero polynomial to power zero are errors.
As a formal polynomial convention a nonzero polynomial to exponent zero
is the unit polynomial. Conversion does not infer or discard restrictions
stored separately from the expression in a parsed statement.

`poly_to_ast(p, name)` uses the canonical AST ordering and emits exact
coefficients without zero terms; it does not approximate a value.

## Bounds and verification

Degree and absolute exponent are capped at 64. A coefficient numerator
or denominator is capped at 2,048 bits and a stored polynomial has a
32,768-bit cumulative coefficient budget. A top-level operation shares a
65,536-step budget for relevant AST visits and exact coefficient
operations; the AST's own structural and name limits also apply.
Exceeding a bound returns an error rather than a partial or rounded
polynomial.

Tests exercise the real parser, canonical AST round trips and undefined
denominators, as well as 100 seeded rational pairs. Every pair checks
exact reconstruction and a strictly smaller nonzero remainder degree.
