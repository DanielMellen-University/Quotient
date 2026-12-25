#!/usr/bin/env python3
"""wasm-ld wrapper for the ui.web build.

ui/half_shim.blood provides __extendhfsf2 and __truncsfhf2 because
wasm-ld 19 leaves them undefined; newer linkers also pull them from
compiler-rt, which duplicates the symbols. Allow multiple definitions
so both linker generations link the same release build. The real
linker comes from UI_WASM_LD, falling back to BLOOD_WASM_LD, then
wasm-ld on PATH.
"""
import os
import shutil
import sys

real = os.environ.get("UI_WASM_LD") or os.environ.get("BLOOD_WASM_LD") or shutil.which("wasm-ld")
if not real or os.path.abspath(real) == os.path.abspath(__file__):
    real = shutil.which("wasm-ld-19") or shutil.which("wasm-ld")
if not real:
    sys.stderr.write("wasm-ld-ui: no wasm-ld found\n")
    raise SystemExit(1)
import subprocess
help_out = subprocess.run([real, "--help"], capture_output=True, text=True).stdout
extra = ["--allow-multiple-definition"] if "--allow-multiple-definition" in help_out else []
os.execv(real, [real, *extra, *sys.argv[1:]])
