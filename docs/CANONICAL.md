# Canonical expression form

`quotient_engine.ast.canonicalize` returns a bounded plain AST. It is a
symbolic scalar rewrite, not numerical evaluation, an equality solver,
or a proof that expressions are defined. No native or WASM ABI changes.

## Rules

- Flatten scalar addition and multiplication before folding and sorting.
  Subtraction is a signed addend, and division uses a power of −1 for
  the denominator. Bare numerical factors and addends fold exactly as
  reduced rational numbers. Bounded integer powers of exact rational
  bases also fold when defined. Non-integer or larger powers remain
  symbolic.
- Numbers precede constants, variable names, powers and calls. Exact
  rationals compare by their value; approximate numeric leaves compare by
  their bits using a monotonic key for ordered values. Powers with exact
  exponents sort by increasing degree before structural ties. Call names,
  arguments and remaining shape fields are compared lexically or
  structurally; argument order, relation direction, matrix entries and
  piecewise case order remain significant.
- Scalar variables are treated as scalar expressions in this pass. A
  visible float, infinity, matrix, relation or piecewise node shields its
  surrounding arithmetic from reassociation or reciprocal lowering.
  This avoids changing explicit matrix order or floating evaluation
  grouping. The pass does not infer result types for unknown names.
- Keep values needed to preserve the domain. `a/0` remains an expression
  with an undefined reciprocal and `0^-1` and `0^0` stay symbolic.
  `0*(1/x)` retains the reciprocal. There is no cancellation, expansion,
  solver evaluation, or combination of like symbolic terms.
- `canonical_text` converts reciprocal factors back to fractions and
  renders signed sums as subtraction for display. This projection does
  not change the normalized tree or comparator.

## Bounds and tests

The existing AST depth, node and name limits apply before rewriting and
to the result. The canonical pass additionally limits components to
4,096 bits, aggregate input/output rational bits to 131,072, flattened
groups to 1,024 operands, and folded integer powers to magnitude 64.
Exceeded resource limits are reported without rounding. The native
suite exercises the real parser, the ticket’s commutative examples,
exact rational folding, ordering laws, idempotence and undefined inputs.
