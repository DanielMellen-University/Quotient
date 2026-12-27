#!/usr/bin/env python3
"""Render and check definite integral area-under-curve overlay SVG goldens (QT-084).

Each ui/goldens/area-overlay-<theme>.txt is the draw-command snapshot that
ui/area_overlay_tests.blood pins against quotient_ui.area_overlay.scene_snapshot
for sin(x) over [-pi/2, pi] with draggable handles a and b and live area readout.
This script paints that command list into ui/goldens/area-overlay-<theme>.svg and
verifies both positive and negative shaded regions, draggable handles, and readout pill.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
THEMES = ("light", "dark")
BACKGROUND = {"light": "#FFFFFF", "dark": "#17181C"}
WIDTH, HEIGHT = 800, 600
BASELINE = 12.0


def verify_overlay_commands(commands):
    """Ensure the snapshot contains positive and negative area polygons, handles a/b, and readout."""
    lines = commands.split("\n")[1:]
    pos_polys = sum(1 for ln in lines if ln.startswith("area_poly positive "))
    neg_polys = sum(1 for ln in lines if ln.startswith("area_poly negative "))
    has_a = any(ln.startswith("handle_line a ") for ln in lines)
    has_b = any(ln.startswith("handle_line b ") for ln in lines)
    has_pill = any(ln.startswith("readout_pill ") for ln in lines)
    has_readout = any(
        ln.startswith("readout_text ") and "Area [-pi/2, pi] sin(x) dx = 1" in ln
        for ln in lines
    )
    if pos_polys < 1 or neg_polys < 1:
        raise AssertionError(f"expected both positive and negative area_poly, got pos={pos_polys} neg={neg_polys}")
    if not (has_a and has_b):
        raise AssertionError(f"expected both draggable handles a and b, got a={has_a} b={has_b}")
    if not (has_pill and has_readout):
        raise AssertionError(f"expected readout pill and exact readout text, got pill={has_pill} text={has_readout}")


def render(commands, theme):
    verify_overlay_commands(commands)
    grid_body = []
    area_body = []
    curve_body = []
    handle_body = []
    pill_body = []

    for line in commands.split("\n")[1:]:
        if not line:
            continue
        parts = line.split(" ")
        kind = parts[0]
        if kind == "label":
            text = html.escape(line.split('"')[1])
            y = float(parts[2]) + BASELINE
            grid_body.append(
                f'<text x="{parts[1]}" y="{y:.2f}" fill="{parts[5].upper()}" '
                f'font-family="monospace" font-size="12">{text}</text>'
            )
        elif kind in ("minor", "major", "axis"):
            grid_body.append(
                f'<rect x="{parts[1]}" y="{parts[2]}" width="{parts[3]}" '
                f'height="{parts[4]}" fill="{parts[5].upper()}"/>'
            )
        elif kind == "curve_path":
            curve_id = parts[1]
            width = parts[3]
            color = parts[4].upper()
            pts = " ".join(parts[5:])
            curve_body.append(
                f'<polyline data-curve="{curve_id}" fill="none" stroke="{color}" '
                f'stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round" '
                f'points="{pts}"/>'
            )
        elif kind == "area_poly":
            sign = parts[1]
            color = parts[2].upper()
            alpha = parts[3]
            pts = " ".join(parts[4:])
            area_body.append(
                f'<polygon data-area="{sign}" fill="{color}" fill-opacity="{alpha}" '
                f'points="{pts}"/>'
            )
        elif kind == "handle_line":
            name = parts[1]
            x, y0, y1, color = parts[2], parts[3], parts[4], parts[5].upper()
            handle_body.append(
                f'<line data-handle="{name}" x1="{x}" y1="{y0}" x2="{x}" y2="{y1}" '
                f'stroke="{color}" stroke-width="1.75" stroke-dasharray="8 5"/>'
            )
        elif kind == "handle_knob":
            name = parts[1]
            cx, cy, r = parts[2], parts[3], parts[4]
            tx, ty, tw, th = parts[5], parts[6], parts[7], parts[8]
            line_col, fill_col, text_col = parts[9].upper(), parts[10].upper(), parts[11].upper()
            label = html.escape(line.split('"')[1])
            handle_body.append(
                f'<circle data-knob="{name}" cx="{cx}" cy="{cy}" r="{r}" fill="{line_col}"/>'
            )
            handle_body.append(
                f'<rect x="{tx}" y="{ty}" width="{tw}" height="{th}" rx="4" '
                f'fill="{fill_col}" stroke="{line_col}" stroke-width="1"/>'
            )
            ly = float(ty) + 14.0
            lx = float(tx) + float(tw) * 0.5
            handle_body.append(
                f'<text x="{lx:.2f}" y="{ly:.2f}" fill="{text_col}" text-anchor="middle" '
                f'font-family="monospace" font-size="12">{label}</text>'
            )
        elif kind == "readout_pill":
            x, y, w, h, rx = parts[1], parts[2], parts[3], parts[4], parts[5]
            fill_col, stroke_col = parts[6].upper(), parts[7].upper()
            pill_body.append(
                f'<rect data-readout-pill="true" x="{x}" y="{y}" width="{w}" height="{h}" '
                f'rx="{rx}" fill="{fill_col}" stroke="{stroke_col}" stroke-width="1"/>'
            )
        elif kind == "readout_text":
            x = parts[1]
            y = float(parts[2]) + BASELINE
            color = parts[3].upper()
            label = html.escape(line.split('"')[1])
            pill_body.append(
                f'<text data-readout-text="true" x="{x}" y="{y:.2f}" fill="{color}" '
                f'font-family="monospace" font-size="12">{label}</text>'
            )

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" '
        f'viewBox="0 0 {WIDTH} {HEIGHT}">\n'
        f'<defs><clipPath id="canvas"><rect width="{WIDTH}" height="{HEIGHT}"/></clipPath></defs>\n'
        f'<rect width="{WIDTH}" height="{HEIGHT}" fill="{BACKGROUND[theme]}"/>\n'
        f'<g clip-path="url(#canvas)">\n'
        + "\n".join(grid_body)
        + "\n"
        + "\n".join(area_body)
        + "\n"
        + "\n".join(curve_body)
        + "\n"
        + "\n".join(handle_body)
        + "\n"
        + "\n".join(pill_body)
        + "\n</g>\n</svg>\n"
    )


def pinned_in_tests():
    """Golden strings embedded in ui/area_overlay_tests.blood, keyed by stem."""
    text = (ROOT / "ui" / "area_overlay_tests.blood").read_text()
    found = {}
    pattern = re.compile(
        r'test "golden area-under-curve overlay in (\S+) mode[^{]*\{[^{]*?'
        r'let golden = r##"(.*?)"##',
        re.S,
    )
    for theme, body in pattern.findall(text):
        found[f"area-overlay-{theme}"] = body
    return found


def main():
    check = "--check" in sys.argv[1:]
    failed = False
    pinned = pinned_in_tests()
    for theme in THEMES:
        stem = f"area-overlay-{theme}"
        commands = (GOLDENS / f"{stem}.txt").read_text()
        if check and pinned.get(stem) != commands:
            print(f"golden drift: ui/area_overlay_tests.blood does not pin {stem}.txt")
            failed = True
        expected = render(commands, theme)
        path = GOLDENS / f"{stem}.svg"
        if check:
            actual = path.read_text() if path.exists() else ""
            if actual != expected:
                print(f"golden drift: {path.relative_to(ROOT)}")
                failed = True
        else:
            path.write_text(expected)
            print(f"wrote {path.relative_to(ROOT)}")
    if failed:
        return 1
    if check:
        print("area overlay goldens match the draw-command snapshots (light and dark, positive+negative area, handles a/b, readout pill)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
