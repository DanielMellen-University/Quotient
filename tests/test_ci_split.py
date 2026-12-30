#!/usr/bin/env python3
"""Check that engine and UI verification can run independently."""
from pathlib import Path
import subprocess
import sys
import tempfile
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


class StageTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="quotient-split-")
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.root = self.base / "repo"
        files = {
            "workspace.blood": read("workspace.blood"),
            "package.lock": "locked UI packages\n",
            ".blood/store": "cached package\n",
            ".git/HEAD": "ref: refs/heads/main\n",
            "scripts/bench-engine.py": read("scripts/bench-engine.py"),
            "build/tools/binaryen": "cached tool\n",
            "build/old-output": "old\n",
        }
        for member in ("packs/graph2d", "packs/calculus", "packs/algebra",
                       "packs/core", "engine", "ui", "bench"):
            files[f"{member}/package.blood"] = read(f"{member}/package.blood")
        for name, content in files.items():
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")

    def snapshot(self):
        return {
            str(p.relative_to(self.root)): p.read_bytes()
            for p in self.root.rglob("*")
            if p.is_file() and "build" not in p.relative_to(self.root).parts
        }

    def stage(self, out):
        return subprocess.run(
            [sys.executable, str(ROOT / "scripts" / "stage-engine.py"),
             str(self.root), str(out)],
            capture_output=True, text=True, check=False,
        )

    def test_stage_keeps_engine_packs_and_benchmarks(self):
        out = self.root / "build" / "engine"
        out.mkdir(parents=True)
        result = self.stage(out)
        self.assertEqual(result.returncode, 0, result.stderr)
        stage = out / "engine-stage"
        for member in ("packs/graph2d", "packs/calculus", "packs/algebra",
                       "packs/core", "engine", "bench"):
            self.assertTrue((stage / member / "package.blood").is_file(), member)
            self.assertIn(f'"{member}"', (stage / "workspace.blood").read_text())
        self.assertEqual((stage / "scripts" / "bench-engine.py").read_bytes(),
                         (self.root / "scripts" / "bench-engine.py").read_bytes())
        self.assertEqual((stage / "build" / "tools" / "binaryen").read_text(),
                         "cached tool\n")
        self.assertFalse((stage / "build" / "old-output").exists())

    def test_stage_removes_workspace_lock_without_changing_checkout(self):
        before = self.snapshot()
        out = self.base / "output"
        out.mkdir()
        result = self.stage(out)
        self.assertEqual(result.returncode, 0, result.stderr)
        stage = out / "engine-stage"
        self.assertNotIn('"ui"', (stage / "workspace.blood").read_text())
        for name in ("package.lock", ".blood", ".git"):
            self.assertFalse((stage / name).exists(), name)
        self.assertEqual(self.snapshot(), before)

    def test_stage_rejects_output_that_would_replace_checkout(self):
        moved = self.base / "parent" / "engine-stage"
        moved.parent.mkdir()
        self.root.rename(moved)
        self.root = moved
        before = self.snapshot()
        result = self.stage(moved.parent)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("would replace the repository", result.stderr)
        self.assertEqual(self.snapshot(), before)

if __name__ == "__main__":
    unittest.main(verbosity=2)
