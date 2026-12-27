#!/usr/bin/env python3
"""Render and check multi-curve GPU renderer SVG goldens (QT-031).

Each ui/goldens/curve-renderer-<theme>.txt is the draw-command snapshot that
ui/curve_renderer_tests.blood pins against quotient_ui.curve_renderer.scene_snapshot
for sin(x), 1/x, (2*cos(t), 2*sin(t)), and r = 3*cos(3*theta). This script
paints that command list into ui/goldens/curve-renderer-<theme>.svg and checks
that 1/x has zero false asymptote lines crossing x = 400.0.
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


def verify_zero_false_asymptotes(commands):
    """Ensure 1/x (curve id 2) stays split into disjoint branches across x = 400."""
    branches = []
    for line in commands.split("\n")[1:]:
        if not line.startswith("curve_path 2 "):
            continue
        parts = line.split(" ")
        pts = [tuple(map(float, p.split(","))) for p in parts[5:]]
        branches.append(pts)
        for (x0, _), (x1, _) in zip(pts, pts[1:]):
            if (x0 < 400.0 < x1) or (x1 < 400.0 < x0):
                raise AssertionError(f"false asymptote segment crossing x=400: {x0} -> {x1}")
    if len(branches) != 2:
        raise AssertionError(f"expected 2 disjoint branches for 1/x, found {len(branches)}")


def render(commands, theme):
    verify_zero_false_asymptotes(commands)
    grid_body = []
    curve_body = []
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
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" '
        f'viewBox="0 0 {WIDTH} {HEIGHT}">\n'
        f'<defs><clipPath id="canvas"><rect width="{WIDTH}" height="{HEIGHT}"/></clipPath></defs>\n'
        f'<rect width="{WIDTH}" height="{HEIGHT}" fill="{BACKGROUND[theme]}"/>\n'
        f'<g clip-path="url(#canvas)">\n'
        + "\n".join(grid_body)
        + "\n"
        + "\n".join(curve_body)
        + "\n</g>\n</svg>\n"
    )


def pinned_in_tests():
    """Golden strings embedded in ui/curve_renderer_tests.blood, keyed by stem."""
    text = (ROOT / "ui" / "curve_renderer_tests.blood").read_text()
    found = {}
    pattern = re.compile(
        r'test "golden multi-curve view in (\S+) mode[^{]*\{[^{]*?'
        r'let golden = r##"(.*?)"##',
        re.S,
    )
    for theme, body in pattern.findall(text):
        found[f"curve-renderer-{theme}"] = body
    return found


def main():
    check = "--check" in sys.argv[1:]
    failed = False
    pinned = pinned_in_tests()
    for theme in THEMES:
        stem = f"curve-renderer-{theme}"
        commands = (GOLDENS / f"{stem}.txt").read_text()
        if check and pinned.get(stem) != commands:
            print(f"golden drift: ui/curve_renderer_tests.blood does not pin {stem}.txt")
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
        print("curve renderer goldens match the draw-command snapshots (light and dark, zero false asymptotes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
