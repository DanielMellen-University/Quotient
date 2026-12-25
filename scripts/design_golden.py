#!/usr/bin/env python3
"""Render and check Quotient design showcase SVG goldens (QT-010).

The goldens mirror ui/showcase.blood: title, segmented tab, divider,
buttons, chips, result card, and curve swatches, painted with the
exact token hexes parsed from ui/design.blood. This is a headless
layout and palette snapshot, not a raster screenshot of the GPU
surface. Run without arguments to rewrite ui/goldens/, or with
--check to fail when the checked-in goldens drift from the tokens.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESIGN = ROOT / "ui" / "design.blood"
GOLDENS = ROOT / "ui" / "goldens"


def parse_tokens():
    text = DESIGN.read_text()
    palettes = {}
    for name in ("light", "dark"):
        block = re.search(rf"pub fn {name}\(\)[^{{]*{{(.*?)\n}}", text, re.S).group(1)
        palettes[name] = {
            field: "#" + value.upper()
            for field, value in re.findall(r"(\w+): ui\.Color\.from_rgb\(0x([0-9a-f]+)u32", block)
        }
    curve_block = re.search(r"pub fn curve_color.*?\n}", text, re.S).group(0)
    curves = ["#" + v.upper() for v in re.findall(r"from_rgb\(0x([0-9a-f]+)u32", curve_block)]
    assert len(curves) == 6, curves
    return palettes, curves


def render(name, t, curves):
    swatches = "".join(
        f'<rect x="{24 + i * 40}" y="356" width="32" height="12" rx="4" fill="{c}"/>'
        for i, c in enumerate(curves)
    )
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
<rect width="640" height="400" fill="{t['canvas']}"/>
<text x="24" y="44" font-family="Inter, system-ui, sans-serif" font-size="20" fill="{t['ink']}">Quotient design system</text>
<rect x="24" y="60" width="160" height="32" rx="16" fill="{t['surface']}" stroke="{t['hairline']}"/>
<rect x="28" y="64" width="76" height="24" rx="12" fill="{t['accent']}"/>
<text x="48" y="80" font-family="Inter, system-ui, sans-serif" font-size="14" fill="{t['accent_ink']}">Solve</text>
<text x="118" y="80" font-family="Inter, system-ui, sans-serif" font-size="14" fill="{t['muted']}">Graph</text>
<rect x="24" y="108" width="592" height="1" fill="{t['hairline']}"/>
<rect x="24" y="124" width="88" height="36" rx="8" fill="{t['accent']}"/>
<text x="48" y="147" font-family="Inter, system-ui, sans-serif" font-size="14" fill="{t['accent_ink']}">Solve</text>
<rect x="120" y="124" width="96" height="36" rx="8" fill="{t['surface']}" stroke="{t['hairline']}"/>
<text x="140" y="147" font-family="Inter, system-ui, sans-serif" font-size="14" fill="{t['ink']}">Graph it</text>
<rect x="224" y="124" width="80" height="36" rx="8" fill="none"/>
<text x="244" y="147" font-family="Inter, system-ui, sans-serif" font-size="14" fill="{t['ink']}">Clear</text>
<rect x="24" y="176" width="96" height="28" rx="14" fill="{t['accent']}"/>
<text x="42" y="195" font-family="Inter, system-ui, sans-serif" font-size="12" fill="{t['accent_ink']}">Simplify</text>
<rect x="128" y="176" width="80" height="28" rx="14" fill="{t['surface']}" stroke="{t['hairline']}"/>
<text x="150" y="195" font-family="Inter, system-ui, sans-serif" font-size="12" fill="{t['ink']}">Factor</text>
<text x="224" y="195" font-family="Inter, system-ui, sans-serif" font-size="12" fill="{t['success']}">Verified</text>
<rect x="24" y="220" width="592" height="112" rx="12" fill="{t['surface']}" stroke="{t['hairline']}"/>
<text x="40" y="244" font-family="Inter, system-ui, sans-serif" font-size="12" fill="{t['muted']}">Result</text>
<text x="40" y="284" font-family="STIX Two Math, serif" font-size="28" fill="{t['ink']}">x = 2</text>
<text x="40" y="312" font-family="JetBrains Mono, monospace" font-size="12" fill="{t['muted']}">(2.000, 0.000)</text>
{swatches}
</svg>
'''


def main():
    palettes, curves = parse_tokens()
    check = "--check" in sys.argv[1:]
    failed = False
    for name in ("light", "dark"):
        expected = render(name, palettes[name], curves)
        path = GOLDENS / f"showcase-{name}.svg"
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
        print("design goldens match ui/design.blood tokens")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
