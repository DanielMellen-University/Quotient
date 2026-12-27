#!/usr/bin/env python3
"""Render and check Quotient Solve tab SVG goldens (QT-060).

Four frames mirror ui/lib.blood plus ui/solve.blood: empty state
with the four starter examples and solved state for
x^2 - 5x + 6 = 0, each in light and dark, painted with the exact
token hexes parsed from ui/design.blood. The Solve column is the
centered 760px column from the ticket. This is a headless layout
and palette snapshot, not a raster screenshot of the GPU surface.
Run without arguments to rewrite ui/goldens/, or with --check to
fail when the checked-in goldens drift.
"""
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from design_golden import parse_tokens

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
FONT = "Inter, system-ui, sans-serif"
MATH = "STIX Two Math, serif"
W, H = 1280, 800
COLUMN = 760
X = (W - COLUMN) // 2
EXAMPLES = [
    "x^2 - 5x + 6 = 0",
    "factor(x^3 - 8)",
    "2x + y = 5, x - y = 1",
    "x^2 - 4 < 0",
]
CHIPS = ["Auto", "Simplify", "Factor", "Expand", "Solve"]


def header(t, dark):
    label = "Dark mode: on" if dark else "Dark mode: off"
    return (
        f'<text x="24" y="48" font-family="{FONT}" font-size="20" fill="{t["ink"]}">Quotient</text>'
        f'<rect x="{W // 2 - 88}" y="24" width="176" height="36" rx="18" fill="{t["surface"]}" stroke="{t["hairline"]}"/>'
        f'<rect x="{W // 2 - 84}" y="28" width="84" height="28" rx="14" fill="{t["accent"]}"/>'
        f'<text x="{W // 2 - 62}" y="47" font-family="{FONT}" font-size="14" fill="{t["accent_ink"]}">Solve</text>'
        f'<text x="{W // 2 + 18}" y="47" font-family="{FONT}" font-size="14" fill="{t["muted"]}">Graph</text>'
        f'<rect x="{W - 260}" y="26" width="132" height="32" rx="8" fill="{t["surface"]}" stroke="{t["hairline"]}"/>'
        f'<text x="{W - 248}" y="47" font-family="{FONT}" font-size="13" fill="{t["ink"]}">{label}</text>'
        f'<rect x="{W - 116}" y="26" width="92" height="32" rx="8" fill="{t["surface"]}" stroke="{t["hairline"]}"/>'
        f'<text x="{W - 100}" y="47" font-family="{FONT}" font-size="13" fill="{t["ink"]}">Settings</text>'
        f'<rect x="80" y="76" width="1120" height="1" fill="{t["hairline"]}"/>'
    )


def chips(t):
    out = []
    x = X
    for i, label in enumerate(CHIPS):
        w = 28 + len(label) * 8
        fill = t["accent"] if i == 0 else t["surface"]
        ink = t["accent_ink"] if i == 0 else t["ink"]
        out.append(
            f'<rect x="{x}" y="196" width="{w}" height="30" rx="15" fill="{fill}" stroke="{t["hairline"]}"/>'
            f'<text x="{x + 14}" y="216" font-family="{FONT}" font-size="13" fill="{ink}">{label}</text>'
        )
        x += w + 8
    out.append(
        f'<rect x="{X + COLUMN - 104}" y="194" width="104" height="34" rx="8" fill="{t["accent"]}"/>'
        f'<text x="{X + COLUMN - 84}" y="216" font-family="{FONT}" font-size="14" fill="{t["accent_ink"]}">Solve now</text>'
    )
    return "".join(out)


def render(state, name, t):
    dark = name == "dark"
    solved = state == "solved"
    input_text = "x^2 - 5x + 6 = 0" if solved else ""
    body = [
        f'<text x="{X}" y="116" font-family="{FONT}" font-size="13" fill="{t["muted"]}">Expression</text>',
        f'<rect x="{X}" y="128" width="{COLUMN}" height="40" rx="8" fill="{t["surface"]}" stroke="{t["hairline"]}"/>',
        f'<text x="{X + 12}" y="153" font-family="{FONT}" font-size="15" fill="{t["ink"]}">{input_text}</text>',
        f'<text x="{X}" y="188" font-family="{FONT}" font-size="13" fill="{t["muted"]}">{"Ready" if solved else "Type an expression, for example sin(x)"}</text>',
        chips(t),
    ]
    if solved:
        body.append(
            f'<rect x="{X}" y="248" width="{COLUMN}" height="170" rx="12" fill="{t["surface"]}" stroke="{t["hairline"]}"/>'
            f'<text x="{X + 16}" y="276" font-family="{FONT}" font-size="12" fill="{t["muted"]}">Answer</text>'
            f'<text x="{X + 16}" y="330" font-family="{MATH}" font-size="30" fill="{t["ink"]}">x = 2, x = 3</text>'
            f'<text x="{X + 16}" y="368" font-family="{FONT}" font-size="13" fill="{t["muted"]}">x^2 - 5x + 6 = 0</text>'
            f'<text x="{X + 16}" y="392" font-family="{FONT}" font-size="13" fill="{t["muted"]}">Solved with solve, steps recorded</text>'
        )
    else:
        rows = "".join(
            f'<rect x="{X + 16}" y="{300 + i * 46}" width="{COLUMN - 32}" height="36" rx="8" fill="{t["canvas"]}" stroke="{t["hairline"]}"/>'
            f'<text x="{X + 28}" y="{323 + i * 46}" font-family="{FONT}" font-size="14" fill="{t["ink"]}">{ex}</text>'
            for i, ex in enumerate(EXAMPLES)
        )
        body.append(
            f'<rect x="{X}" y="248" width="{COLUMN}" height="252" rx="12" fill="{t["surface"]}" stroke="{t["hairline"]}"/>'
            f'<text x="{X + 16}" y="276" font-family="{FONT}" font-size="12" fill="{t["muted"]}">Try one</text>'
            + rows
        )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">\n'
        f'<rect width="{W}" height="{H}" fill="{t["canvas"]}"/>\n'
        + header(t, dark)
        + "".join(body)
        + "\n</svg>\n"
    )


def main():
    palettes, _curves = parse_tokens()
    check = "--check" in sys.argv[1:]
    failed = False
    for state in ("empty", "solved"):
        for name in ("light", "dark"):
            expected = render(state, name, palettes[name])
            path = GOLDENS / f"solve-{state}-{name}.svg"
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
        print("solve goldens match")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
