#!/usr/bin/env python3
"""Design golden checks: SVG snapshots match the Blood tokens."""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def test_goldens_match_tokens():
    result = subprocess.run(
        [sys.executable, "scripts/design_golden.py", "--check"],
        cwd=ROOT, capture_output=True, text=True,
    )
    assert result.returncode == 0, result.stdout + result.stderr


def test_goldens_pin_ticket_palettes():
    light = (ROOT / "ui/goldens/showcase-light.svg").read_text()
    dark = (ROOT / "ui/goldens/showcase-dark.svg").read_text()
    assert "#FAFAFA" in light and "#141416" in light
    assert "#111214" in dark and "#EAECEF" in dark
    for curve in ("#0072B2", "#E69F00", "#009E73", "#D55E00", "#CC79A7", "#56B4E9"):
        assert curve in light and curve in dark
    for label in ("Solve", "Graph", "Simplify", "Factor", "Verified", "x = 2"):
        assert label in light and label in dark


def test_light_and_dark_goldens_differ():
    light = (ROOT / "ui/goldens/showcase-light.svg").read_text()
    dark = (ROOT / "ui/goldens/showcase-dark.svg").read_text()
    assert light != dark
    assert 'fill="#FAFAFA"' in light and 'fill="#111214"' in dark
    assert 'fill="#111214"' not in light and 'fill="#FAFAFA"' not in dark


if __name__ == "__main__":
    test_goldens_match_tokens()
    test_goldens_pin_ticket_palettes()
    test_light_and_dark_goldens_differ()
    print("design golden tests passed")
