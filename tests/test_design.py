"""Exercise the design sanity checker on real docs and disposable fixtures."""

from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


CHECKER = Path(__file__).resolve().parents[1] / "scripts/check-design.py"
ADR = "adr/0001-blood-ui-and-flutter-fallback.md"
PLAN = "# Quotient Design Plan\n\n" + "".join(f"## {n}. Section\n\n" for n in range(1, 12))
DECISION = "# ADR 0001: Try Blood's UI before the Flutter fallback\n\n## Decision\n"


class DesignTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="quotient-test-design-")
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.docs = self.root / "docs"
        (self.docs / "adr").mkdir(parents=True)
        self.plan(PLAN)
        (self.docs / ADR).write_text(DECISION, encoding="utf-8")

    def plan(self, text):
        (self.docs / "DESIGN.md").write_text(text, encoding="utf-8")

    def run_checker(self, *args):
        return subprocess.run(
            [sys.executable, str(CHECKER), *args],
            capture_output=True, text=True, timeout=10, check=False,
        )

    def validate_fixture(self):
        return self.run_checker("--root", str(self.root))

    def assert_rejected(self, error):
        result = self.validate_fixture()
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn(error, result.stderr)

    def test_actual_repository_documents_pass(self):
        result = self.run_checker()
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_missing_plan_is_rejected(self):
        (self.docs / "DESIGN.md").unlink()
        self.assert_rejected("expected a regular file inside the repository")

    def test_missing_decision_record_is_rejected(self):
        (self.docs / ADR).unlink()
        self.assert_rejected(ADR)

    def test_missing_and_reordered_sections_are_rejected(self):
        for text in (
            PLAN.replace("## 4. Section\n\n", ""),
            PLAN.replace("## 4. Section", "## 5. Section"),
            PLAN.replace("## 4. Section\n\n## 5. Section", "## 5. Section\n\n## 4. Section"),
        ):
            with self.subTest(text=text):
                self.plan(text)
                self.assert_rejected("expected H2 sections 1 through 11 in order")

    def test_wrong_or_duplicate_top_title_is_rejected(self):
        for text in (PLAN.replace("Quotient Design Plan", "Other project"), PLAN + "# Extra title\n"):
            with self.subTest(text=text):
                self.plan(text)
                self.assert_rejected("expected one leading H1")

    def test_heading_like_lines_inside_fences_are_not_counted(self):
        self.plan(PLAN + "```mermaid\n## 77. Example\n```\n~~~text\n# literal\n~~~~\n")
        result = self.validate_fixture()
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_unclosed_fence_is_rejected(self):
        self.plan(PLAN + "````text\n```\n")
        self.assert_rejected("unclosed fenced code block")


if __name__ == "__main__":
    unittest.main(verbosity=2)
