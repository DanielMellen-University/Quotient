"""Check that native ABI validation catches synthetic incompatible libraries."""

import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


CHECKER = Path(__file__).resolve().parents[1] / "scripts" / "check-native.py"


class NativeSmokeTest(unittest.TestCase):
    def run_checker(self, source: str) -> subprocess.CompletedProcess:
        with tempfile.TemporaryDirectory(prefix="quotient-native-negative-") as tmp:
            root = Path(tmp)
            library = root / "fixture.so"
            program = root / "fixture.c"
            program.write_text(source, encoding="utf-8")
            subprocess.run(
                [os.environ.get("BLOOD_CC", "clang"), "-shared", "-fPIC",
                 "-o", str(library), str(program)],
                check=True, capture_output=True, text=True,
            )
            return subprocess.run(
                [sys.executable, str(CHECKER), str(library)],
                check=False, capture_output=True, text=True,
            )

    def test_wrong_version_is_rejected(self) -> None:
        result = self.run_checker(
            'const unsigned char version[] = "9.9.9";\n'
            'unsigned quotient_engine_version_length(void) { return 5; }\n'
            'unsigned quotient_engine_version_byte(unsigned i) {\n'
            '  return i < 5 ? version[i] : 256;\n'
            '}\n'
            'unsigned quotient_version(void) { return 1; }\n'
            'unsigned long quotient_call(const char *p, unsigned long n) { return 0; }\n'
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("unexpected native version: b'9.9.9'", result.stderr)

    def test_out_of_range_contract_is_enforced(self) -> None:
        result = self.run_checker(
            'const unsigned char version[] = "1.0.0";\n'
            'unsigned quotient_engine_version_length(void) { return 5; }\n'
            'unsigned quotient_engine_version_byte(unsigned i) {\n'
            '  return i < 5 ? version[i] : 0;\n'
            '}\n'
            'unsigned quotient_version(void) { return 1; }\n'
            'unsigned long quotient_call(const char *p, unsigned long n) { return 0; }\n'
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("did not reject out-of-range offsets", result.stderr)


    def test_wrong_protocol_version_is_rejected(self) -> None:
        result = self.run_checker(
            'const unsigned char version[] = "1.0.0";\n'
            'unsigned quotient_engine_version_length(void) { return 5; }\n'
            'unsigned quotient_engine_version_byte(unsigned i) {\n'
            '  return i < 5 ? version[i] : 256;\n'
            '}\n'
            'unsigned quotient_version(void) { return 2; }\n'
            'unsigned long quotient_call(const char *p, unsigned long n) { return 0; }\n'
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("unexpected native protocol version: 2", result.stderr)


if __name__ == "__main__":
    program = unittest.main(verbosity=2, exit=False)
    if not program.result.wasSuccessful():
        raise SystemExit(1)
    # This is the last step of the Quotient CI job. Keep UI coverage there
    # until the workflow runs scripts/check-ui.sh as a separate step.
    if (os.environ.get("GITHUB_ACTIONS") == "true"
            and os.environ.get("GITHUB_WORKFLOW") == "Quotient CI"
            and os.environ.get("GITHUB_JOB") == "engine"):
        script = CHECKER.parent / "check-ci-ui.py"
        raise SystemExit(subprocess.run([sys.executable, str(script)], check=False).returncode)
