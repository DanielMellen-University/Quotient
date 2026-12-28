# Core pack

`quotient_core.wasm` is the core engine pack described in
[docs/V2_ARCHITECTURE.md](../../docs/V2_ARCHITECTURE.md). It holds the lexer,
parser, AST, plain text and LaTeX formatting, graph row classification, exact
arithmetic, the numeric evaluator, canonical form, step records, and the wire
codec.

The core sources stay in the `quotient_engine` package. This package depends
on `quotient_engine` and exports only the core entry points, so the domain
solvers are dropped from the compiled pack. The standalone
`quotient_engine.wasm` keeps its full v1 dispatch and is still built and
tested.

## Build

```sh
blood build quotient_core --target wasm32-unknown-unknown --emit cdylib --opt z -o build/quotient_core.wasm
```

## Exports

| Export | Meaning |
|---|---|
| `blood_alloc`, `blood_free` | Host buffer allocation and release |
| `quotient_version` | Wire protocol version (1) |
| `quotient_call` | JSON request in, packed JSON response location out |
| `quotient_pack_info` | Packed JSON with `pack`, `version`, and `protocol` |
| `quotient_eval_batch` | Evaluate one explicit expression over many points |

`quotient_call` handles the v1 operations `version`, `parse`, `format`,
`classify`, and `record_steps`. Responses match the standalone engine byte
for byte. Any other operation returns `UNKNOWN_OP`, because domain operations
belong to their domain packs.

## Size

The core budget is 450,000 raw bytes and 170,000 gzip bytes, recorded in
[packs/budgets.json](../budgets.json). Gzip is measured with Node
`zlib.gzipSync`. `scripts/check-engine.sh` builds the pack, runs its unit
tests, and runs `scripts/check-core-pack.mjs`, which checks the budget and
compares the pack with the standalone engine on the protocol goldens, the
5,000 case parser corpus, and batch evaluation.
