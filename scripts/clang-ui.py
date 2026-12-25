#!/usr/bin/env python3
"""Clang wrapper for building pkg/ui on Linux.

Blood passes -fno-gnu-inline-asm, but the pkg/ui Linux host uses GNU
inline assembly for its .deplibs entries, so filter that one flag out
and re-enable GNU inline asm. The real compiler comes from UI_CLANG,
falling back to BLOOD_CC, then clang on PATH.
"""
import os
import shutil
import sys

real = os.environ.get("UI_CLANG") or os.environ.get("BLOOD_CC") or shutil.which("clang")
if not real or os.path.abspath(real) == os.path.abspath(__file__):
    real = shutil.which("clang-19") or shutil.which("clang")
if not real:
    sys.stderr.write("clang-ui: no clang found\n")
    raise SystemExit(1)
args = [a for a in sys.argv[1:] if a != "-fno-gnu-inline-asm"]
os.execv(real, [real, "-fgnu-inline-asm", *args])
