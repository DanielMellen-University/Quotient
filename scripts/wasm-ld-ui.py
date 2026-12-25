#!/usr/bin/env python3
"""wasm-ld wrapper for the ui.web build.

Adds --allow-undefined so wasm-ld 19 links the release build even
though it leaves __extendhfsf2 and __truncsfhf2 undefined; the browser
host provides those two as env imports (ui/web/host/window.js), and
newer linkers resolve them from the Blood runtime and import nothing.
The real linker comes from UI_WASM_LD, falling back to BLOOD_WASM_LD,
then wasm-ld on PATH.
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
os.execv(real, [real, "--allow-undefined", *sys.argv[1:]])
