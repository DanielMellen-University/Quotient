# Scaffold contract

`engine/` owns the version smoke in [lib.blood](../engine/lib.blood).
`ui/` is an inert Blood package. It does not depend on the engine or load a
graphics backend yet. [workspace.blood](../workspace.blood) groups both
packages and is where the compiler version is pinned.

The native and browser builds exercise the same public Blood function:
`engine_version() -> str`. Its temporary ABI passes only unsigned integers
across the boundary:

| Symbol | Result |
| --- | --- |
| `quotient_engine_version_length()` | Length in UTF-8 bytes |
| `quotient_engine_version_byte(index)` | Byte 0–255 at a zero-based offset, or 256 if out of range |

This avoids exposing a Blood string layout or asking the host to allocate
memory for a version check. The smoke instantiates the WASM module with an
empty import object; it's not a WASI program. These exports are scaffold
checks, not the versioned engine API planned in QT-007.

The Linux and WASM artifacts are build outputs, not releases. This scaffold
does not start a browser, request permissions, or build a solver or UI.
