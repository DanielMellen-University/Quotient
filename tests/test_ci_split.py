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
    engine = "\n".join(
        line for line in read("scripts/check-engine.sh").splitlines()
        if not line.lstrip().startswith("#"))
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
    check(ui.index("blood pkg fetch") < ui.index("blood check ui/"),
          "check-ui.sh must fetch before checking the UI package")
    check("tests/test_ci_split.py" in engine,
          "check-engine.sh must run the CI split guard")
    check('cp -R -- "$root/bench" "$stage/bench"' in engine,
          "check-engine.sh must stage the bench workspace member (QT-103)")
    check('"$stage/scripts/bench-engine.py"' in engine,
          "check-engine.sh must run the bench from the staged offline tree")
    readme = read("README.md")
    check("bash scripts/check-engine.sh" in readme,
          "README must document the engine check")
    check("bash scripts/check-ui.sh" in readme,
          "README must document the UI check")
    check("offline and engine-only" in readme,
          "README must state the engine check is offline")

    if failures:
        for failure in failures:
            print(f"FAIL: {failure}", file=sys.stderr)
        return 1
    print("ci split tests passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
