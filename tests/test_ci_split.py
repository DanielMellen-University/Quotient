#!/usr/bin/env python3
"""Guard the I016 CI split between engine and UI checks.

The engine check must stay offline and engine-only so the engine lane
never waits on Blood UI packages. The UI check owns its pinned package
fetch and the design golden tests (I015).
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def main():
    engine = read("scripts/check-engine.sh")
    ui = read("scripts/check-ui.sh")
    failures = []

    def check(cond, msg):
        if not cond:
            failures.append(msg)

    check("blood pkg fetch" not in engine,
          "check-engine.sh must not fetch packages")
    check("scripts/check-ui.sh" not in engine,
          "check-engine.sh must not call check-ui.sh")
    check("BLOOD_OFFLINE=1" in engine,
          "check-engine.sh must set BLOOD_OFFLINE=1")
    check("blood check engine/" in engine,
          "check-engine.sh must scope its type check to engine/")
    check("clang-ui.py" not in engine,
          "check-engine.sh must not use the UI clang wrapper")
    check("blood pkg fetch" in ui,
          "check-ui.sh must fetch its pinned UI packages itself")
    check("tests/test_design_golden.py" in ui,
          "check-ui.sh must run tests/test_design_golden.py (I015)")
    check("unset BLOOD_OFFLINE" in ui,
          "check-ui.sh must not inherit the engine offline flag")

    if failures:
        for failure in failures:
            print(f"FAIL: {failure}", file=sys.stderr)
        return 1
    print("ci split tests passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
