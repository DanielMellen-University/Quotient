#!/usr/bin/env python3
"""Render and verify split-screen workspace SVG goldens in light and dark modes (QT-098).

The draw-command snapshots are pinned by ui/split_screen_tests.blood against
quotient_ui.split_screen.golden_snapshot. The 1440x900 scene shows the top bar
with the Split toggle on, Solve on the left with the solved quadratic, Graph
this, and the Derivative result for y = x^3 - 3x, and the live Graph on the
right with the plotted curves, pinned roots, and the contextual action bar.
A 1 px divider separates the panes. Canvas commands (grid lines, curve paths,
and pins) follow the UI commands and are stored in canvas-local coordinates,
offset by the canvas origin in the header. Pass --write to regenerate the SVGs.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TESTS = ROOT / "ui" / "split_screen_tests.blood"
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
THEMES = ("light", "dark")
CANVAS_W = 687.0
CANVAS_H = 659.0

REQUIRED_LABELS = (
    "Quotient", "Solve", "Graph", "Split", "Graph this", "x = 2, x = 3",
    "3 * x^2 - 3", "Derivative", "Integral", "Roots", "Extrema", "Taylor",
    "Overlay derivative", "y = x^3 - 3x", "(2, 0)", "(3, 0)",
)


def design_colors():
    text = DESIGN.read_text()
    return {f"#{v.upper()}" for v in re.findall(r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", text)}


def pinned_snapshot(tests, theme):
    marker = f'let golden = r##"{theme} scene='
    start = tests.find(marker)
    assert start >= 0, f"missing pinned {theme} snapshot in ui/split_screen_tests.blood"
    start += len('let golden = r##"')
    end = tests.find('"##', start)
    assert end >= 0, f"unterminated pinned {theme} snapshot"
    return tests[start:end]


def render_svg(commands, theme):
    lines = commands.strip().splitlines()
    m = re.match(
        r'(light|dark) scene=([0-9.]+)x([0-9.]+) canvas=([0-9.]+),([0-9.]+) ratio=([0-9.]+) split=(on|off)$',
        lines[0],
    )
    assert m, f"bad header: {lines[0]}"
    assert m.group(1) == theme, f"header theme {m.group(1)} is not {theme}"
    assert (m.group(2), m.group(3)) == ("1440.00", "900.00"), f"golden must be 1440x900, got {m.group(2)}x{m.group(3)}"
    assert m.group(7) == "on", "golden must show split mode on"
    ratio = float(m.group(6))
    assert 0.30 <= ratio <= 0.70, f"divider ratio {ratio} outside [0.30, 0.70]"
    w, h = m.group(2), m.group(3)
    ox, oy = float(m.group(4)), float(m.group(5))
    content = [line for line in lines[1:] if line]
    last_text = max(i for i, line in enumerate(content) if line.startswith("ui_text "))
    body = []
    grid = []
    paths = []
    curves = 0
    divider = False
    for i, line in enumerate(content):
        parts = line.split(" ")
        kind = parts[0]
        in_canvas = i > last_text
        if kind == "ui_rect":
            _, x, y, rw, rh, rx, fill, stroke = parts
            if not in_canvas and float(rw) == 1.0 and float(x) == 720.0 and float(rh) > 800.0:
                divider = True
            rx_attr = f' rx="{rx}"' if float(rx) > 0.0 else ""
            stroke_attr = f' stroke="{stroke}" stroke-width="1"' if stroke != "none" else ""
            if in_canvas:
                grid.append(
                    f'<rect x="{float(x) + ox:.2f}" y="{float(y) + oy:.2f}" width="{rw}" height="{rh}"{rx_attr} '
                    f'fill="{fill}"{stroke_attr}/>'
                )
            else:
                body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}"{rx_attr} fill="{fill}"{stroke_attr}/>')
        elif kind == "ui_text":
            mt = re.match(r'^ui_text ([0-9.]+) ([0-9.]+) ([0-9.]+) (#[0-9A-F]{6}) (\w+) "(.*)"$', line)
            assert mt, f"bad ui_text line: {line}"
            x, y, size, fill, role, label = mt.groups()
            body.append(
                f'<text x="{x}" y="{y}" font-family="{FONTS[role]}" font-size="{size}" '
                f'fill="{fill}">{html.escape(label)}</text>'
            )
        elif kind == "ui_dot":
            _, x, y, r, fill, stroke = parts
            stroke_attr = f' stroke="{stroke}" stroke-width="2"' if stroke != "none" else ""
            if in_canvas:
                grid.append(f'<circle cx="{float(x) + ox:.2f}" cy="{float(y) + oy:.2f}" r="{r}" fill="{fill}"{stroke_attr}/>')
            else:
                body.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}"{stroke_attr}/>')
        elif kind == "curve_path":
            style, width, color = parts[2], parts[3], parts[4].upper()
            pts = []
            for pair in parts[5:]:
                px, py = pair.split(",")
                pts.append(f"{float(px) + ox:.2f},{float(py) + oy:.2f}")
            assert len(pts) >= 2, f"curve path with fewer than 2 points: {line[:80]}"
            dash = ' stroke-dasharray="10 6"' if style == "dashed" else ""
            paths.append(
                f'<polyline data-curve="{parts[1]}" fill="none" stroke="{color}" '
                f'stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round"{dash} '
                f'points="{" ".join(pts)}"/>'
            )
            curves += 1
        else:
            raise AssertionError(f"unknown draw command: {line}")
    assert curves >= 3, f"golden snapshot has {curves} plotted curves, expected 3"
    assert divider, "golden snapshot has no 1 px divider at x = 720"
    clip = (
        f'<defs><clipPath id="split-canvas"><rect x="{ox:.2f}" y="{oy:.2f}" '
        f'width="{CANVAS_W:.2f}" height="{CANVAS_H:.2f}" rx="10"/></clipPath></defs>'
    )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">\n'
        + clip
        + "\n"
        + "\n".join(body)
        + f'\n<g clip-path="url(#split-canvas)">\n'
        + "\n".join(grid)
        + "\n</g>\n"
        + '<g clip-path="url(#split-canvas)">\n'
        + "\n".join(paths)
        + "\n</g>\n"
        + "\n</svg>\n"
    )


def main():
    write = "--write" in sys.argv[1:]
    colors = design_colors()
    tests = TESTS.read_text()
    failed = False
    for theme in THEMES:
        svg_path = GOLDENS / f"split-screen-{theme}.svg"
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
        for label in REQUIRED_LABELS:
            assert f">{html.escape(label)}</text>" in svg, f"missing {label!r} in {svg_path.relative_to(ROOT)}"
        assert svg.count("<polyline data-curve=") >= 3, f"missing plotted curves in {svg_path.relative_to(ROOT)}"
    if failed:
        return 1
    print("split-screen goldens match ui/design.blood tokens (1440x900 split workspace, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
