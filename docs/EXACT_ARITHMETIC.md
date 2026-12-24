# Exact arithmetic

The engine's [rational module](../engine/src/rational.blood) uses Blood's
`std.bigint.BigInt`. `bigint_gcd` and `bigint_lcm` return nonnegative
values, including zero for both-zero gcd and for lcm with either input zero.

Construct a `Rational` with `Rational.new(num, den)` or
`Rational.from_i64(n)` rather than writing its components. Fractions are
reduced, have a positive denominator, and represent zero as `0/1`. Equality
and ordering use exact terms; `to_str()` prints those terms without any
floating-point conversion. `to_f64()` rounds to nearest, ties to even,
including signed underflow, subnormals, and infinity on overflow.

| Error | Meaning |
| --- | --- |
| `ZeroDenominator` | Construction was given a zero denominator. |
| `DivisionByZero` | Division by zero, or taking zero to a negative power. |
| `SizeLimit` | A nonzero fraction's input component or an exact result exceeds 65,536 bits. |

A zero exponent yields one, including for zero. Power estimates are checked
before exponentiating, and arithmetic checks result size after reduction
or cross-cancellation. A resource error never returns a rounded rational.

The [native tests](../engine/src/rational_tests.blood) cover signed and
multi-limb arithmetic, canonical form, and binary64 boundary bits. Run
`bash scripts/check-engine.sh` with the pinned Blood compiler to exercise
them. The production WASM version smoke does not expose a rational ABI.
