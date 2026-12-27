#!/usr/bin/env python3
"""Render and verify table regression SVG goldens in light and dark modes (QT-091).

The draw-command snapshots are pinned by ui/table_regression_tests.blood against
quotient_ui.table_regression.golden_snapshot. The scene shows a blank data table
with four points, the Fit curve selector set to Linear, the typeset equation,
the R^2 badge, the fitted curve on the graph canvas, and the residual overlay.
Canvas grid, curve, and residual commands are canvas-local and are offset by
the canvas origin in the header. Pass --write to regenerate the SVGs.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TESTS = ROOT / "ui" / "table_regression_tests.blood"
GOLDENS = ROOT / "ui" / "goldens"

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


def pinned_snapshot(tests, theme):
    marker = f'let golden = "{theme} scene='
    start = tests.find(marker)
    assert start >= 0, f"missing pinned {theme} snapshot in ui/table_regression_tests.blood"
    start += len('let golden = "')
    end = start
    while True:
        end = tests.find('"', end)
        assert end >= 0, f"unterminated pinned {theme} snapshot"
        if tests[end - 1] != "\\":
            break
        end += 1
    body = tests[start:end]
    return body.replace("\\n", "\n").replace('\\"', '"') + "\n"


def render_svg(commands):
    lines = commands.strip().splitlines()
    header = lines[0]
    m = re.match(
        r"(light|dark) scene=([0-9.]+)x([0-9.]+) canvas=([0-9.]+),([0-9.]+) tables=(\d+) fit=(\w+) residuals=(on|off)$",
        header,
    )
    assert m, f"bad header: {header}"
    w, h = m.group(2), m.group(3)
    ox, oy = float(m.group(4)), float(m.group(5))
    body = []
    canvas = []
    markers = 0
    residuals = 0
    fits = 0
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
        elif kind == "math_text":
            mt = re.match(
                r'^math_text (-?[0-9.]+) (-?[0-9.]+) ([0-9.]+) (italic|normal) (#[0-9A-F]{6}) "(.*)"$',
                line,
            )
            assert mt, f"bad math_text line: {line}"
            x, y, size, style, fill, label = mt.groups()
            baseline = float(y) + float(size) * 0.78
            body.append(
                f'<text x="{x}" y="{fmt(baseline)}" font-family="{FONT_MATH}" font-size="{size}" '
                f'font-style="{style}" fill="{fill}">{html.escape(label)}</text>'
            )
        elif kind == "math_rule":
            _, x, y, rw, rh, fill = parts
            body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}" fill="{fill}"/>')
        elif kind == "math_stroke":
            _, x0, y0, x1, y1, thickness, color = parts
            body.append(
                f'<line x1="{x0}" y1="{y0}" x2="{x1}" y2="{y1}" stroke="{color}" '
                f'stroke-width="{thickness}" stroke-linecap="round"/>'
            )
        elif kind in ("minor", "major", "axis"):
            x, y = float(parts[1]), float(parts[2])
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
        elif kind == "fit_path":
            width, color = parts[2], parts[3].upper()
            pts = []
            for pair in parts[4:]:
                px, py = pair.split(",")
                pts.append(f"{fmt(float(px) + ox)},{fmt(float(py) + oy)}")
            canvas.append(
                f'<polyline data-fit="curve" fill="none" stroke="{color}" '
                f'stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round" '
                f'points="{" ".join(pts)}"/>'
            )
            fits += 1
        elif kind == "residual":
            x0, y0, x1, y1 = (float(v) for v in parts[1:5])
            canvas.append(
                f'<line data-residual="line" x1="{fmt(x0 + ox)}" y1="{fmt(y0 + oy)}" '
                f'x2="{fmt(x1 + ox)}" y2="{fmt(y1 + oy)}" stroke="{parts[5]}" '
                f'stroke-width="1.5" stroke-dasharray="3 2"/>'
            )
            residuals += 1
        elif kind in ("table_filled", "table_hollow"):
            cx, cy, r, color, surface = parts[1], parts[2], parts[3], parts[4], parts[5]
            fill = surface if kind == "table_hollow" else color
            canvas.append(
                f'<circle data-table-point="{kind[6:]}" cx="{cx}" cy="{cy}" r="{r}" '
                f'fill="{fill}" stroke="{color}" stroke-width="2"/>'
            )
            markers += 1
        else:
            raise AssertionError(f"unknown draw command: {line}")
    assert markers == 4, f"expected four plotted table points, got {markers}"
    assert fits >= 1, "golden snapshot has no fitted curve"
    assert residuals == 4, f"expected four residual lines, got {residuals}"
    clip = (
        f'<defs><clipPath id="tr-canvas"><rect x="{fmt(ox)}" y="{fmt(oy)}" '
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
        + '\n<g clip-path="url(#tr-canvas)">\n'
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
        svg_path = GOLDENS / f"table-regression-{theme}.svg"
        commands = pinned_snapshot(tests, theme)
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
        for needle in (
            "Fit curve",
            ">Linear<",
            ">Quadratic<",
            ">Cubic<",
            ">Exponential<",
            "R^2 = 0.8282",
            ">Residuals<",
            'data-fit="curve"',
            'data-residual="line"',
            'data-table-point="hollow"',
        ):
            assert needle in svg, f"missing {needle!r} in {svg_path.relative_to(ROOT)}"
        assert svg.count('data-table-point="hollow"') == 4
        assert svg.count('data-residual="line"') == 4
    if failed:
        return 1
    print("table regression goldens match pinned snapshots (points, fitted curve, residuals, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
