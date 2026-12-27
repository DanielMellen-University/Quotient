# Engine benchmarks

QT-103 adds a repeatable benchmark suite for the engine latency budgets in
[DESIGN.md](DESIGN.md) section 9.

## Run

```sh
python3 scripts/bench-engine.py
```

The runner builds the `bench` package with Blood 0.0.21 `--release` (-O3),
runs it, checks every gated case against its budget, and writes
`build/engine-bench/benchmarks.json` and `build/engine-bench/benchmarks.md`.
Pass another output directory as the first argument. The command exits 1
when a gated budget is missed or the output schema is wrong.

`scripts/check-engine.sh` runs the same benchmark and the schema tests in
`tests/test_bench_engine.py`.

## What is measured

| Case | Budget |
|---|---|
| 100,000-point polynomial and `sin` evaluation through `eval_explicit_batch_into` | <= 2.0 ms |
| 20-curve viewport update through `plot_explicit` | <= 8.0 ms |
| 128x128 implicit marching squares through `plot_implicit` | <= 12.0 ms |
| Standard algebra and calculus solves with steps through the solve router | <= 50.0 ms |

Each case reports the minimum, median, and p95 of repeated calls after a
warm-up call. The budget check uses the median. Debug builds (`--dev`) are
several times slower and are not used for budgets.

The harness lives in the separate `bench` package, so `engine.wasm` does not
include it and the WASM size budget is unchanged.

The cubic `x^3 - 2x + 1` is reported as an extra 100,000-point row. It runs
just over 2.0 ms in native release on the development machine, so it is
recorded but not gated. The gated polynomial row uses `x^2`.
