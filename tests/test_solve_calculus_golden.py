#!/usr/bin/env python3
"""Render and verify Solve tab calculus SVG goldens in light and dark modes (QT-081).

The draw-command snapshots are pinned by ui/solve_calculus_tests.blood against
quotient_ui.solve_calculus.golden_snapshot. The scene shows the structured
calculus input bar (Derivative, Integral, Limit, and Series chips with the
[a, b], from, and to bound pills) and the typeset definite integral result.
Typeset commands come from ui/typeset.blood. Pass --write to regenerate the
SVGs.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TESTS = ROOT / "ui" / "solve_calculus_tests.blood"
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
THEMES = ("light", "dark")


def design_colors():
    text = DESIGN.read_text()
    return {f"#{v.upper()}" for v in re.findall(r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", text)}


def pinned_snapshot(tests, theme):
    marker = f'let golden = r##"{theme} result scene='
    start = tests.find(marker)
    assert start >= 0, f"missing pinned {theme} snapshot in ui/solve_calculus_tests.blood"
    start += len('let golden = r##"')
    end = tests.find('"##', start)
    assert end >= 0, f"unterminated pinned {theme} snapshot"
    return tests[start:end]


def render_svg(commands):
    lines = commands.strip().splitlines()
    m = re.match(
        r"(light|dark) result scene=([0-9.]+)x([0-9.]+) column=([0-9.]+),([0-9.]+) action=(\w+)$",
        lines[0],
    )
    assert m, f"bad header: {lines[0]}"
    w, h = m.group(2), m.group(3)
    assert float(m.group(5)) <= 760.0, "Solve column wider than 760 px"
    body = []
    strokes = 0
    rules = 0
    for line in lines[1:]:
        if not line:
            continue
        parts = line.split(" ")
        kind = parts[0]
        if kind == "ui_rect":
            _, x, y, rw, rh, rx, fill, stroke = parts
            rx_attr = f' rx="{rx}"' if float(rx) > 0.0 else ""
            stroke_attr = f' stroke="{stroke}" stroke-width="1"' if stroke != "none" else ""
            body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}"{rx_attr} fill="{fill}"{stroke_attr}/>')
        elif kind == "ui_text":
            mt = re.match(r'^ui_text ([0-9.]+) ([0-9.]+) ([0-9.]+) (#[0-9A-F]{6}) (\w+) "(.*)"$', line)
            assert mt, f"bad ui_text line: {line}"
            x, y, size, fill, role, label = mt.groups()
            body.append(
                f'<text x="{x}" y="{y}" font-family="{FONTS[role]}" font-size="{size}" '
                f'fill="{fill}">{html.escape(label)}</text>'
            )
        elif kind == "math_text":
            mt = re.match(
                r'^math_text (-?[0-9.]+) (-?[0-9.]+) ([0-9.]+) (italic|normal) (#[0-9A-F]{6}) "(.*)"$',
                line,
            )
            assert mt, f"bad math_text line: {line}"
            x, y, size, style, fill, label = mt.groups()
            baseline = float(y) + float(size) * 0.78
            body.append(
                f'<text x="{x}" y="{baseline:.2f}" font-family="{FONT_MATH}" font-size="{size}" '
                f'font-style="{style}" fill="{fill}">{html.escape(label)}</text>'
            )
        elif kind == "math_rule":
            _, x, y, rw, rh, fill = parts
            body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}" fill="{fill}"/>')
            rules += 1
        elif kind == "math_stroke":
            _, x0, y0, x1, y1, thickness, color = parts
            body.append(
                f'<line x1="{x0}" y1="{y0}" x2="{x1}" y2="{y1}" stroke="{color}" '
                f'stroke-width="{thickness}" stroke-linecap="round"/>'
            )
            strokes += 1
        else:
            raise AssertionError(f"unknown draw command: {line}")
    assert strokes >= 5, "golden snapshot has no typeset integral sign"
    assert rules >= 1, "golden snapshot has no typeset fraction bar in the result"
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">\n'
        + "\n".join(body)
        + "\n</svg>\n"
    )


def main():
    write = "--write" in sys.argv[1:]
    colors = design_colors()
    tests = TESTS.read_text()
    failed = False
    for theme in THEMES:
        svg_path = GOLDENS / f"solve-calculus-{theme}.svg"
        commands = pinned_snapshot(tests, theme)
        assert commands.startswith(f"{theme} result "), f"bad header in {theme} snapshot"
        for color in re.findall(r"#[0-9A-F]{6}", commands):
            assert color in colors, f"{color} in the {theme} snapshot is not a ui/design.blood token"
        expected = render_svg(commands)
        if write:
            svg_path.write_text(expected)
            print(f"wrote {svg_path.relative_to(ROOT)}")
            svg = expected
        else:
            svg = svg_path.read_text() if svg_path.exists() else ""
            if svg != expected:
                print(f"golden drift: {svg_path.relative_to(ROOT)}")
                failed = True
        for needle in (
            ">Derivative</text>",
            ">Integral</text>",
            ">Limit</text>",
            ">Series</text>",
            ">[a, b]</text>",
            ">from 0</text>",
            ">to 1</text>",
            ">Definite integral</text>",
            ">Answer</text>",
            ">Computed with definite_integral, 3 steps recorded</text>",
        ):
            assert needle in svg, f"missing {needle!r} in {svg_path.relative_to(ROOT)}"
    if failed:
        return 1
    print("solve calculus goldens match pinned snapshots (chips, bound pills, typeset result, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
