"""Offline failure tests for the exact Blood release bootstrap."""

import os
from pathlib import Path
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
INSTALLER = ROOT / "scripts" / "install-blood.sh"


class InstallerTest(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory(prefix="quotient-installer-test-")
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.calls = self.root / "curl-calls"
        mock = self.root / "curl"
        mock.write_text(
            '#!/bin/sh\n'
            'printf "one fetch\\n" >> "$QUOTIENT_MOCK_CALLS"\n'
            'while [ "$#" -gt 0 ]; do\n'
            '  if [ "$1" = "--output" ]; then\n'
            '    printf "%s\\n" "tampered installer fixture" > "$2"\n'
            '    exit 0\n'
            '  fi\n'
            '  shift\n'
            'done\n'
            'exit 7\n',
            encoding="utf-8",
        )
        mock.chmod(0o700)

    def run_installer(self, destination: Path) -> subprocess.CompletedProcess:
        env = {
            **os.environ,
            "PATH": str(self.root) + os.pathsep + os.environ["PATH"],
            "QUOTIENT_MOCK_CALLS": str(self.calls),
            "RUNNER_TEMP": str(self.root),
        }
        return subprocess.run(
            ["bash", str(INSTALLER), str(destination)],
            env=env, capture_output=True, text=True, check=False,
        )

    def test_tampered_installer_stops_before_archive_or_install(self) -> None:
        destination = self.root / "toolchain"
        result = self.run_installer(destination)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("Pinned Blood installer blob mismatch", result.stderr)
        self.assertEqual(self.calls.read_text().splitlines(), ["one fetch"])
        self.assertFalse(destination.exists())
        self.assertEqual(list(self.root.glob("quotient-blood.*")), [])

    def test_existing_directory_is_not_modified_or_contacted(self) -> None:
        destination = self.root / "toolchain"
        destination.mkdir()
        marker = destination / "keep.txt"
        marker.write_text("keep me", encoding="utf-8")
        result = self.run_installer(destination)
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertIn("Refusing to reuse", result.stderr)
        self.assertEqual(marker.read_text(), "keep me")
        self.assertFalse(self.calls.exists())

    def test_dangling_symlink_is_not_replaced(self) -> None:
        destination = self.root / "toolchain"
        missing = self.root / "not-created"
        destination.symlink_to(missing)
        result = self.run_installer(destination)
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertTrue(destination.is_symlink())
        self.assertFalse(missing.exists())
        self.assertFalse(self.calls.exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
