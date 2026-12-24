# Scalar numeric evaluator

`quotient_engine.numeric.evaluate(expr, variables, angle_mode)` borrows a
typed `quotient_engine.ast.Expr` and a `Map<str, f64>` of
case-sensitive variable bindings and either returns a binary64 value or fails
with `EvalError`. After parsing, pass one statement's
`expression` field; restrictions or statement lists are not evaluated here.
Use `.Rad` or `.Deg` explicitly. The module is pure Blood and does not add or
change the native or WASM ABI.

The real subset includes exact rational and floating leaves, variables,
negation, sums, products, division, power and these built-ins:

- One argument: `sin`, `cos`, `tan`, `csc`, `sec`, `cot`, `asin`, `acos`,
  `atan`, `sinh`, `cosh`, `tanh`, `ln`, `log10`, `exp`, `sqrt`, `abs`,
  `floor`, `ceil`, `round` (halfway values away from zero).
- One or more arguments: `min` and `max` (NaN propagates).

Built-ins are closed and case-sensitive. Bindings cannot shadow `pi`, `e` or
`tau`; the parser already identifies `pi` and `e`, and numeric evaluation
recognizes `tau` when represented as a variable. The typed infinity constant
evaluates to positive infinity; the imaginary unit is not a real number and
evaluates to NaN. Degree mode converts circular trig inputs and inverse-trig
outputs; it does not affect hyperbolic functions. Forward trig uses binary64
arguments, without snapping near a pole to infinity.

Examples evaluated through the parser and the scalar entry point:

| Expression | Angle mode | Result |
| --- | --- | --- |
| `sin(pi/6)` | radians | approximately `0.5` |
| `sin(30)` | degrees | approximately `0.5` |
| `ln(e^3)` | either | approximately `3.0` |
| `sqrt(-1)` or `ln(-2)` | either | `NaN` |
| `1/0` or `1/(-0)` | either | `+inf` or `-inf`, respectively |
| `0/0` | either | `NaN` |

Numeric domain outcomes are values, not structural errors. A missing binding,
unknown function, wrong argument count, symbolic tree shape such as a relation
or matrix, or an invalid tree yields a typed error. Tree validation enforces
the existing AST depth, node and name-byte budgets before traversal; binding
maps are limited to 1,024 live entries and a capacity of 8,192 slots.
Exact numbers use the existing rounded rational-to-binary64 conversion.

To verify production-bytecode isolation and exercise this evaluator inside a
test-only module, run `bash scripts/check-numeric-wasm.sh [COMMIT]` with the
pinned toolchain. The smoke compiles a temporary copy, adds only an isolated
fixture export, asserts that it has no host imports, and executes the parser and
scalar evaluator with Node.js. The original checkout's ABI is not changed.
