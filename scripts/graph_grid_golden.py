#!/usr/bin/env python3
"""Render and check graph grid SVG goldens (QT-029).

Each ui/goldens/graph-grid-<view>-<theme>.txt is the draw-command
snapshot that ui/graph_grid_tests.blood pins against
quotient_ui.graph_grid.snapshot. This script paints that command list
into ui/goldens/graph-grid-<view>-<theme>.svg, a headless visual
snapshot of the grid, axes and labels. Run without arguments to rewrite
the SVGs, or with --check to fail when they drift from the commands.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
VIEWS = ("default", "zoomed", "off-origin")
THEMES = ("light", "dark")
BACKGROUND = {"light": "#FFFFFF", "dark": "#17181C"}
WIDTH, HEIGHT = 800, 600
BASELINE = 12.0


def render(commands, theme):
    body = []
    for line in commands.split("\n")[1:]:
        if not line:
            continue
        parts = line.split(" ")
        if parts[0] == "label":
            text = line.split('"')[1]
            y = float(parts[2]) + BASELINE
            body.append(
                f'<text x="{parts[1]}" y="{y:.2f}" fill="{parts[5].upper()}" '
                f'font-family="monospace" font-size="12">{text}</text>'
            )
        else:
            body.append(
                f'<rect x="{parts[1]}" y="{parts[2]}" width="{parts[3]}" '
                f'height="{parts[4]}" fill="{parts[5].upper()}"/>'
            )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" '
        f'viewBox="0 0 {WIDTH} {HEIGHT}">\n'
        f'<rect width="{WIDTH}" height="{HEIGHT}" fill="{BACKGROUND[theme]}"/>\n'
        + "\n".join(body)
        + "\n</svg>\n"
    )


def pinned_in_tests():
    """Golden strings embedded in ui/graph_grid_tests.blood, keyed by stem."""
    text = (ROOT / "ui" / "graph_grid_tests.blood").read_text()
    found = {}
    pattern = re.compile(
        r'test "golden (\S+) view in (\S+) mode[^{]*\{\s*'
        r'let s = [^\n]*\n\s*let golden = r##"(.*?)"##',
        re.S,
    )
    for view, theme, body in pattern.findall(text):
        found[f"graph-grid-{view}-{theme}"] = body
    return found


def main():
    check = "--check" in sys.argv[1:]
    failed = False
    pinned = pinned_in_tests()
    for view in VIEWS:
        for theme in THEMES:
            stem = f"graph-grid-{view}-{theme}"
            commands = (GOLDENS / f"{stem}.txt").read_text()
            if pinned.get(stem) != commands:
                print(f"golden drift: ui/graph_grid_tests.blood does not pin {stem}.txt")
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
        print("graph grid goldens match the draw-command snapshots")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
