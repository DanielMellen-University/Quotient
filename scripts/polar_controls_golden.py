#!/usr/bin/env python3
"""Render and check polar grid and floating viewport controls SVG goldens (QT-037).

Each ui/goldens/polar-controls-<view>-<theme>.txt is the draw-command
snapshot that ui/polar_controls_tests.blood pins against
quotient_ui.viewport_controls.scene_snapshot. This script paints that
command list into ui/goldens/polar-controls-<view>-<theme>.svg, a
headless visual snapshot of the polar grid and floating controls. Run
without arguments to rewrite the SVGs, or with --check to fail when
they drift from the commands.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
VIEWS = ("default", "popover")
THEMES = ("light", "dark")
BACKGROUND = {"light": "#FFFFFF", "dark": "#17181C"}
WIDTH, HEIGHT = 800, 600
BASELINE = 12.0


def render(commands, theme):
    grid_body = []
    ui_body = []
    for line in commands.split("\n")[1:]:
        if not line:
            continue
        parts = line.split(" ")
        kind = parts[0]
        if kind in ("ring_minor", "ring_major"):
            grid_body.append(
                f'<ellipse cx="{parts[1]}" cy="{parts[2]}" rx="{parts[3]}" '
                f'ry="{parts[4]}" fill="none" stroke="{parts[6].upper()}" '
                f'stroke-width="{parts[5]}"/>'
            )
        elif kind in ("spoke", "axis"):
            grid_body.append(
                f'<line x1="{parts[1]}" y1="{parts[2]}" x2="{parts[3]}" '
                f'y2="{parts[4]}" stroke="{parts[6].upper()}" '
                f'stroke-width="{parts[5]}"/>'
            )
        elif kind == "label":
            text = html.escape(line.split('"')[1])
            y = float(parts[2]) + BASELINE
            grid_body.append(
                f'<text x="{parts[1]}" y="{y:.2f}" fill="{parts[6].upper()}" '
                f'font-family="monospace" font-size="12">{text}</text>'
            )
        elif kind == "ui_rect":
            rx_attr = f' rx="{parts[5]}"' if float(parts[5]) > 0.0 else ""
            stroke_attr = (
                f' stroke="{parts[7].upper()}" stroke-width="1"'
                if parts[7] != "none"
                else ""
            )
            ui_body.append(
                f'<rect x="{parts[1]}" y="{parts[2]}" width="{parts[3]}" '
                f'height="{parts[4]}"{rx_attr} fill="{parts[6].upper()}"{stroke_attr}/>'
            )
        elif kind == "ui_text":
            text = html.escape(line.split('"')[1])
            family = "monospace" if parts[-1] == "mono" else "sans-serif"
            y = float(parts[2]) + BASELINE
            ui_body.append(
                f'<text x="{parts[1]}" y="{y:.2f}" fill="{parts[5].upper()}" '
                f'font-family="{family}" font-size="12">{text}</text>'
            )
        elif kind in ("minor", "major"):
            grid_body.append(
                f'<rect x="{parts[1]}" y="{parts[2]}" width="{parts[3]}" '
                f'height="{parts[4]}" fill="{parts[5].upper()}"/>'
            )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" '
        f'viewBox="0 0 {WIDTH} {HEIGHT}">\n'
        f'<defs><clipPath id="canvas"><rect width="{WIDTH}" height="{HEIGHT}"/></clipPath></defs>\n'
        f'<rect width="{WIDTH}" height="{HEIGHT}" fill="{BACKGROUND[theme]}"/>\n'
        f'<g clip-path="url(#canvas)">\n'
        + "\n".join(grid_body)
        + "\n</g>\n"
        + "\n".join(ui_body)
        + "\n</svg>\n"
    )


def pinned_in_tests():
    """Golden strings embedded in ui/polar_controls_tests.blood, keyed by stem."""
    text = (ROOT / "ui" / "polar_controls_tests.blood").read_text()
    found = {}
    pattern = re.compile(
        r'test "golden polar (\S+) view in (\S+) mode[^{]*\{[^{]*?'
        r'let golden = r##"(.*?)"##',
        re.S,
    )
    for view, theme, body in pattern.findall(text):
        found[f"polar-controls-{view}-{theme}"] = body
    return found


def main():
    check = "--check" in sys.argv[1:]
    failed = False
    pinned = pinned_in_tests()
    for view in VIEWS:
        for theme in THEMES:
            stem = f"polar-controls-{view}-{theme}"
            commands = (GOLDENS / f"{stem}.txt").read_text()
            if pinned.get(stem) != commands:
                print(f"golden drift: ui/polar_controls_tests.blood does not pin {stem}.txt")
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
        print("polar controls goldens match the draw-command snapshots")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
