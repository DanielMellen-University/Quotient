# Symbolic expression parser

The Blood entry point is `quotient_engine.parser.parse(source)`. It returns
`Result<Parsed, ParseError>`. A successful result always has at least one
statement, in source order. Each statement holds an owned `Expr` and an
ordered list of conjunctive restriction relations; plain statements have no
restrictions. Parsing neither evaluates expressions nor looks up, dispatches,
or invokes function names.

## Syntax

From strongest to weakest: postfix factorial, right-associative power,
prefix signs, multiplication/division/juxtaposition, addition/subtraction,
and relations. Explicit and implicit multiplication share left-associative
precedence with division, so `1/2x` means `(1/2)*x`. Parentheses override
precedence. Factorial is a symbolic `Call("factorial", …)`; subtraction is
an addition with a symbolic negative operand. The unsupported spelling
`!=` is rejected rather than interpreted as factorial followed by equality;
write `n! = x` for that equality.

`f(x+1)` is a call because a nonconstant identifier touches `(`.
With intervening whitespace, `f (x+1)` is multiplication. Constants
`pi`, `e`, `i`, and `inf` are not function names; `pi(x)` is also
multiplication. Identifier tokens are not split, and adjacent bare numeric
tokens are not joined implicitly. The lexer normalizes symbols such as
`π`, `√`, `−`, `×`, and `≤` before parsing. Numeric tokens are
canonical exact rationals, including decimal and scientific forms.

A trailing brace list is one domain restriction, e.g.
`x^2 {0 <= x <= 3}`. The two ordered bound comparisons have separately
owned AST operands. Restrictions can combine comparisons with `and` and `or`,
as in `x^2 {x > 0 and y > 0}`. Top-level
commas separate statements, as in `x + y = 3, x - y = 1`; commas inside a
call or matrix stay in their nesting level. Matrices are nonempty,
rectangular lists of nonempty rows, as in `[[1, 2], [3, 4]]`, and each
cell is an expression.

## Piecewise expressions and conditions

An ordered chain such as `1 < x <= 3` is the conjunction of its adjacent
comparisons. Equality chains and comparisons applied to parenthesized
relations are rejected. `and` binds more tightly than `or`; the symbols
`∧` and `∨` are also accepted. A standalone braced condition such as
`{x > 0 and y > 0}` returns that condition as the expression.

Brace cases list a value followed by `if` and a condition, with an optional
final `otherwise` value:
`{-1 if x < 0; 0 if x = 0; 1 otherwise}`. Branches may be separated by
semicolons or commas. Desmos syntax puts the condition first, followed by a
colon and the value. Its final fallback has no condition:
`{x < -1: -1, -1 <= x <= 1: x, 1}`.

The same nodes are produced by the formatted form
`piecewise(-x if x < 0; x otherwise)` and the editor form
`piecewise(-x, x < 0, x)`. The first matching branch is evaluated; unused
branches are not evaluated. Without a matching branch or fallback, the value
is undefined. `plot_explicit` splits piecewise and restricted curves at their
boundaries and returns `endpoints`, each with a `closed` flag.

## Logic, sets, and quantifiers

Logic and set operators are infix words or symbols. From loosest to tightest:
`implies` (`->`, the right arrow, the double right arrow), then `or` and `xor`,
then `and`, then membership and subset relations (`in`, `notin`, `subset`,
`subseteq`, `superset`, `superseteq` and their symbols), then `union`, then
`intersection`. `not` and `complement` are prefix operators. Each parses to a
call node named after the operator, such as `and(x, y)` or `in(x, A)`.

A brace group without a relation, colon, `if`, or `otherwise` is a set literal
and parses to `set(...)`. `{}` is the empty set literal, and `emptyset` and the
empty set symbol parse to `emptyset()`. A brace group with a relation stays a
piecewise expression or condition, and a brace group after an expression stays
a domain restriction, where `and` and `or` keep their earlier meaning.

The double-struck letters for R, C, N, Z, and Q parse to `numberset(R)` and so
on. The plain letters stay ordinary variables.

A statement may start with `forall` or `exists`, or their symbols, followed by
a variable, an optional `in` domain, and an optional comma. The quantifier
applies to the rest of the statement, and the comma after it does not split
the statement list. Nested quantifiers are allowed.

A combining macron after an expression parses to `conjugate(...)`, and a
combining right arrow above parses to `vector(...)`.

LaTeX output uses the matching symbols, `\left\{...\right\}` for sets,
`\mathbb{}` for number sets, `\overline{}` for the conjugate bar, and
`\vec{}` for the vector arrow. Text output keeps the call form.

## Mixed numbers, degrees, rounding, and arrows

An integer followed by whitespace and a numeric fraction, such as \`2 3/4\`,
is a mixed number and parses as the sum of the whole part and the fraction.
A leading minus applies to the whole mixed number. \`2 * 3/4\` and
\`2(3)/(4)\` remain multiplication. The structured editor writes a mixed
number with the separating space.

A postfix degree sign converts its operand to radians, so \`30°\` parses as
\`30 * (pi / 180)\`. Operations that rewrite degree signs for the selected
angle mode still do so before parsing. \`!\` is the factorial postfix.
\`⌊x⌋\` and \`⌈x⌉\` parse as \`floor(x)\` and \`ceil(x)\`; each opening
bracket must match its closing bracket.

Limits accept \`→\` and \`->\` in subscript form, as in \`lim_{x→0} x\`, in
linear form, as in \`lim x → 0 x\`, and in \`limit(x, x → 0)\`. A top-level
statement that updates a variable or an indexed element with a numeric,
arithmetic, or function value is an action: \`a → a + 1\` parses as
\`action(a, a + 1)\`. Other arrows, including \`⇒\` and \`implies\`, keep
their logical meaning.

## Vectors, matrix indexes, transpose, and inverse

A row vector is a 1 by n matrix and a column vector is an n by 1 matrix.
`row(a, b, c)` and `[[a, b, c]]` both make a row vector.
`column(a, b, c)` and `[[a], [b], [c]]` both make a column vector.
Formatting writes all of these as nested bracketed matrices. Vector
constructors need at least one entry; `row()` and `column()` remain
empty generic calls. Matrix entries are kept as written, including symbolic
expressions such as `x + x` and fractions such as `2/4`, so later
symbolic matrix operations receive the original entries.

A flat bracketed expression such as `[a, b]` is not a vector. The
expression parser still rejects it, as it did before. Write a list as the
generic call `list(a, b)` and an interval as `interval(a, b)`. Inequality
solutions may still display closed intervals as `[a, b]`.

Indexes start at 1. `A[1, 2]` is the first row and second column.
`v[i]` reads one entry of a row or column vector. Desmos-style
`A[i; j]` is the same as `A[i, j]`. `A[i;]` returns row i as a row
vector, and `A[; j]` returns column j as a column vector. Indexing binds
more tightly than a following power, so `A[1, 2]^2` squares the selected
entry. It also follows a transpose or inverse, so `A^T[1, 2]` and
`A^-1[1, 2]` index the result. Write `A^(T[1])` to index `T` itself
in an exponent.

When the base is a matrix, an uppercase `T` exponent always means
transpose, even if `T` has a defined value. Parentheses do not change
this: `A^(T)` is also a transpose. If the base is a scalar,
`x^T` is ordinary exponentiation and uses the value of `T`.
Lowercase `t` is always an ordinary exponent. `A^-1` and `A⁻¹`
invert a matrix. When the base is an undefined variable, these expressions
remain unchanged.

The parser keeps transpose and inverse as power nodes and stores indexing
as calls named `at`, `at_row`, and `at_column`, which it formats back
into bracket notation. The `matrix` operation, available in the standalone
engine and the core pack as `matrix` or `core.matrix`, evaluates these
operations. Its input is one expression, optionally preceded by
comma-separated definitions:
`A = [[1, 2], [3, 4]], A^-1`.
Symbolic indexes and the inverses of matrices with symbolic entries remain
unevaluated. Inverses are computed exactly for rational matrices up to
16 by 16. Dimension, index, non-square, and singular-matrix errors include
the dimensions or index values involved in the error message.

Dividing by a matrix is a `DimensionMismatch`; multiply by the inverse instead.
Dividing a matrix by zero is a `DivisionByZero` error.

## Errors and resource limits

`ParseError` carries a typed kind, a short message, and
`start..end` as a half-open byte range in the original UTF-8 input.
An unexpected token identifies that token, even when its text was
normalized. A missing closing delimiter points to its innermost opener;
a wrong existing closer points to that closer. A bare EOF span has zero width.

The parser accepts at most 8,192 input bytes, 1,024 lexer tokens, 32 nested
Pratt invocations, and 64 levels in any produced AST. A numeric token has
at most 128 bytes and an absolute decimal exponent of at most 128.
The token budget also caps statements, matrix entries, call arguments,
and domain comparisons. The byte limit is checked before lexing; the token
limit is checked before parsing. Bounds are refusals, never partial parses.
