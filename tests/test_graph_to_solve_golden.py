#!/usr/bin/env python3
"""Render and verify Graph-to-Solve action bar SVG goldens in light and dark modes (QT-087).

The draw-command snapshots are pinned by ui/graph_to_solve_tests.blood against
quotient_ui.graph_to_solve.golden_snapshot. The scene shows the Graph tab with
y = x^3 - 3x plotted and selected, and the contextual curve action bar with
Derivative, Integral, Roots, Extrema, Taylor, and Overlay derivative. Canvas
commands (grid lines and curve paths) are stored in canvas-local coordinates
and are offset by the canvas origin in the header. Pass --write to regenerate
the SVGs.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TESTS = ROOT / "ui" / "graph_to_solve_tests.blood"
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
THEMES = ("light", "dark")
CANVAS_W = 960.0
CANVAS_H = 724.0

BAR_LABELS = ("Derivative", "Integral", "Roots", "Extrema", "Taylor", "Overlay derivative")


def design_colors():
    text = DESIGN.read_text()
    colors = {f"#{v.upper()}" for v in re.findall(r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", text)}
    return colors


def pinned_snapshot(tests, theme):
    marker = f'let golden = r##"{theme} scene='
    start = tests.find(marker)
    assert start >= 0, f"missing pinned {theme} snapshot in ui/graph_to_solve_tests.blood"
    start += len('let golden = r##"')
    end = tests.find('"##', start)
    assert end >= 0, f"unterminated pinned {theme} snapshot"
    return tests[start:end]


def render_svg(commands, theme):
    lines = commands.strip().splitlines()
    m = re.match(
        r'(light|dark) scene=([0-9.]+)x([0-9.]+) canvas=([0-9.]+),([0-9.]+) selected="(.*)"$',
        lines[0],
    )
    assert m, f"bad header: {lines[0]}"
    assert m.group(1) == theme, f"header theme {m.group(1)} is not {theme}"
    assert m.group(6) == "y = x^3 - 3x", f"golden must show y = x^3 - 3x selected, got {m.group(6)!r}"
    w, h = m.group(2), m.group(3)
    ox, oy = float(m.group(4)), float(m.group(5))
    body = []
    canvas = []
    curves = 0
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
        elif kind == "curve_path":
            style, width, color = parts[2], parts[3], parts[4].upper()
            pts = []
            for pair in parts[5:]:
                px, py = pair.split(",")
                pts.append(f"{float(px) + ox:.2f},{float(py) + oy:.2f}")
            assert len(pts) >= 2, f"curve path with fewer than 2 points: {line[:80]}"
            dash = ' stroke-dasharray="10 6"' if style == "dashed" else ""
            canvas.append(
                f'<polyline data-curve="{parts[1]}" fill="none" stroke="{color}" '
                f'stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round"{dash} '
                f'points="{" ".join(pts)}"/>'
            )
            curves += 1
        else:
            raise AssertionError(f"unknown draw command: {line}")
    assert curves >= 1, "golden snapshot has no plotted curve"
    clip = (
        f'<defs><clipPath id="gts-canvas"><rect x="{ox:.2f}" y="{oy:.2f}" '
        f'width="{CANVAS_W:.2f}" height="{CANVAS_H:.2f}"/></clipPath></defs>'
    )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">\n'
        + clip
        + "\n"
        + "\n".join(body[:1])
        + '\n<g clip-path="url(#gts-canvas)">\n'
        + "\n".join(canvas)
        + "\n</g>\n"
        + "\n".join(body[1:])
        + "\n</svg>\n"
    )


def main():
    write = "--write" in sys.argv[1:]
    colors = design_colors()
    tests = TESTS.read_text()
    failed = False
    for theme in THEMES:
        svg_path = GOLDENS / f"graph-to-solve-{theme}.svg"
        commands = pinned_snapshot(tests, theme)
        for color in re.findall(r"#[0-9A-Fa-f]{6}", commands):
            assert color.upper() in colors, f"{color} in the {theme} snapshot is not a ui/design.blood token"
        expected = render_svg(commands, theme)
        if write:
            svg_path.write_text(expected)
            print(f"wrote {svg_path.relative_to(ROOT)}")
            svg = expected
        else:
            svg = svg_path.read_text() if svg_path.exists() else ""
            if svg != expected:
                print(f"golden drift: {svg_path.relative_to(ROOT)}")
                failed = True
        for label in BAR_LABELS:
            assert f">{label}</text>" in svg, f"missing {label!r} in {svg_path.relative_to(ROOT)}"
        assert svg.count(">y = x^3 - 3x</text>") == 2, f"expected the curve label in the rail and the bar in {svg_path.relative_to(ROOT)}"
        assert "<polyline data-curve=" in svg, f"missing plotted curve in {svg_path.relative_to(ROOT)}"
    if failed:
        return 1
    print("graph-to-solve goldens match ui/design.blood tokens (curve action bar, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
