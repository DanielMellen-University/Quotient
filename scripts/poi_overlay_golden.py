#!/usr/bin/env python3
"""Render and check clickable POI overlay SVG goldens (QT-035).

Each ui/goldens/poi-overlay-<theme>.txt is the draw-command snapshot that
ui/poi_overlay_tests.blood pins against quotient_ui.poi_overlay.scene_snapshot
for focused y = x^2 - 4 with visible y = 2*x - 1 and pinned coordinate pills.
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


def verify_poi_scene(commands):
    """Ensure the snapshot contains subtle gray unpinned dots and pinned (2, 0) Root pill."""
    idle_dots = 0
    pinned_dots = 0
    pills = 0
    saw_root_coord = False
    saw_root_kind = False
    for line in commands.split("\n")[1:]:
        if line.startswith("poi_dot "):
            if " idle " in line:
                idle_dots += 1
            elif " pinned " in line:
                pinned_dots += 1
        elif line.startswith("poi_pill "):
            pills += 1
        elif line.startswith("poi_coord ") and '"(2, 0)"' in line:
            saw_root_coord = True
        elif line.startswith("poi_kind ") and '"Root"' in line:
            saw_root_kind = True
    if idle_dots < 2:
        raise AssertionError(f"expected at least 2 unpinned gray POI dots, found {idle_dots}")
    if pinned_dots < 3 or pills < 3:
        raise AssertionError(f"expected at least 3 pinned dots and pills, found {pinned_dots}/{pills}")
    if not (saw_root_coord and saw_root_kind):
        raise AssertionError("expected pinned (2, 0) Root callout in POI golden snapshot")


def render(commands, theme):
    verify_poi_scene(commands)
    grid_body = []
    curve_body = []
    poi_body = []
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
        elif kind == "poi_dot":
            cx, cy, r = parts[1], parts[2], parts[3]
            fill, ring, state = parts[4].upper(), parts[5].upper(), parts[6]
            poi_kind = html.escape(line.split('"')[1])
            poi_body.append(
                f'<circle data-poi-state="{state}" data-poi-kind="{poi_kind}" '
                f'cx="{cx}" cy="{cy}" r="{r}" fill="{fill}" stroke="{ring}" stroke-width="1.5"/>'
            )
        elif kind == "poi_pill":
            x, y, w, h, rx = parts[1], parts[2], parts[3], parts[4], parts[5]
            fill, stroke = parts[6].upper(), parts[7].upper()
            poi_body.append(
                f'<rect data-poi-pill="true" x="{x}" y="{y}" width="{w}" height="{h}" '
                f'rx="{rx}" ry="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="1"/>'
            )
        elif kind == "poi_coord":
            text = html.escape(line.split('"')[1])
            y = float(parts[2]) + 11.0
            poi_body.append(
                f'<text x="{parts[1]}" y="{y:.2f}" fill="{parts[3].upper()}" '
                f'font-family="monospace" font-size="12" font-weight="600">{text}</text>'
            )
        elif kind == "poi_kind":
            text = html.escape(line.split('"')[1])
            y = float(parts[2]) + 10.5
            poi_body.append(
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
        + "\n".join(poi_body)
        + "\n</g>\n</svg>\n"
    )


def pinned_in_tests():
    """Golden strings embedded in ui/poi_overlay_tests.blood, keyed by stem."""
    text = (ROOT / "ui" / "poi_overlay_tests.blood").read_text()
    found = {}
    pattern = re.compile(
        r'test "golden POI overlay view in (\S+) mode[^{]*\{[^{]*?'
        r'let golden = r##"(.*?)"##',
        re.S,
    )
    for theme, body in pattern.findall(text):
        found[f"poi-overlay-{theme}"] = body
    return found


def main():
    check = "--check" in sys.argv[1:]
    failed = False
    pinned = pinned_in_tests()
    for theme in THEMES:
        stem = f"poi-overlay-{theme}"
        commands = (GOLDENS / f"{stem}.txt").read_text()
        if check and pinned.get(stem) != commands:
            print(f"golden drift: ui/poi_overlay_tests.blood does not pin {stem}.txt")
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
        print(f"poi overlay goldens ok ({len(THEMES)} svgs, pinned (2, 0) Root verified)")


if __name__ == "__main__":
    main()
