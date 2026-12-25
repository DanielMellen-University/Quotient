#!/usr/bin/env python3
"""Render and check Quotient app shell SVG goldens (QT-011).

Four frames mirror ui/lib.blood plus ui/shell.blood: desktop
1280x800 and narrow 430x900, each in light and dark, painted with
the exact token hexes parsed from ui/design.blood. Desktop centers
the Solve | Graph segmented control in the top bar; narrow stacks
wordmark and actions above a centered segmented control. This is a
headless layout and palette snapshot, not a raster screenshot of
the GPU surface. Run without arguments to rewrite ui/goldens/, or
with --check to fail when the checked-in goldens drift.
"""
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from design_golden import parse_tokens

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
FONT = "Inter, system-ui, sans-serif"


def segmented(cx, y, t):
    return (
        f'<rect x="{cx - 88}" y="{y}" width="176" height="36" rx="18" '
        f'fill="{t["surface"]}" stroke="{t["hairline"]}"/>'
        f'<rect x="{cx - 84}" y="{y + 4}" width="84" height="28" rx="14" fill="{t["accent"]}"/>'
        f'<text x="{cx - 62}" y="{y + 23}" font-family="{FONT}" font-size="14" fill="{t["accent_ink"]}">Solve</text>'
        f'<text x="{cx + 18}" y="{y + 23}" font-family="{FONT}" font-size="14" fill="{t["muted"]}">Graph</text>'
    )


def actions(right, y, t, dark):
    label = "Dark mode: on" if dark else "Dark mode: off"
    return (
        f'<rect x="{right - 236}" y="{y}" width="132" height="32" rx="8" '
        f'fill="{t["surface"]}" stroke="{t["hairline"]}"/>'
        f'<text x="{right - 224}" y="{y + 21}" font-family="{FONT}" font-size="13" fill="{t["ink"]}">{label}</text>'
        f'<rect x="{right - 92}" y="{y}" width="92" height="32" rx="8" '
        f'fill="{t["surface"]}" stroke="{t["hairline"]}"/>'
        f'<text x="{right - 76}" y="{y + 21}" font-family="{FONT}" font-size="13" fill="{t["ink"]}">Settings</text>'
    )


def solve_body(x, y, w, t):
    return (
        f'<text x="{x}" y="{y}" font-family="{FONT}" font-size="13" fill="{t["muted"]}">Expression</text>'
        f'<rect x="{x}" y="{y + 12}" width="{w}" height="40" rx="8" '
        f'fill="{t["surface"]}" stroke="{t["hairline"]}"/>'
        f'<text x="{x + 12}" y="{y + 37}" font-family="{FONT}" font-size="15" fill="{t["ink"]}">sin(x)</text>'
        f'<rect x="{x}" y="{y + 72}" width="{w}" height="150" rx="12" '
        f'fill="{t["surface"]}" stroke="{t["hairline"]}"/>'
        f'<text x="{x + 16}" y="{y + 98}" font-family="{FONT}" font-size="12" fill="{t["muted"]}">Typeset preview</text>'
        f'<text x="{x + 16}" y="{y + 150}" font-family="STIX Two Math, serif" font-size="28" fill="{t["ink"]}">(x^2 + 1) / 2</text>'
    )


def render(mode, name, t):
    dark = name == "dark"
    if mode == "desktop":
        w, h, pad = 1280, 800, 24
        content = 1120
        x = (w - content) // 2
        top = (
            f'<text x="{pad}" y="48" font-family="{FONT}" font-size="20" fill="{t["ink"]}">Quotient</text>'
            + segmented(w // 2, 24, t)
            + actions(w - pad, 26, t, dark)
            + f'<rect x="{x}" y="76" width="{content}" height="1" fill="{t["hairline"]}"/>'
        )
        body = solve_body(x, 116, content, t)
    else:
        w, h, pad = 430, 900, 16
        content = w - pad * 2
        top = (
            f'<text x="{pad}" y="40" font-family="{FONT}" font-size="20" fill="{t["ink"]}">Quotient</text>'
            + actions(w - pad, 18, t, dark)
            + segmented(w // 2, 62, t)
            + f'<rect x="{pad}" y="112" width="{content}" height="1" fill="{t["hairline"]}"/>'
        )
        body = solve_body(pad, 148, content, t)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
        f'viewBox="0 0 {w} {h}">\n'
        f'<rect width="{w}" height="{h}" fill="{t["canvas"]}"/>\n'
        f"{top}\n{body}\n</svg>\n"
    )


def main():
    palettes, _curves = parse_tokens()
    check = "--check" in sys.argv[1:]
    failed = False
    for mode in ("desktop", "narrow"):
        for name in ("light", "dark"):
            expected = render(mode, name, palettes[name])
            path = GOLDENS / f"shell-{mode}-{name}.svg"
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
        print("shell goldens match ui/design.blood tokens")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
