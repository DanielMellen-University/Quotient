#!/usr/bin/env python3
"""Render and check Quotient math typesetter SVG goldens (QT-013, QT-080).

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


def render_integral(t, scale):
    w, h = 216.0, 84.0
    pw, ph = w * scale, h * scale
    ink, bg = t["ink"], t["surface"]
    thick = max(1.0, round(24.0 * 0.055 * scale) / scale)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{pw:.1f}" height="{ph:.1f}" viewBox="0 0 {w:.1f} {h:.1f}">
<rect width="{w:.1f}" height="{h:.1f}" fill="{bg}"/>
<line x1="34.6" y1="22.1" x2="31.5" y2="19.0" stroke="{ink}" stroke-width="{thick:.1f}" stroke-linecap="round"/>
<line x1="31.5" y1="19.0" x2="29.0" y2="27.3" stroke="{ink}" stroke-width="{thick * 1.1:.1f}" stroke-linecap="round"/>
<line x1="29.0" y1="27.3" x2="27.1" y2="62.7" stroke="{ink}" stroke-width="{thick * 1.25:.1f}" stroke-linecap="round"/>
<line x1="27.1" y1="62.7" x2="24.6" y2="71.0" stroke="{ink}" stroke-width="{thick * 1.1:.1f}" stroke-linecap="round"/>
<line x1="24.6" y1="71.0" x2="21.5" y2="67.9" stroke="{ink}" stroke-width="{thick:.1f}" stroke-linecap="round"/>
<text x="37.0" y="29.5" font-family="{FONT_MATH}" font-size="17.3" font-style="normal" fill="{ink}">&#x03C0;</text>
<text x="33.1" y="70.2" font-family="{FONT_MATH}" font-size="17.3" font-style="normal" fill="{ink}">0</text>
<text x="58.0" y="51.7" font-family="{FONT_MATH}" font-size="24.0" font-style="normal" fill="{ink}">sin</text>
<text x="90.0" y="51.7" font-family="{FONT_MATH}" font-size="24.0" font-style="normal" fill="{ink}">(</text>
<text x="100.0" y="51.7" font-family="{FONT_MATH}" font-size="24.0" font-style="italic" fill="{ink}">x</text>
<text x="115.0" y="51.7" font-family="{FONT_MATH}" font-size="24.0" font-style="normal" fill="{ink}">)</text>
<text x="132.0" y="51.7" font-family="{FONT_MATH}" font-size="24.0" font-style="normal" fill="{ink}">d</text>
<text x="146.0" y="51.7" font-family="{FONT_MATH}" font-size="24.0" font-style="italic" fill="{ink}">x</text>
</svg>
"""


def render_limit(t, scale):
    w, h = 204.0, 92.0
    pw, ph = w * scale, h * scale
    ink, bg = t["ink"], t["surface"]
    rule_h = max(1.0, round(24.0 * 0.055 * scale) / scale)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{pw:.1f}" height="{ph:.1f}" viewBox="0 0 {w:.1f} {h:.1f}">
<rect width="{w:.1f}" height="{h:.1f}" fill="{bg}"/>
<text x="24.0" y="48.0" font-family="{FONT_MATH}" font-size="24.0" font-style="normal" fill="{ink}">lim</text>
<text x="18.0" y="69.5" font-family="{FONT_MATH}" font-size="17.3" font-style="italic" fill="{ink}">x</text>
<text x="31.0" y="69.5" font-family="{FONT_MATH}" font-size="17.3" font-style="normal" fill="{ink}">&#x2192;</text>
<text x="48.5" y="69.5" font-family="{FONT_MATH}" font-size="17.3" font-style="normal" fill="{ink}">0</text>
<text x="74.0" y="34.0" font-family="{FONT_MATH}" font-size="21.1" font-style="normal" fill="{ink}">sin</text>
<text x="102.0" y="34.0" font-family="{FONT_MATH}" font-size="21.1" font-style="normal" fill="{ink}">(</text>
<text x="111.0" y="34.0" font-family="{FONT_MATH}" font-size="21.1" font-style="italic" fill="{ink}">x</text>
<text x="124.0" y="34.0" font-family="{FONT_MATH}" font-size="21.1" font-style="normal" fill="{ink}">)</text>
<rect x="68.0" y="41.0" width="70.0" height="{rule_h:.1f}" fill="{ink}"/>
<text x="97.0" y="64.0" font-family="{FONT_MATH}" font-size="21.1" font-style="italic" fill="{ink}">x</text>
</svg>
"""


def render_deriv(t, scale):
    w, h = 192.0, 92.0
    pw, ph = w * scale, h * scale
    ink, bg = t["ink"], t["surface"]
    rule_h = max(1.0, round(24.0 * 0.055 * scale) / scale)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{pw:.1f}" height="{ph:.1f}" viewBox="0 0 {w:.1f} {h:.1f}">
<rect width="{w:.1f}" height="{h:.1f}" fill="{bg}"/>
<text x="34.0" y="34.0" font-family="{FONT_MATH}" font-size="21.1" font-style="normal" fill="{ink}">d</text>
<rect x="20.0" y="42.0" width="42.0" height="{rule_h:.1f}" fill="{ink}"/>
<text x="27.0" y="64.0" font-family="{FONT_MATH}" font-size="21.1" font-style="normal" fill="{ink}">d</text>
<text x="39.0" y="64.0" font-family="{FONT_MATH}" font-size="21.1" font-style="italic" fill="{ink}">x</text>
<line x1="78.0" y1="18.0" x2="73.0" y2="29.0" stroke="{ink}" stroke-width="{rule_h:.1f}" stroke-linecap="round"/>
<line x1="73.0" y1="29.0" x2="73.0" y2="57.0" stroke="{ink}" stroke-width="{rule_h:.1f}" stroke-linecap="round"/>
<line x1="73.0" y1="57.0" x2="78.0" y2="68.0" stroke="{ink}" stroke-width="{rule_h:.1f}" stroke-linecap="round"/>
<text x="86.0" y="49.0" font-family="{FONT_MATH}" font-size="24.0" font-style="italic" fill="{ink}">e</text>
<text x="101.0" y="36.0" font-family="{FONT_MATH}" font-size="17.3" font-style="italic" fill="{ink}">x</text>
<text x="112.0" y="27.0" font-family="{FONT_MATH}" font-size="13.2" font-style="normal" fill="{ink}">2</text>
<line x1="124.0" y1="18.0" x2="129.0" y2="29.0" stroke="{ink}" stroke-width="{rule_h:.1f}" stroke-linecap="round"/>
<line x1="129.0" y1="29.0" x2="129.0" y2="57.0" stroke="{ink}" stroke-width="{rule_h:.1f}" stroke-linecap="round"/>
<line x1="129.0" y1="57.0" x2="124.0" y2="68.0" stroke="{ink}" stroke-width="{rule_h:.1f}" stroke-linecap="round"/>
</svg>
"""


def render_matrix3x3(t, scale):
    w, h = 156.0, 112.0
    pw, ph = w * scale, h * scale
    ink, bg = t["ink"], t["surface"]
    thick = max(1.0, round(24.0 * 0.055 * scale) / scale)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{pw:.1f}" height="{ph:.1f}" viewBox="0 0 {w:.1f} {h:.1f}">
<rect width="{w:.1f}" height="{h:.1f}" fill="{bg}"/>
<rect x="22.0" y="14.0" width="8.0" height="{thick:.1f}" fill="{ink}"/>
<rect x="22.0" y="14.0" width="{thick:.1f}" height="84.0" fill="{ink}"/>
<rect x="22.0" y="96.7" width="8.0" height="{thick:.1f}" fill="{ink}"/>
<text x="40.0" y="34.0" font-family="{FONT_MATH}" font-size="20.4" font-style="normal" fill="{ink}">1</text>
<text x="72.0" y="34.0" font-family="{FONT_MATH}" font-size="20.4" font-style="normal" fill="{ink}">2</text>
<text x="104.0" y="34.0" font-family="{FONT_MATH}" font-size="20.4" font-style="normal" fill="{ink}">3</text>
<text x="40.0" y="62.0" font-family="{FONT_MATH}" font-size="20.4" font-style="normal" fill="{ink}">4</text>
<text x="72.0" y="62.0" font-family="{FONT_MATH}" font-size="20.4" font-style="normal" fill="{ink}">5</text>
<text x="104.0" y="62.0" font-family="{FONT_MATH}" font-size="20.4" font-style="normal" fill="{ink}">6</text>
<text x="40.0" y="90.0" font-family="{FONT_MATH}" font-size="20.4" font-style="normal" fill="{ink}">7</text>
<text x="72.0" y="90.0" font-family="{FONT_MATH}" font-size="20.4" font-style="normal" fill="{ink}">8</text>
<text x="104.0" y="90.0" font-family="{FONT_MATH}" font-size="20.4" font-style="normal" fill="{ink}">9</text>
<rect x="126.0" y="14.0" width="8.0" height="{thick:.1f}" fill="{ink}"/>
<rect x="132.7" y="14.0" width="{thick:.1f}" height="84.0" fill="{ink}"/>
<rect x="126.0" y="96.7" width="8.0" height="{thick:.1f}" fill="{ink}"/>
</svg>
"""


SPECS = [
    ("typeset-quadratic-light-1x.svg", "light", 1.0, render_quadratic),
    ("typeset-quadratic-dark-1x.svg", "dark", 1.0, render_quadratic),
    ("typeset-formula-light-1x.svg", "light", 1.0, render_formula),
    ("typeset-formula-dark-2x.svg", "dark", 2.0, render_formula),
    ("typeset-nested-light-1x.svg", "light", 1.0, render_nested),
    ("typeset-nested-dark-2x.svg", "dark", 2.0, render_nested),
    ("typeset-integral-light-1x.svg", "light", 1.0, render_integral),
    ("typeset-integral-dark-2x.svg", "dark", 2.0, render_integral),
    ("typeset-limit-light-1x.svg", "light", 1.0, render_limit),
    ("typeset-limit-dark-2x.svg", "dark", 2.0, render_limit),
    ("typeset-deriv-light-1x.svg", "light", 1.0, render_deriv),
    ("typeset-deriv-dark-2x.svg", "dark", 2.0, render_deriv),
    ("typeset-matrix3x3-light-1x.svg", "light", 1.0, render_matrix3x3),
    ("typeset-matrix3x3-dark-2x.svg", "dark", 2.0, render_matrix3x3),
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
