# Quotient engine test harness

Run the same checks as the existing Linux PR job, with the pinned Blood
0.0.21, LLVM 19 and Node.js on `PATH` (see [toolchain](../../docs/TOOLCHAIN.md)):

```sh
bash scripts/check-engine.sh
```

These suites run after compiling the real standalone WASM engine, or
against the typed API in a separate native test executable. The only WASM
module the goldens and parser corpus use is the checkout's `quotient_engine.wasm`.
It is instantiated without host imports. No suite runs user math as code.

## Add a JSON golden

Put a nonempty JSON array in `goldens/<area>.json`. A case contains the version
1 operation and input, plus the complete expected [JSON envelope](../../docs/ENGINE_API.md):

```json
[{
  "input": "(x+1)/2",
  "op": "format",
  "expected": {
    "v": 1,
    "ok": true,
    "result": { "text": "(x + 1) / 2", "latex": "\\frac{x + 1}{2}" },
    "steps": [],
    "error": null
  }
}]
```

Files run in sorted filename order and cases in file order. An invalid or
empty fixture fails the run. A mismatch names the fixture and case, shows
its input and prints the structural actual/expected diff. The fixtures call
the WASM ABI; comparing two mock results is not an engine test.

```sh
node --test engine/tests/harness.test.mjs
node engine/tests/run-goldens.mjs build/engine/quotient_engine.wasm
```

## Reuse native property helpers

`property_helpers.blood` offers `seeded`, `next`, `rational` and `expression`
under `quotient_engine.tests.property_helpers`. Tests pass an explicit seed,
use `mut` to advance it and keep the number of requested cases bounded. The
rational generator returns unreduced signed numerator/denominator alongside
the real `Rational` for independent cross-product checks. Expression trees
contain exact integer, variable and constant leaves, and have at most three
constructor layers. The current checks cover reduction, arithmetic identities,
independent arithmetic oracles, AST clone/equality and typed API rendering.
The PR lane requires its six named test cases to actually execute; if adding
tests to this same file, update the count in `scripts/check-engine.sh`.

```sh
(cd engine && BLOOD_NO_VERDICT_CACHE=1 blood test --engine native --show-output tests/property_tests.blood)
```

## Run the bounded parser corpus

`parser-corpus.mjs` deterministically makes 5,000 distinct cases with seed
`0x51a7c0de`: 10 groups of 500, covering valid arithmetic, matrix and statement
lists; nested success and depth limits; unclosed delimiters; Unicode operators
and rejected glyphs; missing operands; and numeric limits. It has 2,500
successes and 2,500 expected typed errors with checked source byte ranges.
Both drivers consume those exact cases and expected results. The native driver
generates a temporary, tested Blood fixture, and compiles it against the
checkout's actual `quotient_engine.api`; the WASM driver goes through real
allocation, `quotient_call` and deallocation for every case. Neither a missing
suite nor an empty corpus can pass. The WASM driver includes seed, family and
case index in a mismatch, and native test names identify the failing family.

```sh
node engine/tests/run-wasm-corpus.mjs build/engine/quotient_engine.wasm
bash engine/tests/check-native-corpus.sh
```

The native fixture is synthetic source created only in a temporary directory.
It does not add I/O capabilities, exports or runtime code to the engine.

## Check explicit plots and flat batches

The same existing CI entry runs typed plot, prepared batch, and memory
layout suites and requires each to execute. The explicit-plot goldens use
structured input and pin the point order and error envelope; earlier
format/parse/version fixtures still require string input. The standalone
WASM batch check exercises valid and rejected calls on the actual module:

```sh
node scripts/check-batch-wasm.mjs build/engine/quotient_engine.wasm
```

It verifies all 10,000 cubic ordinates within 1e-12, confirms output remains
unchanged on rejected calls, and checks zero host imports. The performance
gate measures the median of 35 complete calls after 30 warmups on the
current runner: parse, validate, copy, evaluate, write. The gate is below
2 ms for that fixture, not a guarantee of frame rate or all-expression
performance. The output identifies the host, Node version, p95 and max.
