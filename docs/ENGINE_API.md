# Engine API and WASM boundary

Quotient exposes the math engine at two levels:

1. A typed Blood module, `quotient_engine.api`, that the Blood UI calls
   directly with no JSON overhead.
2. A versioned JSON contract over a small WASM (and native cdylib) ABI for
   tests, a future CLI, and the Flutter fallback if the UI spike is a no-go.

The engine samples explicit scalar curves and evaluates bounded numeric
batches. It does not symbolically solve or graph implicit equations here.
Operations use allowlisted mathematical functions, never arbitrary calls.

## Typed Blood API

```blood
quotient_engine.api.version() -> str
quotient_engine.api.protocol_version() -> u32
quotient_engine.api.parse(source: str)
    -> Result<quotient_engine.parser.Parsed, quotient_engine.parser.ParseError>
quotient_engine.api.format(expr: quotient_engine.ast.Expr, style: FormatStyle)
    -> Result<str, quotient_engine.ast.ExprError>
quotient_engine.api.plot_explicit(expressions: [Expr], bindings: Map<str, f64>, options: sampler.Options)
    -> Plot fails { PlotError }
quotient_engine.api.eval_batch(source: str, xs: [f64])
    -> Vec<f64> fails { BatchSourceError }
```

`version()` is the engine identity (`0.1.0-dev`). `protocol_version()` is the
JSON wire version described below (currently `1`). They change independently.
`plot_explicit` uses one shared slider map and viewport across the ordered
input slice. It returns independent `segments` and their total `point_count`.
`eval_batch` parses one explicit scalar, prepares it once, and returns
ordinates in input order. It uses radians, has only `x` as a variable,
preserves IEEE nonfinite domain ordinates, and returns no partial result
on error.

## JSON contract, version 1

A request is one JSON object with exactly three keys, each appearing once:

```json
{ "v": 1, "op": "parse", "input": "2x^2 + 1/3" }
```

- `v` is the integer protocol version. Only `1` is supported.
- `op` is one of `version`, `parse`, `format`, or `plot_explicit`.
- `input` must be an empty string for `version`. For `parse` and
  `format` it is math source text, subject to the parser limits
  (8192 bytes, 1024 tokens, bounded depth). For `plot_explicit` it is the
  structured object described below.

Unknown, duplicate, or missing keys are rejected, as are wrong value types,
trailing content after the object, unescaped control characters, invalid
string escapes, lone UTF-16 surrogates in `\u` escapes, and invalid UTF-8.
Requests larger than 32,768 bytes are rejected before parsing.

Every response is one JSON object with the same shape:

```json
{ "v": 1, "ok": true, "result": { }, "steps": [], "error": null }
```

`steps` is always an empty array in version 1; solver operations will fill it
in a later protocol revision. On failure `ok` is `false`, `result` is `null`,
and `error` is an object:

```json
{
  "v": 1,
  "ok": false,
  "result": null,
  "steps": [],
  "error": { "code": "INVALID_JSON", "kind": "", "message": "...", "start": 0, "end": 0 }
}
```

`start` and `end` are UTF-8 byte offsets into the math input for
`PARSE_ERROR`, and `0` for every other code. `kind` names the parser error
kind for `PARSE_ERROR` (for example `UnexpectedToken` or
`UnclosedDelimiter`) and is empty for every other code. Error codes:

| Code | Meaning |
| --- | --- |
| `INVALID_JSON` | The request is not syntactically valid JSON. |
| `INVALID_REQUEST` | Valid JSON, but not a valid version 1 envelope or operation input. |
| `UNSUPPORTED_VERSION` | `v` is an integer other than `1`. |
| `UNKNOWN_OP` | `op` is not recognized. |
| `REQUEST_TOO_LARGE` | The request exceeds 32,768 bytes. |
| `PARSE_ERROR` | The math input did not parse; see `start` and `end`. |
| `FORMAT_ERROR` | A parsed expression could not be rendered within limits. |
| `MULTIPLE_STATEMENTS` | `format` received more than one statement. |
| `OUTPUT_LIMIT` | The response would exceed 262,144 bytes or the combined point limit. |
| `PLOT_EXPRESSION_LIMIT` | The plot must contain between one and twenty expressions. |
| `PLOT_EXPRESSION_SHAPE` | A curve entry must be one explicit scalar expression, with no domain clauses. |
| `PLOT_BINDING_ERROR` | A slider is invalid, duplicated or exceeds the binding limit. |
| `PLOT_VIEWPORT_ERROR` | A viewport axis is not finite and strictly increasing. |
| `PLOT_EVALUATION_ERROR` | A curve cannot be evaluated, for example because a variable or function is unknown. |

Malformed JSON and math syntax errors return an error envelope. They never
trap the WASM module.

### Operations

`version` returns the engine identity and protocol version:

```json
{ "engine": "0.1.0-dev", "protocol": 1 }
```

`parse` accepts one or more statements and returns their count plus the plain
text and LaTeX rendering of each statement expression, joined with `; `.
Statement restrictions are retained by the typed API but are not rendered in
version 1.

```json
{ "statements": 1, "text": "2 * x^2 + 1 / 3", "latex": "2 x^{2} + \\frac{1}{3}" }
```

`format` accepts exactly one statement and returns only its renderings:

```json
{ "text": "(x + 1) / 2", "latex": "\\frac{x + 1}{2}" }
```

`plot_explicit` accepts one to twenty ordered expressions. The required
fields are `expressions`, `xMin` and `xMax`. Optional `bindings` is an
object of at most 64 slider names and finite values, shared by every curve.
`x` is always the sampled abscissa; `x`, `pi`, `e` and `tau` cannot be
slider names. Optional `yMin` and `yMax` default to -10 and 10;
`angleMode` defaults to `rad` and also accepts `deg`. Axes must have finite
endpoints and spans. Numeric JSON tokens are at most 64 bytes; decimal
exponents are bounded to ±400 and converted once to binary64.

```json
{
  "v": 1,
  "op": "plot_explicit",
  "input": {
    "expressions": ["a*x", "sqrt(x)"],
    "bindings": { "a": 2 },
    "xMin": -1,
    "xMax": 1
  }
}
```

The result is `{ "segments": [ [[x, y], ...], ... ], "pointCount": n }`.
Each segment is a finite polyline. The engine preserves input order and
keeps separate curved branches, invalid domains and distinct expressions
from joining. `pointCount` counts all returned points. The aggregate cap is
8,192 points and the response byte cap still applies; an individually empty
curve adds no segment.

## WASM ABI

Build the standalone module with no host imports:

```sh
cd engine
blood build quotient_engine --target wasm32-unknown-unknown \
  --emit cdylib --opt s -o quotient_engine.wasm
```

Exports used by hosts:

| Export | Signature | Meaning |
| --- | --- | --- |
| `memory` | memory | The module linear memory. |
| `blood_alloc` | `(len: u32, align: u32) -> u32` | Allocate `len` bytes; `0` on failure. |
| `blood_free` | `(ptr: u32, len: u32) -> ()` | Free a buffer from `blood_alloc` or `quotient_call`. |
| `quotient_version` | `() -> u32` | JSON protocol version, currently `1`. |
| `quotient_call` | `(ptr: u32, len: u32) -> u64` | Run one JSON request. |
| `quotient_eval_batch` | `(expr_ptr: u32, expr_len: u32, xs_ptr: u32, count: u32, out_ptr: u32) -> i32` | Evaluate an explicit scalar into a flat f64 buffer. |

`quotient_call` returns the response location packed into a `u64`:
`(response_ptr << 32) | response_len`. In JavaScript the return value is a
`BigInt`; convert each half with `Number()`. A return of `0` means the
response could not be allocated.

Ownership rules:

- The host allocates the request buffer with `blood_alloc(len, 1)`, writes
  the UTF-8 JSON bytes, and frees it with `blood_free(ptr, len)` after the
  call.
- The response buffer is owned by the host after the call and must be freed
  exactly once with `blood_free(response_ptr, response_len)`.
- Pointers are only valid until the matching `blood_free`. Rebuild any
  `Uint8Array` view over `memory.buffer` after a call, because allocation may
  grow memory and detach the old buffer.
- Passing a null pointer with a nonzero length, or a length beyond the
  allocated buffer, is host misuse and may trap. Every well-formed buffer
  containing malformed JSON returns an error envelope instead.

The packed return value is a wasm32 shape. The native Linux cdylib also
exports `quotient_version`, but native hosts should use the typed Blood API
rather than `quotient_call`; a small C shim (`engine/blood_alloc_shim.c`)
provides the allocation names the native link needs, because the Blood
runtime only exports them on wasm32.

### Flat f64 batch ownership

For `quotient_eval_batch`, allocate the UTF-8 expression with byte alignment
and two separate buffers of `count * 8` bytes with 8-byte alignment using
`blood_alloc`. Pass live, disjoint buffers from that same module instance.
Write the abscissae and read the ordinates as little-endian IEEE-754 f64;
rebuild JavaScript views if memory grows. The expression is 1–8192 UTF-8
bytes; `count` is 1–16,384. The engine parses and prepares the source once,
checks finite input points, and writes the complete result only on success.
The expression can use `x` and the existing scalar constants/functions; it
does not accept sliders in this flat ABI. Nonfinite ordinates represent
domain gaps, not call errors. Free the three original host buffers with
their allocated sizes.

The export verifies nulls, alignment, lengths, arithmetic range, physical
heap bounds and overlap before access. The host still owns allocation
lifetime: in-range memory is not proof of a live allocation. The Linux
native cdylib returns `-6` for this wasm32-specific export; use the typed
Blood `eval_batch` for native code.

| Status | Meaning |
| --- | --- |
| 0 | Success; all ordinates written. |
| -1 | Rejected layout, lengths, alignment, bounds or overlap. |
| -2 | Expression has invalid UTF-8, syntax or shape. |
| -3 | Expression uses an unsupported node, unresolved name/function, or wrong arity. |
| -4 | An input abscissa is not finite. |
| -5 | The prepared expression exceeds 512 instructions. |
| -6 | Flat WASM memory is not available on this target. |

The gzipped module must stay at or below 120,000 bytes. The Node check in
`scripts/check-engine-api-wasm.mjs` measures the actual gzip size and
exercises the allocation, call, and free cycle end to end. CI runs it through
`scripts/check-engine.sh`.

The [engine test harness](../engine/tests/README.md) describes how to add
versioned goldens and run the shared native and WASM parser corpus locally.
