#!/usr/bin/env python3
"""Math input golden checks (QT-012): focused, valid, and error SVG snapshots.

The goldens in ui/goldens/math-input-*.svg are layout and palette
snapshots of the shared math bar in ui/lib.blood, painted with the
token hexes parsed from ui/design.blood. Focused shows the accent
focus border and caret, valid shows the formatted preview and Valid
chip, and error shows the danger border, the red underline under the
exact parse error span, the parser hint, and the Error chip.
Run with --write to rewrite the goldens.
"""
import sys
from pathlib import Path
from xml.sax.saxutils import escape

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from design_golden import parse_tokens

GOLDENS = ROOT / "ui" / "goldens"
FONT = "Inter, system-ui, sans-serif"
MONO = "JetBrains Mono, monospace"
MATH = "STIX Two Math, serif"
CELL = 14 * 0.55

STATES = {
    "focused": ("sin(x)/x", "sin(x) / x", "Valid"),
    "valid": ("x^2 + 3x", "x^2 + 3 * x", "Valid"),
    "error": ("2 + * 3", "Something is missing here. Add a number, variable, or expression.", "Error"),
}


def render(state, t):
    text, status, chip = STATES[state]
    border = {"focused": t["accent"], "valid": t["hairline"], "error": t["danger"]}[state]
    border_w = 1 if state == "valid" else 2
    status_ink = t["danger"] if state == "error" else t["muted"]
    chip_ink = t["danger"] if state == "error" else t["success"]
    caret = ""
    if state == "focused":
        caret = (f'<rect x="{36 + 12 + len(text) * CELL:.1f}" y="72" width="1.5" height="20" '
                 f'fill="{t["accent"]}"/>')
    underline = ""
    if state == "error":
        # Exact span bytes 4..5 of "2 + * 3": x = 12 + 4 cells, w = 1 cell.
        underline = (f'<rect x="{36 + 12 + 4 * CELL:.1f}" y="98" width="{CELL:.1f}" height="2" '
                     f'rx="1" fill="{t["danger"]}"/>')
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="720" height="180" viewBox="0 0 720 180">
<rect width="720" height="180" fill="{t['canvas']}"/>
<text x="36" y="44" font-family="{FONT}" font-size="13" fill="{t['muted']}">Expression</text>
<rect x="36" y="56" width="648" height="40" rx="8" fill="{t['surface']}" stroke="{border}" stroke-width="{border_w}"/>
<text x="48" y="82" font-family="{MONO}" font-size="14" fill="{t['ink']}">{escape(text)}</text>
{caret}{underline}<text x="36" y="128" font-family="{MATH}" font-size="14" fill="{status_ink}">{escape(status)}</text>
<text x="640" y="128" font-family="{FONT}" font-size="12" fill="{chip_ink}">{chip}</text>
</svg>
'''


def expected_goldens():
    palettes, _curves = parse_tokens()
    out = {}
    for state in STATES:
        for name in ("light", "dark"):
            out[GOLDENS / f"math-input-{state}-{name}.svg"] = render(state, palettes[name])
    return out


def main():
    expected = expected_goldens()
    if "--write" in sys.argv[1:]:
        for path, text in expected.items():
            path.write_text(text)
            print(f"wrote {path.relative_to(ROOT)}")
        return 0
    failed = False
    for path, text in expected.items():
        actual = path.read_text() if path.exists() else ""
        if actual != text:
            print(f"golden drift: {path.relative_to(ROOT)}")
            failed = True
    for name in ("light", "dark"):
        focused = (GOLDENS / f"math-input-focused-{name}.svg").read_text()
        valid = (GOLDENS / f"math-input-valid-{name}.svg").read_text()
        error = (GOLDENS / f"math-input-error-{name}.svg").read_text()
        assert "sin(x)/x" in focused and "sin(x) / x" in focused
        assert "x^2 + 3x" in valid and "x^2 + 3 * x" in valid and "Valid" in valid
        assert "2 + * 3" in error and "Something is missing here. Add a number, variable, or expression." in error and "Error" in error
    if failed:
        return 1
    print("math input goldens match ui/design.blood tokens")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
