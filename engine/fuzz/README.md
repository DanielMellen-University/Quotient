# Parser and ABI Fuzzing Campaign (QT-105)

This directory holds the seeded fuzz harnesses and regression runners for the
Quotient math parser, typed native `engine::api`, and WASM `quotient_call` JSON ABI.
All fuzz code lives outside `engine/src/` so nothing here is compiled into
`quotient_engine.wasm`.

## Coverage

- **WASM `quotient_call` + `quotient_eval_batch`** (`engine/fuzz/run-wasm-fuzz.mjs`):
  25,000 seeded adversarial inputs across 9 families (deep nesting, giant exponents,
  operator chains, extreme numbers, control/unicode, empty/huge inputs, invalid UTF-8
  bytes, malformed JSON envelopes, and structured object inputs) plus 1,000
  `quotient_eval_batch` fuzz calls.
- **Native Blood `engine::api` + `wire.handle_request`** (`engine/fuzz/check-native-fuzz.sh`):
  25,000 seeded inputs through `parse`, `format`, `classify`, `detect_calculus_intent`,
  `solve_auto`, `route_diff`, `route_definite_integral`, `route_ode`, and `solve_ode`,
  plus 5,000 seeded raw byte ABI frames through `wire.handle_request` and all
  regression reproducers.
- **Permanent Regression Corpus** (`tests/fuzz_corpus/*.json`):
  94 permanent cases across 7 files covering all discovered crash/trap reproducers
  and adversarial boundary seeds, run on every CI build via `scripts/check-engine.sh`.

## Running Locally

```bash
# Build WASM first, then run the regression corpus and 25k WASM fuzz campaign:
node --test engine/fuzz/corpus_integrity.test.mjs
node engine/fuzz/run-wasm-corpus.mjs build/engine/quotient_engine.wasm
node engine/fuzz/run-wasm-fuzz.mjs build/engine/quotient_engine.wasm --count 25000

# Run the 25k native engine::api + 5k wire.handle_request fuzz suite:
bash engine/fuzz/check-native-fuzz.sh
```
