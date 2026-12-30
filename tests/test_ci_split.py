#!/usr/bin/env python3
"""Check that engine and UI verification can run independently."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def commands(rel):
    return "\n".join(
        line for line in read(rel).splitlines()
        if not line.lstrip().startswith("#")
    )


class SplitTest(unittest.TestCase):
    def test_engine_does_not_fetch_ui_packages_or_run_ui_checks(self):
        engine = commands("scripts/check-engine.sh")
        for text in ("blood pkg fetch", "scripts/check-ui.sh", "clang-ui.py",
                     "scripts/check-ci-ui.py"):
            self.assertNotIn(text, engine)
        self.assertIn("export BLOOD_OFFLINE=1", engine)
        self.assertLess(engine.index("export BLOOD_OFFLINE=1"),
                        engine.index("blood check engine/"))

    def test_ui_fetches_its_own_packages_before_checking(self):
        ui = commands("scripts/check-ui.sh")
        self.assertLess(ui.index("unset BLOOD_OFFLINE"), ui.index("blood pkg fetch"))
        self.assertLess(ui.index("blood pkg fetch"), ui.index("blood check ui/"))
        self.assertLess(ui.index("blood pkg fetch"), ui.index("blood build "))
        self.assertIn("tests/test_design_golden.py", ui)
        self.assertIn("blood 0.0.21", ui)


if __name__ == "__main__":
    unittest.main(verbosity=2)
