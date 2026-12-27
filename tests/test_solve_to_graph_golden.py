#!/usr/bin/env python3
"""Render and verify Solve-to-Graph SVG goldens in light and dark modes (QT-086).

The draw-command snapshots are pinned in ui/solve_to_graph_tests.blood against
quotient_ui.solve_to_graph.golden_quadratic, which solves x^2 - 5x + 6 = 0 with
the engine, runs Graph this, and snapshots the linked Graph view. This script
reads those pinned snapshots, checks every color against ui/design.blood, and
renders or checks ui/goldens/solve-to-graph-<theme>.svg. Pass --write to
regenerate the SVGs.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"
TESTS = ROOT / "ui" / "solve_to_graph_tests.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
THEMES = ("light", "dark")
SHADE_OPACITY = "0.18"
NUM = r"-?[0-9]+(?:\.[0-9]+)?"


def design_colors():
    text = DESIGN.read_text()
    colors = {f"#{v.upper()}" for v in re.findall(r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", text)}
    # Curve palette entries are written the same way in curve_color.
    return colors


def pinned_snapshot(tests, theme):
    m = re.search(
        rf'test "golden quadratic {theme} snapshot matches" \{{\s*let golden = r##"(.*?)"##',
        tests,
        re.S,
    )
    assert m, f"missing pinned {theme} snapshot in ui/solve_to_graph_tests.blood"
    return m.group(1)


def render_svg(commands, theme):
    lines = commands.strip().splitlines()
    m = re.match(r"(light|dark) curves=([0-9]+) pins=([0-9]+) scene=([0-9.]+)x([0-9.]+)$", lines[0])
    assert m, f"bad header: {lines[0]}"
    assert m.group(1) == theme, f"header theme {m.group(1)} is not {theme}"
    w, h = m.group(4), m.group(5)
    body = []
    for line in lines[1:]:
        if not line:
            continue
        if line.startswith("ui_rect "):
            _, x, y, rw, rh, rx, fill, stroke = line.split(" ")
            rx_attr = f' rx="{rx}"' if float(rx) > 0.0 else ""
            stroke_attr = f' stroke="{stroke}" stroke-width="1"' if stroke != "none" else ""
            body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}"{rx_attr} fill="{fill}"{stroke_attr}/>')
        elif line.startswith("ui_shade "):
            _, x, y, rw, rh, fill = line.split(" ")
            body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}" fill="{fill}" fill-opacity="{SHADE_OPACITY}"/>')
        elif line.startswith("ui_line "):
            _, x1, y1, x2, y2, sw, stroke = line.split(" ")
            body.append(
                f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{stroke}" '
                f'stroke-width="{sw}" stroke-linecap="round"/>'
            )
        elif line.startswith("ui_dot "):
            _, cx, cy, r, fill, stroke = line.split(" ")
            body.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="2"/>')
        elif line.startswith("ui_text "):
            mt = re.match(r'^ui_text (' + NUM + r') (' + NUM + r') (' + NUM + r') (#[0-9A-F]{6}) (\w+) "(.*)"$', line)
            assert mt, f"bad ui_text line: {line}"
            x, y, size, fill, role, label = mt.groups()
            body.append(
                f'<text x="{x}" y="{y}" font-family="{FONTS[role]}" font-size="{size}" '
                f'fill="{fill}">{html.escape(label)}</text>'
            )
        else:
            raise AssertionError(f"unknown draw command: {line}")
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
        svg_path = GOLDENS / f"solve-to-graph-{theme}.svg"
        commands = pinned_snapshot(tests, theme)
        assert commands.startswith(f"{theme} curves=2 pins=2 "), f"bad header for {theme}"
        for color in re.findall(r"#[0-9A-F]{6}", commands):
            assert color in colors, f"{color} in the {theme} snapshot is not a ui/design.blood token"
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
        for needle in (">(2, 0)</text>", ">(3, 0)</text>", ">x^2 - 5x + 6 = 0</text>", ">Graph</text>", "<line ", "<circle "):
            assert needle in svg, f"missing {needle!r} in {svg_path.relative_to(ROOT)}"
        assert svg.count("<circle ") == 2, f"expected 2 pinned roots in {svg_path.relative_to(ROOT)}"
        assert "\u2014" not in svg, f"em dash in {svg_path.relative_to(ROOT)}"
    if failed:
        return 1
    print("solve-to-graph goldens match ui/design.blood tokens (quadratic roots pinned, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
