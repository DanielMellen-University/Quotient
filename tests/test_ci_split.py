#!/usr/bin/env python3
"""Check that engine and UI verification can run independently."""
import importlib.util
import os
from pathlib import Path
import shutil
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
        for member in ("packs/graph2d", "packs/linalg", "packs/rewrite", "packs/calculus", "packs/algebra",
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
        for member in ("packs/graph2d", "packs/linalg", "packs/rewrite", "packs/calculus", "packs/algebra",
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


class CICompatibilityTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="quotient-ci-")
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.root = self.base / "repo"
        (self.root / "scripts").mkdir(parents=True)
        (self.root / ".github" / "workflows").mkdir(parents=True)
        self.workflow = self.root / ".github" / "workflows" / "ci.yml"
        shutil.copyfile(ROOT / ".github" / "workflows" / "ci.yml", self.workflow)
        script = self.root / "scripts" / "check-ci-ui.py"
        shutil.copyfile(ROOT / "scripts" / "check-ci-ui.py", script)
        self.record = self.base / "record"
        (self.root / "scripts" / "check-ui.sh").write_text(
            'offline=unset\n'
            'if [[ -n "$BLOOD_OFFLINE" ]]; then offline="$BLOOD_OFFLINE"; fi\n'
            'printf "%s|%s" "$1" "$offline" > "$SPLIT_RECORD"\n'
            'exit "$SPLIT_EXIT"\n',
            encoding="utf-8",
        )
        spec = importlib.util.spec_from_file_location("check_ci_ui", script)
        self.module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.module)

    def run_ci(self, code=0):
        env = os.environ.copy()
        env.update({
            "RUNNER_TEMP": str(self.base),
            "SPLIT_RECORD": str(self.record),
            "SPLIT_EXIT": str(code),
            "BLOOD_OFFLINE": "1",
        })
        return subprocess.run(
            [sys.executable, str(self.root / "scripts" / "check-ci-ui.py")],
            env=env, capture_output=True, text=True, check=False,
        )

    def test_ci_runs_ui_checks_once(self):
        result = self.run_ci()
        self.assertEqual(result.returncode, 0, result.stderr)
        if self.module.workflow_runs_ui():
            self.assertFalse(self.record.exists())
        else:
            expected = str(self.base / "quotient-engine" / "ui") + "|unset"
            self.assertEqual(self.record.read_text(), expected)

    def test_ui_failure_fails_ci(self):
        self.workflow.write_text("jobs: {}\n", encoding="utf-8")
        self.assertEqual(self.run_ci(code=7).returncode, 7)
        self.assertTrue(self.record.exists())

    def test_separate_workflow_step_disables_fallback(self):
        for step in (
            '      - name: Run UI checks\n        run: bash scripts/check-ui.sh "$RUNNER_TEMP/quotient-ui"\n',
            '      - run: bash scripts/check-ui.sh build/ui-check\n',
            '      - name: Run UI checks\n        run: |\n          bash scripts/check-ui.sh build/ui-check\n',
        ):
            with self.subTest(step=step):
                self.workflow.write_text(step, encoding="utf-8")
                result = self.run_ci()
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertFalse(self.record.exists())

    def test_commented_workflow_step_keeps_fallback(self):
        self.workflow.write_text("      # - run: bash scripts/check-ui.sh\n", encoding="utf-8")
        self.assertFalse(self.module.workflow_runs_ui())
        self.assertEqual(self.run_ci().returncode, 0)
        self.assertTrue(self.record.exists())

    def test_existing_workflow_still_reaches_ui_checks(self):
        workflow = read(".github/workflows/ci.yml")
        native = read("tests/test_native_smoke.py")
        if not self.module.workflow_runs_ui():
            self.assertIn("python3 tests/test_native_smoke.py", workflow)
            self.assertIn('CHECKER.parent / "check-ci-ui.py"', native)


class DocumentationTest(unittest.TestCase):
    def test_readme_documents_both_checks(self):
        readme = read("README.md")
        self.assertIn("bash scripts/check-engine.sh", readme)
        self.assertIn("bash scripts/check-ui.sh", readme)
        self.assertIn("offline and engine-only", readme)

    def test_engine_runs_split_tests(self):
        self.assertIn("python3", commands("scripts/check-engine.sh"))
        self.assertIn('tests/test_ci_split.py', commands("scripts/check-engine.sh"))

if __name__ == "__main__":
    unittest.main(verbosity=2)
