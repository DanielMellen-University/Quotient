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
