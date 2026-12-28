"""Backlog mirror checks cover the published ticket range and accidental drift."""

from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
CHECKER = ROOT / "scripts" / "check-backlog.py"
CURRENT = (ROOT / "BACKLOG.md").read_text(encoding="utf-8")
EXPECTED_FINAL = 184


class BacklogTest(unittest.TestCase):
    def run_checker(self, text: str) -> subprocess.CompletedProcess:
        with tempfile.TemporaryDirectory(prefix="quotient-backlog-test-") as tmp:
            path = Path(tmp) / "BACKLOG.md"
            path.write_text(text, encoding="utf-8")
            return subprocess.run(
                [sys.executable, str(CHECKER), str(path)],
                capture_output=True, text=True, check=False,
            )

    def test_current_mirror_is_complete(self) -> None:
        result = self.run_checker(CURRENT)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), f"Backlog: {EXPECTED_FINAL} titled tickets in ID order")

    def test_duplicate_is_not_mistaken_for_a_full_mirror(self) -> None:
        result = self.run_checker(CURRENT.replace("QT-002:", "QT-001:", 1))
        self.assertEqual(result.returncode, 1)
        self.assertIn("expected QT-002, found QT-001", result.stderr)

    def test_missing_final_ticket_cannot_pass(self) -> None:
        final_prefix = f"- **QT-{EXPECTED_FINAL:03}:"
        lines = CURRENT.splitlines()
        trimmed = [line for line in lines if not line.startswith(final_prefix)]
        self.assertEqual(len(trimmed), len(lines) - 1)
        result = self.run_checker("\n".join(trimmed))
        self.assertEqual(result.returncode, 1)
        self.assertIn(f"at least {EXPECTED_FINAL} titled tickets", result.stderr)


    def test_malformed_ticket_bullet_cannot_be_ignored(self) -> None:
        malformed = CURRENT + "\n- **QT-12:** malformed ticket\n"
        result = self.run_checker(malformed)
        self.assertEqual(result.returncode, 1)
        self.assertIn("expected a titled ticket", result.stderr)


    def test_out_of_order_tickets_are_rejected_without_count_drift(self) -> None:
        lines = CURRENT.splitlines()
        first = next(i for i, line in enumerate(lines) if line.startswith("- **QT-002:"))
        second = next(i for i, line in enumerate(lines) if line.startswith("- **QT-003:"))
        lines[first], lines[second] = lines[second], lines[first]
        result = self.run_checker("\n".join(lines))
        self.assertEqual(result.returncode, 1)
        self.assertIn("expected QT-002, found QT-003", result.stderr)


    def test_untracked_next_ticket_is_rejected(self) -> None:
        extra = f"\n- **QT-{EXPECTED_FINAL + 1:03}:** untracked ticket\n"
        result = self.run_checker(CURRENT + extra)
        self.assertEqual(result.returncode, 1)
        self.assertIn(f"exactly {EXPECTED_FINAL} titled tickets", result.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
