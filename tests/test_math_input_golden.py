#!/usr/bin/env python3
"""Math input golden checks: focused, valid, and error SVG snapshots."""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def test_goldens_match_tokens():
    result = subprocess.run(
        [sys.executable, "scripts/math_input_golden.py", "--check"],
        cwd=ROOT, capture_output=True, text=True,
    )
    assert result.returncode == 0, result.stdout + result.stderr


def test_goldens_pin_math_input_states():
    for name in ("light", "dark"):
        focused = (ROOT / f"ui/goldens/math-input-focused-{name}.svg").read_text()
        valid = (ROOT / f"ui/goldens/math-input-valid-{name}.svg").read_text()
        error = (ROOT / f"ui/goldens/math-input-error-{name}.svg").read_text()
        assert "sin(x)/x" in focused and "sin(x) / x" in focused
        assert "x^2 + 3x" in valid and "x^2 + 3 * x" in valid and "Valid" in valid
        assert "2 + * 3" in error and "Expected expression" in error and "Error" in error
    dark_error = (ROOT / "ui/goldens/math-input-error-dark.svg").read_text()
    assert "#F2B8B5" in dark_error
    light_error = (ROOT / "ui/goldens/math-input-error-light.svg").read_text()
    assert "#B3261E" in light_error


if __name__ == "__main__":
    test_goldens_match_tokens()
    test_goldens_pin_math_input_states()
    print("math input golden tests passed")
