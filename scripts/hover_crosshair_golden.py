#!/usr/bin/env python3
"""Render and check curve hover crosshair SVG goldens (QT-036).

Each ui/goldens/hover-crosshair-<theme>.txt is the draw-command snapshot that
ui/hover_crosshair_tests.blood pins against quotient_ui.hover_crosshair.scene_snapshot
for y = x^2 with the pointer snapped onto the root at (0, 0).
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


def verify_hover_scene(commands):
    """Ensure the snapshot shows a highlighted curve, crosshair guides, and the snapped (0, 0) Root readout."""
    highlighted = any(
        line.startswith("curve_path 1 ") and line.split(" ")[3] == "3.00"
        for line in commands.split("\n")
    )
    counts = {"crosshair_v": 0, "crosshair_h": 0, "snap_ring": 0, "trace_dot": 0, "trace_pill": 0}
    saw_coord = False
    saw_kind = False
    for line in commands.split("\n")[1:]:
        kind = line.split(" ")[0]
        if kind in counts:
            counts[kind] += 1
        elif kind == "trace_coord" and '"(0, 0)"' in line:
            saw_coord = True
        elif kind == "trace_kind" and '"Root"' in line:
            saw_kind = True
    if not highlighted:
        raise AssertionError("expected highlighted 3.00 px curve 1 in hover crosshair golden snapshot")
    missing = [k for k, n in counts.items() if n != 1]
    if missing:
        raise AssertionError(f"expected exactly one of each hover crosshair command, bad: {missing}")
    if not (saw_coord and saw_kind):
        raise AssertionError("expected snapped (0, 0) Root readout in hover crosshair golden snapshot")


def render(commands, theme):
    verify_hover_scene(commands)
    grid_body = []
    curve_body = []
    hover_body = []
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
            style = parts[2]
            width = parts[3]
            color = parts[4].upper()
            pts = " ".join(parts[5:])
            dash_attr = ""
            if style == "dashed":
                dash_attr = ' stroke-dasharray="10 6"'
            elif style == "dotted":
                dash_attr = ' stroke-dasharray="0.5 6"'
            curve_body.append(
                f'<polyline data-curve="{curve_id}" fill="none" stroke="{color}" '
                f'stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round"'
                f'{dash_attr} points="{pts}"/>'
            )
        elif kind in ("crosshair_v", "crosshair_h"):
            hover_body.append(
                f'<rect data-crosshair="{kind[-1]}" x="{parts[1]}" y="{parts[2]}" width="{parts[3]}" '
                f'height="{parts[4]}" fill="{parts[5].upper()}" fill-opacity="0.55"/>'
            )
        elif kind == "snap_ring":
            hover_body.append(
                f'<circle data-snap-ring="true" cx="{float(parts[1]) + float(parts[3]):.2f}" cy="{float(parts[2]) + float(parts[3]):.2f}" r="{float(parts[3]) - 0.875:.3f}" '
                f'fill="none" stroke="{parts[4].upper()}" stroke-width="1.75"/>'
            )
        elif kind == "trace_dot":
            hover_body.append(
                f'<circle data-trace-dot="true" cx="{float(parts[1]) + float(parts[3]):.2f}" cy="{float(parts[2]) + float(parts[3]):.2f}" r="{parts[3]}" '
                f'fill="{parts[4].upper()}" stroke="{parts[5].upper()}" stroke-width="1.5"/>'
            )
        elif kind == "trace_pill":
            x, y, w, h, rx = parts[1], parts[2], parts[3], parts[4], parts[5]
            hover_body.append(
                f'<rect data-trace-pill="true" x="{x}" y="{y}" width="{w}" height="{h}" '
                f'rx="{rx}" ry="{rx}" fill="{parts[6].upper()}" stroke="{parts[7].upper()}" stroke-width="1"/>'
            )
        elif kind == "trace_coord":
            text = html.escape(line.split('"')[1])
            y = float(parts[2]) + 11.0
            hover_body.append(
                f'<text x="{parts[1]}" y="{y:.2f}" fill="{parts[3].upper()}" '
                f'font-family="monospace" font-size="12" font-weight="600">{text}</text>'
            )
        elif kind == "trace_kind":
            text = html.escape(line.split('"')[1])
            y = float(parts[2]) + 10.5
            hover_body.append(
                f'<text x="{parts[1]}" y="{y:.2f}" fill="{parts[3].upper()}" '
                f'font-family="sans-serif" font-size="11">{text}</text>'
            )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" '
        f'viewBox="0 0 {WIDTH} {HEIGHT}">\n'
        f'<defs><clipPath id="canvas"><rect width="{WIDTH}" height="{HEIGHT}"/></clipPath></defs>\n'
        f'<rect width="{WIDTH}" height="{HEIGHT}" fill="{BACKGROUND[theme]}"/>\n'
        f'<g clip-path="url(#canvas)">\n'
        + "\n".join(grid_body)
        + "\n"
        + "\n".join(curve_body)
        + "\n"
        + "\n".join(hover_body)
        + "\n</g>\n</svg>\n"
    )


def pinned_in_tests():
    """Golden strings embedded in ui/hover_crosshair_tests.blood, keyed by stem."""
    text = (ROOT / "ui" / "hover_crosshair_tests.blood").read_text()
    found = {}
    pattern = re.compile(
        r'test "golden hover crosshair view in (\S+) mode[^{]*\{[^{]*?'
        r'let golden = r##"(.*?)"##',
        re.S,
    )
    for theme, body in pattern.findall(text):
        found[f"hover-crosshair-{theme}"] = body
    return found


def main():
    check = "--check" in sys.argv[1:]
    failed = False
    pinned = pinned_in_tests()
    for theme in THEMES:
        stem = f"hover-crosshair-{theme}"
        commands = (GOLDENS / f"{stem}.txt").read_text()
        if check and pinned.get(stem) != commands:
            print(f"golden drift: ui/hover_crosshair_tests.blood does not pin {stem}.txt")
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
        sys.exit(1)
    if check:
        print(f"hover crosshair goldens ok ({len(THEMES)} svgs, snapped (0, 0) Root verified)")


if __name__ == "__main__":
    main()
