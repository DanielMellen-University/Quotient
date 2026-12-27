#!/usr/bin/env python3
"""Render and verify number-line interval visualizer SVG goldens (QT-064).

The draw-command snapshots are pinned by ui/interval_visualizer_tests.blood
against quotient_ui.interval_visualizer.golden_bounded_snapshot and
golden_union_snapshot. Each scene shows the Solve result card with the
answer and the number line for (-2, 2) or (-inf, -2) U [1, inf), in light
and dark modes. Pass --write to regenerate the SVGs.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TESTS = ROOT / "ui" / "interval_visualizer_tests.blood"
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
SCENES = ("bounded", "union")
THEMES = ("light", "dark")
NUM = r"-?[0-9.]+"


def design_colors():
    text = DESIGN.read_text()
    return {f"#{v.upper()}" for v in re.findall(r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", text)}


def pinned_snapshot(tests, scene, theme):
    marker = f'let golden = r##"{theme} card scene='
    start = 0
    found = []
    while True:
        at = tests.find(marker, start)
        if at < 0:
            break
        at += len('let golden = r##"')
        end = tests.find('"##', at)
        assert end >= 0, f"unterminated pinned {theme} snapshot"
        found.append(tests[at:end])
        start = end
    want = "(-2, 2)" if scene == "bounded" else "(-inf, -2) U [1, inf)"
    matches = [s for s in found if s.splitlines()[0].endswith(f'notation="{want}"')]
    assert len(matches) == 1, f"missing pinned {scene} {theme} snapshot in ui/interval_visualizer_tests.blood"
    return matches[0]


def line(parts, color_index):
    _, x0, y0, x1, y1, width = parts[:6]
    color = parts[color_index]
    return (
        f'<line x1="{x0}" y1="{y0}" x2="{x1}" y2="{y1}" stroke="{color}" '
        f'stroke-width="{width}" stroke-linecap="round"/>'
    )


def render_svg(commands):
    lines = commands.strip().splitlines()
    m = re.match(
        r'(light|dark) card scene=([0-9.]+)x([0-9.]+) notation="(.*)"$',
        lines[0],
    )
    assert m, f"bad header: {lines[0]}"
    w, h = m.group(2), m.group(3)
    body = []
    counts = {"axis": 0, "arrow_head": 0, "segment": 0, "ray_arrow": 0, "endpoint": 0, "label": 0}
    for text in lines[1:]:
        if not text:
            continue
        parts = text.split(" ")
        kind = parts[0]
        if kind == "ui_rect":
            _, x, y, rw, rh, rx, fill, stroke = parts
            rx_attr = f' rx="{rx}"' if float(rx) > 0.0 else ""
            stroke_attr = f' stroke="{stroke}" stroke-width="1"' if stroke != "none" else ""
            body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}"{rx_attr} fill="{fill}"{stroke_attr}/>')
        elif kind == "ui_text":
            mt = re.match(r'^ui_text ([0-9.]+) ([0-9.]+) ([0-9.]+) (#[0-9A-F]{6}) (\w+) "(.*)"$', text)
            assert mt, f"bad ui_text line: {text}"
            x, y, size, fill, role, label = mt.groups()
            body.append(
                f'<text x="{x}" y="{y}" font-family="{FONTS[role]}" font-size="{size}" '
                f'fill="{fill}">{html.escape(label)}</text>'
            )
        elif kind in ("axis", "arrow_head", "segment", "ray_arrow", "tick"):
            assert len(parts) == 7, f"bad {kind} line: {text}"
            body.append(line(parts, 6))
            if kind in counts:
                counts[kind] += 1
        elif kind == "endpoint":
            me = re.match(
                r'^endpoint (closed|open) ([0-9.]+) ([0-9.]+) ([0-9.]+) (#[0-9A-F]{6}) (#[0-9A-F]{6})$', text
            )
            assert me, f"bad endpoint line: {text}"
            state, cx, cy, r, fill, stroke = me.groups()
            sw = "0" if state == "closed" else "2"
            body.append(
                f'<circle class="endpoint-{state}" cx="{cx}" cy="{cy}" r="{r}" fill="{fill}" '
                f'stroke="{stroke}" stroke-width="{sw}"/>'
            )
            counts["endpoint"] += 1
        elif kind == "label":
            ml = re.match(r'^label ([0-9.]+) ([0-9.]+) ([0-9.]+) (#[0-9A-F]{6}) "(.*)"$', text)
            assert ml, f"bad label line: {text}"
            x, y, size, fill, label = ml.groups()
            body.append(
                f'<text class="axis-label" x="{x}" y="{y}" font-family="{FONT_MATH}" font-size="{size}" '
                f'fill="{fill}">{html.escape(label)}</text>'
            )
            counts["label"] += 1
        else:
            raise AssertionError(f"unknown draw command: {text}")
    assert counts["axis"] == 1, "golden snapshot has no number line axis"
    assert counts["arrow_head"] == 4, "golden snapshot is missing the axis arrows to -inf and inf"
    assert counts["segment"] >= 1, "golden snapshot has no highlighted solution segment"
    assert counts["endpoint"] == 2, "golden snapshot should mark two bounds"
    assert counts["label"] == 5, "golden snapshot should label -inf, inf, zero, and two bounds"
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">\n'
        + "\n".join(body)
        + "\n</svg>\n"
    ), counts


def main():
    write = "--write" in sys.argv[1:]
    colors = design_colors()
    tests = TESTS.read_text()
    failed = False
    for scene in SCENES:
        for theme in THEMES:
            svg_path = GOLDENS / f"interval-visualizer-{scene}-{theme}.svg"
            commands = pinned_snapshot(tests, scene, theme)
            for color in re.findall(r"#[0-9A-F]{6}", commands):
                assert color in colors, f"{color} in the {scene} {theme} snapshot is not a ui/design.blood token"
            expected, _ = render_svg(commands)
            if write:
                svg_path.write_text(expected)
                print(f"wrote {svg_path.relative_to(ROOT)}")
                svg = expected
            else:
                svg = svg_path.read_text() if svg_path.exists() else ""
                if svg != expected:
                    print(f"golden drift: {svg_path.relative_to(ROOT)}")
                    failed = True
            if scene == "bounded":
                needles = (">(-2, 2)</text>", ">x^2 - 4 &lt; 0</text>", 'class="endpoint-open"')
                assert svg.count('class="endpoint-open"') == 2, f"bounded scene needs two hollow bounds in {svg_path.name}"
                assert 'class="endpoint-closed"' not in svg, f"bounded scene has a closed bound in {svg_path.name}"
            else:
                needles = (">(-inf, -2) U [1, inf)</text>", ">(x - 1)/(x + 2) &gt;= 0</text>", 'class="endpoint-open"', 'class="endpoint-closed"')
            for needle in (">Answer</text>",) + needles:
                assert needle in svg, f"missing {needle!r} in {svg_path.relative_to(ROOT)}"
            assert ">-\u221e</text>" in svg and ">\u221e</text>" in svg, f"missing infinity labels in {svg_path.name}"
            assert "\u2014" not in svg, f"em dash in {svg_path.name}"
    if failed:
        return 1
    print("interval visualizer goldens match pinned snapshots (bounded and union, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
