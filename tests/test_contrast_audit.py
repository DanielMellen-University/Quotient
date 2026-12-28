#!/usr/bin/env python3
"""Tests for the WCAG AA contrast audit (QT-107)."""
import importlib.util
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "check-contrast.py"

spec = importlib.util.spec_from_file_location("check_contrast", SCRIPT)
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


def run(*args):
    return subprocess.run(
        [sys.executable, str(SCRIPT), *args], capture_output=True, text=True, check=False
    )


class ContrastAuditTest(unittest.TestCase):
    def copy_sources(self, tmp):
        root = Path(tmp)
        (root / "ui").mkdir()
        for name in ("design.blood", "settings_drawer.blood", "a11y.blood"):
            shutil.copy(ROOT / "ui" / name, root / "ui" / name)
        return root

    def test_ratio_matches_wcag_reference_values(self):
        self.assertAlmostEqual(audit.contrast_ratio(0x000000, 0xFFFFFF), 21.0, places=3)
        self.assertAlmostEqual(audit.contrast_ratio(0x777777, 0xFFFFFF), 4.48, places=2)
        self.assertAlmostEqual(audit.contrast_ratio(0xFFFFFF, 0xFFFFFF), 1.0, places=3)

    def test_reads_real_palette_tokens_from_sources(self):
        palettes, base = audit.load_palettes(ROOT)
        self.assertEqual(base["light"]["canvas"], 0xFAFAFA)
        self.assertEqual(base["light"]["subtle"], 0x8A8A92)
        self.assertEqual(base["dark"]["canvas"], 0x111214)
        self.assertEqual(palettes["high-contrast light"]["ink"], 0x000000)
        self.assertEqual(palettes["high-contrast dark"]["hairline"], 0xFFFFFF)
        self.assertEqual(palettes["light"]["subtle"], 0x6E6E76)
        self.assertEqual(palettes["dark"]["subtle"], 0x8A909A)

    def test_repository_palettes_pass(self):
        result = run()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("0 violations", result.stdout)
        for name in ("light", "dark", "high-contrast light", "high-contrast dark"):
            self.assertIn(f"{name}: ", result.stdout)

    def test_low_contrast_text_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self.copy_sources(tmp)
            design = root / "ui" / "design.blood"
            design.write_text(design.read_text().replace("0x141416u32", "0xd0d0d0u32", 1))
            result = run("--root", str(root))
            self.assertEqual(result.returncode, 1)
            self.assertIn("FAIL", result.stdout)

    def test_low_contrast_focus_ring_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self.copy_sources(tmp)
            settings = root / "ui" / "settings_drawer.blood"
            settings.write_text(settings.read_text().replace("0x8fd3ffu32", "0x101010u32", 1))
            result = run("--root", str(root))
            self.assertEqual(result.returncode, 1)
            self.assertIn("focus ring", result.stdout)

    def test_missing_palette_is_an_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self.copy_sources(tmp)
            (root / "ui" / "design.blood").write_text("namespace quotient_ui.design\n")
            result = run("--root", str(root))
            self.assertEqual(result.returncode, 2)


if __name__ == "__main__":
    unittest.main()
