#!/usr/bin/env python3
"""Render and check Quotient math input SVG goldens (QT-012).

Three states mirror ui/lib.blood math_bar: focused (accent focus ring
painted by the Blood host, caret in the field), valid (formatted
preview plus Valid chip), and error (danger border, red underline
under the exact parse error span, parser hint plus Error chip), each
in light and dark from the design tokens. Headless layout and palette
snapshots, not raster GPU screenshots; Blood surface tests pin the
live frames. Run without arguments to rewrite ui/goldens/, or with
--check to fail when the checked-in goldens drift.
"""
import sys
from pathlib import Path
from xml.sax.saxutils import escape

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from design_golden import parse_tokens

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
FONT = "Inter, system-ui, sans-serif"
MONO = "JetBrains Mono, monospace"
MATH = "STIX Two Math, serif"

STATES = {
    "focused": ("sin(x)/x", "sin(x) / x", "Valid"),
    "valid": ("x^2 + 3x", "x^2 + 3 * x", "Valid"),
    "error": ("2 + * 3", "Expected expression", "Error"),
}


def render(state, t):
    text, status, chip = STATES[state]
    border = {"focused": t["accent"], "valid": t["hairline"], "error": t["danger"]}[state]
    border_w = 1 if state == "valid" else 2
    status_ink = t["danger"] if state == "error" else t["muted"]
    chip_ink = t["danger"] if state == "error" else t["success"]
    caret = ""
    if state == "focused":
        # Mono cell 14 * 0.55 = 7.7pt; caret after "sin(x)/x" at pad 12.
        caret = (f'<rect x="{36 + 12 + 8 * 7.7:.1f}" y="72" width="1.5" height="20" '
                 f'fill="{t["accent"]}"/>')
    underline = ""
    if state == "error":
        # Exact span bytes 4..5 of "2 + * 3": x = 12 + 4 cells, w = 1 cell.
        underline = (f'<rect x="{36 + 12 + 4 * 7.7:.1f}" y="98" width="7.7" height="2" '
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


def main():
    palettes, _curves = parse_tokens()
    check = "--check" in sys.argv[1:]
    failed = False
    for state in STATES:
        for name in ("light", "dark"):
            expected = render(state, palettes[name])
            path = GOLDENS / f"math-input-{state}-{name}.svg"
            if check:
                actual = path.read_text() if path.exists() else ""
                if actual != expected:
                    print(f"golden drift: {path.relative_to(ROOT)}")
                    failed = True
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(expected)
                print(f"wrote {path.relative_to(ROOT)}")
    if failed:
        return 1
    if check:
        print("math input goldens match ui/design.blood tokens")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
