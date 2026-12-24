"""Exercise the design sanity checker on real docs and disposable fixtures."""

from hashlib import sha256
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
CHECKER = ROOT / "scripts/check-design.py"
APPROVED_REVISION = "1f352149f10d90b250c676b7e5c9414d77d327c4"
APPROVED_SHA256 = "9d02b3db17a7302629c569d62ee40628dc96ca00d2dfd673b829d84a2cc6e74c"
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

    def test_approved_plan_mirror_and_citation_are_pinned(self):
        data = (ROOT / "docs/DESIGN.md").read_bytes()
        self.assertEqual(sha256(data).hexdigest(), APPROVED_SHA256)
        citation = (ROOT / "docs" / ADR).read_text(encoding="utf-8")
        self.assertIn(f"/AgentBoard/blob/{APPROVED_REVISION}/plans/QUOTIENT.md", citation)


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


    def test_existing_relative_links_and_http_links_pass(self):
        (self.root / "README.md").write_text("# Overview\n", encoding="utf-8")
        (self.docs / "spaced name.md").write_text("# Read me\n", encoding="utf-8")
        self.plan(PLAN + '[root](../README.md) [space](spaced%20name.md "read me")\n'
                  '[remote](https://quotient-fixture.invalid/never-requested)\n')
        r = self.validate_fixture()
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_missing_and_malformed_inline_links_fail(self):
        for link, error in (
            ("[missing](NOT_WRITTEN.md)", "missing link target"),
            ("[unfinished](NOT_WRITTEN.md", "malformed inline Markdown link"),
            ("[bad scheme](file:///tmp/unreferenced)", "expected an HTTP(S) URL"),
            ("[bad host](http:///broken)", "expected an HTTP(S) URL"),
        ):
            with self.subTest(link=link):
                self.plan(PLAN + link + "\n")
                self.assert_rejected(error)

    def test_percent_encoded_parent_traversal_is_rejected(self):
        self.plan(PLAN + "[escape](%2e%2e/%2e%2e/elsewhere.md)\n")
        self.assert_rejected("link leaves the repository")

    def test_symlink_outside_the_repo_is_rejected(self):
        outside = tempfile.TemporaryDirectory(prefix="quotient-test-outside-")
        self.addCleanup(outside.cleanup)
        external = Path(outside.name) / "outside.md"
        external.write_text("# Synthetic outside fixture\n", encoding="utf-8")
        (self.docs / "outside.md").symlink_to(external)
        self.plan(PLAN + "[escape](outside.md)\n")
        self.assert_rejected("link leaves the repository")

    def test_inline_code_and_fences_do_not_create_links(self):
        self.plan(PLAN + "\x60[example](missing.md)\x60\n"
                  "\x60\x60\x60markdown\n[example](missing.md)\n\x60\x60\x60\n")
        r = self.validate_fixture()
        self.assertEqual(r.returncode, 0, r.stderr)


    def test_named_reference_definitions_are_checked(self):
        (self.docs / "notes.md").write_text("# Notes\n", encoding="utf-8")
        self.plan(PLAN + '[See notes][DESIGN notes] and [design notes][].\n'
                  '[design notes]: notes.md "local notes"\n')
        r = self.validate_fixture()
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_missing_or_unsafe_reference_definitions_fail(self):
        cases = (
            ("[source][decision]\n", "undefined Markdown reference"),
            ("[source][decision]\n[decision]: missing.md\n", "missing link target"),
            ("[decision]: ../../../example.md\n", "link leaves the repository"),
            ("[x]: https://example.invalid\n[X]: https://example.invalid\n", "duplicate Markdown reference"),
        )
        for suffix, error in cases:
            with self.subTest(suffix=suffix):
                self.plan(PLAN + suffix)
                self.assert_rejected(error)


    def test_same_document_and_cross_file_heading_anchors(self):
        (self.docs / "notes.md").write_text(
            "# Notes\n\n## Built in Blood\n\n## Built in Blood\n\n## Résumé\n",
            encoding="utf-8",
        )
        self.plan(PLAN + "[local](#1-section) [first](notes.md#built-in-blood) "
                  "[duplicate](notes.md#built-in-blood-1) [encoded](notes.md#r%C3%A9sum%C3%A9)\n")
        r = self.validate_fixture()
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_missing_and_fenced_heading_anchors_fail(self):
        for fragment in ("absent", "example-only"):
            with self.subTest(fragment=fragment):
                self.plan(PLAN + f"[bad](#{fragment})\n\x60\x60\x60markdown\n## Example only\n\x60\x60\x60\n")
                self.assert_rejected("missing heading anchor")

    def test_many_distinct_fragment_targets_cannot_bypass_the_lookup_budget(self):
        links = []
        for i in range(17):
            path = self.docs / f"notes-{i}.md"
            path.write_text("# Notes\n", encoding="utf-8")
            links.append(f"[notes]({path.name}#notes)\n")
        self.plan(PLAN + "".join(links))
        self.assert_rejected("anchor checks exceed 16 distinct Markdown targets")


    def test_size_and_line_budgets_fail_before_markdown_scanning(self):
        for suffix, error in (
            (("short line\n" * 13000), "exceeds 131072 byte limit"),
            ("x" * 4097 + "\n", "exceeds 4096 character line limit"),
        ):
            with self.subTest(error=error):
                self.plan(PLAN + suffix)
                self.assert_rejected(error)

    def test_invalid_utf8_gets_a_document_specific_diagnostic(self):
        (self.docs / "DESIGN.md").write_bytes(b"\xff\xfe")
        self.assert_rejected("docs/DESIGN.md: expected UTF-8 Markdown")


if __name__ == "__main__":
    unittest.main(verbosity=2)
