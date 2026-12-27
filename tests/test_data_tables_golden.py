#!/usr/bin/env python3
"""Render and verify data table SVG goldens in light and dark modes (QT-089).

Each ui/goldens/data-tables-<theme>.txt is the draw-command snapshot pinned by
ui/data_tables_tests.blood against quotient_ui.data_tables.golden_snapshot.
The scene shows the table panel for y = x^2 with the last x edited to 4 and
y = 16, plus the graph canvas with the plotted table points and the (4, 16)
hover tooltip. Canvas commands are stored in canvas-local coordinates and are
offset by the canvas origin in the header. Pass --write to regenerate SVGs.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
TESTS = ROOT / "ui" / "data_tables_tests.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
THEMES = ("light", "dark")
CANVAS_W = 620.0
CANVAS_H = 436.0
LABEL_BASELINE = 12.0


def fmt(v):
    return f"{v:.2f}"


def render_svg(commands):
    lines = commands.strip().splitlines()
    header = lines[0]
    m = re.match(
        r"(light|dark) scene=([0-9.]+)x([0-9.]+) canvas=([0-9.]+),([0-9.]+) tables=(\d+)$",
        header,
    )
    assert m, f"bad header: {header}"
    w, h = m.group(2), m.group(3)
    ox, oy = float(m.group(4)), float(m.group(5))
    body = []
    canvas = []
    markers = 0
    for line in lines[1:]:
        if not line:
            continue
        parts = line.split(" ")
        kind = parts[0]
        if kind == "ui_rect":
            _, x, y, rw, rh, rx, fill, stroke = parts
            rx_attr = f' rx="{rx}"' if float(rx) > 0.0 else ""
            stroke_attr = f' stroke="{stroke}" stroke-width="1"' if stroke != "none" else ""
            body.append(
                f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}"{rx_attr} fill="{fill}"{stroke_attr}/>'
            )
        elif kind == "ui_text":
            mt = re.match(r'^ui_text ([0-9.]+) ([0-9.]+) ([0-9.]+) (#[0-9A-F]{6}) (\w+) "(.*)"$', line)
            assert mt, f"bad ui_text line: {line}"
            x, y, size, fill, role, label = mt.groups()
            body.append(
                f'<text x="{x}" y="{y}" font-family="{FONTS[role]}" font-size="{size}" '
                f'fill="{fill}">{html.escape(label)}</text>'
            )
        elif kind in ("minor", "major", "axis"):
            x, y, rw, rh = (float(v) for v in parts[1:5])
            canvas.append(
                f'<rect x="{fmt(x + ox)}" y="{fmt(y + oy)}" width="{parts[3]}" '
                f'height="{parts[4]}" fill="{parts[5].upper()}"/>'
            )
        elif kind == "label":
            text = html.escape(line.split('"')[1])
            canvas.append(
                f'<text x="{fmt(float(parts[1]) + ox)}" y="{fmt(float(parts[2]) + oy + LABEL_BASELINE)}" '
                f'fill="{parts[5].upper()}" font-family="{FONT_MONO}" font-size="12">{text}</text>'
            )
        elif kind == "curve_path":
            style, width, color = parts[2], parts[3], parts[4].upper()
            pts = []
            for pair in parts[5:]:
                px, py = pair.split(",")
                pts.append(f"{fmt(float(px) + ox)},{fmt(float(py) + oy)}")
            dash = ' stroke-dasharray="10 6"' if style == "dashed" else ""
            canvas.append(
                f'<polyline data-curve="{parts[1]}" fill="none" stroke="{color}" '
                f'stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round"{dash} '
                f'points="{" ".join(pts)}"/>'
            )
        elif kind in ("table_filled", "table_hollow"):
            cx, cy, r, color, surface = parts[1], parts[2], parts[3], parts[4], parts[5]
            fill = surface if kind == "table_hollow" else color
            body_target = canvas
            body_target.append(
                f'<circle data-table-point="{kind[6:]}" cx="{cx}" cy="{cy}" r="{r}" '
                f'fill="{fill}" stroke="{color}" stroke-width="2"/>'
            )
            markers += 1
        else:
            raise AssertionError(f"unknown draw command: {line}")
    assert markers >= 1, "golden snapshot has no plotted table points"
    clip = (
        f'<defs><clipPath id="dt-canvas"><rect x="{fmt(ox)}" y="{fmt(oy)}" '
        f'width="{fmt(CANVAS_W)}" height="{fmt(CANVAS_H)}"/></clipPath></defs>'
    )
    frame = (
        f'<rect x="{fmt(ox)}" y="{fmt(oy)}" width="{fmt(CANVAS_W)}" height="{fmt(CANVAS_H)}" '
        f'fill="none" stroke="{lines[2].split(" ")[-1]}" stroke-width="1"/>'
    )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">\n'
        + clip
        + "\n"
        + "\n".join(body[:1])
        + '\n<g clip-path="url(#dt-canvas)">\n'
        + "\n".join(canvas)
        + "\n</g>\n"
        + frame
        + "\n"
        + "\n".join(body[1:])
        + "\n</svg>\n"
    )


def main():
    tests = TESTS.read_text()
    write_mode = "--write" in sys.argv[1:]
    failed = False
    for theme in THEMES:
        txt_path = GOLDENS / f"data-tables-{theme}.txt"
        svg_path = GOLDENS / f"data-tables-{theme}.svg"
        commands = txt_path.read_text()
        assert commands in tests, f"{txt_path.relative_to(ROOT)} drifted from ui/data_tables_tests.blood"
        expected = render_svg(commands)
        if write_mode:
            svg_path.write_text(expected)
            print(f"wrote {svg_path.relative_to(ROOT)}")
            svg = expected
        else:
            svg = svg_path.read_text() if svg_path.exists() else ""
            if svg != expected:
                print(f"golden drift: {svg_path.relative_to(ROOT)}")
                failed = True
        for needle in ("Data tables", "y = x^2", "f(x)", ">4<", ">16<", "(4, 16)", 'data-table-point="filled"'):
            assert needle in svg, f"missing {needle!r} in {svg_path.relative_to(ROOT)}"
        assert svg.count('data-table-point="filled"') == 5, "expected five plotted table points"
    if failed:
        return 1
    print("data table goldens match pinned snapshots (table row and plotted points, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
