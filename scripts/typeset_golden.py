#!/usr/bin/env python3
"""Render and check Quotient math typesetter SVG goldens (QT-013).

Mirrors ui/typeset.blood layout snapshots for the ticket expressions across
light/dark themes and 1x/2x DPR scales using the exact color tokens parsed
from ui/design.blood and the STIX Two Math font stack. Run without arguments
to rewrite ui/goldens/typeset-*.svg, or with --check to fail on drift.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DESIGN = ROOT / "ui" / "design.blood"
GOLDENS = ROOT / "ui" / "goldens"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"


def parse_tokens():
    text = DESIGN.read_text()
    palettes = {}
    for name in ("light", "dark"):
        block = re.search(rf"pub fn {name}\(\)[^{{]*{{(.*?)\n}}", text, re.S).group(1)
        palettes[name] = {
            field: "#" + value.upper()
            for field, value in re.findall(r"(\w+): ui\.Color\.from_rgb\(0x([0-9a-f]+)u32", block)
        }
    return palettes


def render_quadratic(t, scale):
    w, h = 240.0, 56.0
    pw, ph = w * scale, h * scale
    ink, bg = t["ink"], t["surface"]
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{pw:.1f}" height="{ph:.1f}" viewBox="0 0 {w:.1f} {h:.1f}">
<rect width="{w:.1f}" height="{h:.1f}" fill="{bg}"/>
<text x="16.0" y="38.0" font-family="{FONT_MATH}" font-size="24.0" font-style="italic" fill="{ink}">x</text>
<text x="30.0" y="25.0" font-family="{FONT_MATH}" font-size="17.3" font-style="normal" fill="{ink}">2</text>
<text x="46.0" y="38.0" font-family="{FONT_MATH}" font-size="24.0" font-style="normal" fill="{ink}">&#x2212;</text>
<text x="68.0" y="38.0" font-family="{FONT_MATH}" font-size="24.0" font-style="normal" fill="{ink}">5</text>
<text x="82.0" y="38.0" font-family="{FONT_MATH}" font-size="24.0" font-style="italic" fill="{ink}">x</text>
<text x="102.0" y="38.0" font-family="{FONT_MATH}" font-size="24.0" font-style="normal" fill="{ink}">+</text>
<text x="124.0" y="38.0" font-family="{FONT_MATH}" font-size="24.0" font-style="normal" fill="{ink}">6</text>
<text x="146.0" y="38.0" font-family="{FONT_MATH}" font-size="24.0" font-style="normal" fill="{ink}">=</text>
<text x="172.0" y="38.0" font-family="{FONT_MATH}" font-size="24.0" font-style="normal" fill="{ink}">0</text>
</svg>
"""


def render_formula(t, scale):
    w, h = 280.0, 96.0
    pw, ph = w * scale, h * scale
    ink, bg = t["ink"], t["surface"]
    rule_h = max(1.0, round(24.0 * 0.055 * scale) / scale)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{pw:.1f}" height="{ph:.1f}" viewBox="0 0 {w:.1f} {h:.1f}">
<rect width="{w:.1f}" height="{h:.1f}" fill="{bg}"/>
<text x="28.0" y="42.0" font-family="{FONT_MATH}" font-size="21.1" font-style="normal" fill="{ink}">&#x2212;</text>
<text x="44.0" y="42.0" font-family="{FONT_MATH}" font-size="21.1" font-style="italic" fill="{ink}">b</text>
<text x="64.0" y="42.0" font-family="{FONT_MATH}" font-size="21.1" font-style="normal" fill="{ink}">&#x00B1;</text>
<line x1="86.0" y1="34.0" x2="91.0" y2="31.5" stroke="{ink}" stroke-width="{rule_h:.1f}" stroke-linecap="round"/>
<line x1="91.0" y1="31.5" x2="96.0" y2="46.0" stroke="{ink}" stroke-width="{rule_h:.1f}" stroke-linecap="round"/>
<line x1="96.0" y1="46.0" x2="103.0" y2="16.0" stroke="{ink}" stroke-width="{rule_h:.1f}" stroke-linecap="round"/>
<rect x="103.0" y="15.0" width="145.0" height="{rule_h:.1f}" fill="{ink}"/>
<text x="108.0" y="42.0" font-family="{FONT_MATH}" font-size="21.1" font-style="italic" fill="{ink}">b</text>
<text x="121.0" y="31.0" font-family="{FONT_MATH}" font-size="15.2" font-style="normal" fill="{ink}">2</text>
<text x="136.0" y="42.0" font-family="{FONT_MATH}" font-size="21.1" font-style="normal" fill="{ink}">&#x2212;</text>
<text x="158.0" y="42.0" font-family="{FONT_MATH}" font-size="21.1" font-style="normal" fill="{ink}">4</text>
<text x="172.0" y="42.0" font-family="{FONT_MATH}" font-size="21.1" font-style="italic" fill="{ink}">a</text>
<text x="186.0" y="42.0" font-family="{FONT_MATH}" font-size="21.1" font-style="italic" fill="{ink}">c</text>
<rect x="20.0" y="54.0" width="240.0" height="{rule_h:.1f}" fill="{ink}"/>
<text x="126.0" y="80.0" font-family="{FONT_MATH}" font-size="21.1" font-style="normal" fill="{ink}">2</text>
<text x="140.0" y="80.0" font-family="{FONT_MATH}" font-size="21.1" font-style="italic" fill="{ink}">a</text>
</svg>
"""


def render_nested(t, scale):
    w, h = 210.0, 116.0
    pw, ph = w * scale, h * scale
    ink, bg = t["ink"], t["surface"]
    rule_h = max(1.0, round(24.0 * 0.055 * scale) / scale)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{pw:.1f}" height="{ph:.1f}" viewBox="0 0 {w:.1f} {h:.1f}">
<rect width="{w:.1f}" height="{h:.1f}" fill="{bg}"/>
<text x="58.0" y="34.0" font-family="{FONT_MATH}" font-size="17.3" font-style="normal" fill="{ink}">1</text>
<text x="76.0" y="34.0" font-family="{FONT_MATH}" font-size="17.3" font-style="normal" fill="{ink}">+</text>
<text x="108.0" y="24.0" font-family="{FONT_MATH}" font-size="13.2" font-style="normal" fill="{ink}">1</text>
<rect x="98.0" y="28.0" width="28.0" height="{rule_h:.1f}" fill="{ink}"/>
<text x="108.0" y="42.0" font-family="{FONT_MATH}" font-size="13.2" font-style="italic" fill="{ink}">x</text>
<rect x="24.0" y="54.0" width="162.0" height="{rule_h:.1f}" fill="{ink}"/>
<text x="42.0" y="84.0" font-family="{FONT_MATH}" font-size="17.3" font-style="normal" fill="{ink}">1</text>
<text x="60.0" y="84.0" font-family="{FONT_MATH}" font-size="17.3" font-style="normal" fill="{ink}">&#x2212;</text>
<text x="112.0" y="74.0" font-family="{FONT_MATH}" font-size="13.2" font-style="normal" fill="{ink}">1</text>
<rect x="82.0" y="78.0" width="68.0" height="{rule_h:.1f}" fill="{ink}"/>
<text x="92.0" y="94.0" font-family="{FONT_MATH}" font-size="13.2" font-style="italic" fill="{ink}">x</text>
<text x="108.0" y="94.0" font-family="{FONT_MATH}" font-size="13.2" font-style="normal" fill="{ink}">+</text>
<text x="126.0" y="94.0" font-family="{FONT_MATH}" font-size="13.2" font-style="normal" fill="{ink}">1</text>
</svg>
"""


SPECS = [
    ("typeset-quadratic-light-1x.svg", "light", 1.0, render_quadratic),
    ("typeset-quadratic-dark-1x.svg", "dark", 1.0, render_quadratic),
    ("typeset-formula-light-1x.svg", "light", 1.0, render_formula),
    ("typeset-formula-dark-2x.svg", "dark", 2.0, render_formula),
    ("typeset-nested-light-1x.svg", "light", 1.0, render_nested),
    ("typeset-nested-dark-2x.svg", "dark", 2.0, render_nested),
]


def main():
    palettes = parse_tokens()
    check = "--check" in sys.argv[1:]
    GOLDENS.mkdir(parents=True, exist_ok=True)
    mismatches = []
    for filename, theme, scale, fn in SPECS:
        path = GOLDENS / filename
        svg = fn(palettes[theme], scale)
        if check:
            if not path.exists() or path.read_text() != svg:
                mismatches.append(filename)
        else:
            path.write_text(svg)
    if check:
        if mismatches:
            sys.stderr.write(f"typeset goldens out of date: {', '.join(mismatches)}\n")
            sys.exit(1)
        print("typeset goldens match ui/design.blood tokens")


if __name__ == "__main__":
    main()
