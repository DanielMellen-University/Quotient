#!/usr/bin/env python3
"""Math keypad golden checks (QT-063): the open keypad drawer in light and dark modes.

The goldens ui/goldens/math-keypad-light.svg and math-keypad-dark.svg are
layout and palette snapshots of the keypad math bar in
ui/math_keypad.blood with the drawer open on the Basic tab. Positions
follow the control rects the native surface reports for a 960x640 frame,
and every color is a token hex parsed from ui/design.blood.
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
FONT = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONTS = {"ui": FONT, "mono": MONO, "math": MATH}

WIDTH = 960
HEIGHT = 300
INPUT = "sin(x)"
TOGGLE = "\u2328"
TABS = [("Basic", 36.0, 59.0), ("Trig", 99.0, 52.0), ("Calculus", 155.0, 80.0), ("Greek", 239.0, 59.0)]
ROWS = [
    [("sqrt", 36.0, 54.2), ("x^2", 98.2, 46.6), ("x^n", 152.8, 46.6), ("a/b", 207.4, 46.6),
     ("( )", 262.0, 46.6), ("|x|", 316.6, 46.6)],
    [("+", 36.0, 31.5), ("-", 75.5, 31.5), ("*", 115.1, 31.5), ("/", 154.6, 31.5),
     ("=", 194.2, 31.5), (",", 233.7, 31.5)],
]
ROW_Y = [173.2, 218.5]


def f(v):
    return f"{v:.1f}"


def rect(x, y, w, h, rx, fill, stroke=None):
    s = f'<rect x="{f(x)}" y="{f(y)}" width="{f(w)}" height="{f(h)}" rx="{f(rx)}" fill="{fill}"'
    if stroke:
        s += f' stroke="{stroke}" stroke-width="1"'
    return s + "/>"


def text(x, y, size, fill, role, label, anchor=None):
    a = f' text-anchor="{anchor}"' if anchor else ""
    return (f'<text x="{f(x)}" y="{f(y)}" font-family="{FONTS[role]}" font-size="{size}" '
            f'fill="{fill}"{a}>{escape(label)}</text>')


def render(theme, t):
    body = [rect(0, 0, WIDTH, HEIGHT, 0, t["canvas"])]
    body.append(text(24.0, 42.0, 14, t["muted"], "ui", "Expression"))
    # Math input bar with the keyboard toggle inside its right edge.
    body.append(rect(24.0, 48.0, 912.0, 40.0, 8.0, t["surface"], t["hairline"]))
    body.append(text(36.0, 72.0, 14, t["ink"], "mono", INPUT))
    body.append(rect(908.5, 55.4, 23.5, 25.2, 6.0, t["accent"]))
    body.append(text(908.5 + 23.5 / 2, 72.6, 14, t["accent_ink"], "ui", TOGGLE, "middle"))
    body.append(text(24.0, 106.0, 14, t["muted"], "math", "sin(x)"))
    # Open drawer: tab strip and the Basic key grid.
    body.append(rect(24.0, 120.0, 912.0, 148.0, 12.0, t["surface"], t["hairline"]))
    for i, (label, x, w) in enumerate(TABS):
        active = i == 0
        body.append(rect(x, 133.2, w, 28.0, 14.0, t["accent"] if active else t["canvas"]))
        body.append(text(x + w / 2, 151.6, 13, t["accent_ink"] if active else t["muted"], "ui", label, "middle"))
    for row, y in zip(ROWS, ROW_Y):
        for label, x, w in row:
            body.append(rect(x, y, w, 33.2, 8.0, t["canvas"], t["hairline"]))
            body.append(text(x + w / 2, y + 21.6, 14, t["ink"], "math", label, "middle"))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" '
            f'viewBox="0 0 {WIDTH} {HEIGHT}" data-theme="{theme}">\n'
            + "\n".join(body) + "\n</svg>\n")


def main():
    palettes, _curves = parse_tokens()
    write = "--write" in sys.argv[1:]
    failed = False
    for theme in ("light", "dark"):
        path = GOLDENS / f"math-keypad-{theme}.svg"
        expected = render(theme, palettes[theme])
        if write:
            path.write_text(expected)
            print(f"wrote {path.relative_to(ROOT)}")
            svg = expected
        else:
            svg = path.read_text() if path.exists() else ""
            if svg != expected:
                print(f"golden drift: {path.relative_to(ROOT)}")
                failed = True
        for label in ("Basic", "Trig", "Calculus", "Greek", "sqrt", "x^2", "sin(x)", TOGGLE):
            assert f">{escape(label)}</text>" in svg, f"missing {label} in math-keypad-{theme}.svg"
    if failed:
        return 1
    print("math keypad goldens match ui/design.blood tokens (open drawer, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
