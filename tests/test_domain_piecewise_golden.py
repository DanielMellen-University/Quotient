#!/usr/bin/env python3
"""Render and check domain and piecewise endpoint SVG goldens (QT-038).

Each ui/goldens/domain-piecewise-<theme>.txt is the draw-command snapshot that
ui/domain_piecewise_tests.blood pins against
quotient_ui.domain_piecewise.scene_snapshot for x^2 {0 <= x < 2}, the three
branch piecewise(-x if x < -6; 2 if -6 <= x <= -3; x / 2 + 4 if x > 3), and
sqrt(x) {x >= 5}. This script paints that command list into
ui/goldens/domain-piecewise-<theme>.svg and checks that closed endpoints are
filled with the curve color and open endpoints are hollow rings filled with
the canvas color. Pass --write to regenerate the SVGs.
"""
import html
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
TESTS = ROOT / "ui" / "domain_piecewise_tests.blood"
THEMES = ("light", "dark")
BACKGROUND = {"light": "#FAFAFA", "dark": "#111214"}
WIDTH, HEIGHT = 800, 600
BASELINE = 12.0


def render(commands, theme):
    lines = commands.split("\n")
    if lines[0] != f"{theme} canvas={WIDTH:.2f}x{HEIGHT:.2f}":
        raise AssertionError(f"bad header: {lines[0]}")
    grid_body, piece_body, marker_body = [], [], []
    closed = opened = 0
    for line in lines[1:]:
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
        elif kind == "piece_path":
            pts = " ".join(parts[5:])
            piece_body.append(
                f'<polyline data-curve="{parts[1]}" data-piece="{parts[2]}" fill="none" '
                f'stroke="{parts[4].upper()}" stroke-width="{parts[3]}" '
                f'stroke-linecap="round" stroke-linejoin="round" points="{pts}"/>'
            )
        elif kind == "endpoint":
            state, cx, cy, r, fill, stroke, piece = parts[1:8]
            fill, stroke = fill.upper(), stroke.upper()
            if state == "closed":
                closed += 1
                if fill != stroke:
                    raise AssertionError(f"closed endpoint is not filled with its curve color: {line}")
            elif state == "open":
                opened += 1
                if fill != BACKGROUND[theme] or stroke == fill:
                    raise AssertionError(f"open endpoint is not a hollow ring: {line}")
            else:
                raise AssertionError(f"unknown endpoint state: {line}")
            width = "0" if state == "closed" else "2"
            marker_body.append(
                f'<circle data-endpoint="{state}" data-piece="{piece}" cx="{cx}" cy="{cy}" '
                f'r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{width}"/>'
            )
        else:
            raise AssertionError(f"unknown draw command: {line}")
    if closed < 2 or opened < 2:
        raise AssertionError(f"expected open and closed markers, got {closed} closed and {opened} open")
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" '
        f'viewBox="0 0 {WIDTH} {HEIGHT}">\n'
        f'<defs><clipPath id="canvas"><rect width="{WIDTH}" height="{HEIGHT}"/></clipPath></defs>\n'
        f'<rect width="{WIDTH}" height="{HEIGHT}" fill="{BACKGROUND[theme]}"/>\n'
        f'<g clip-path="url(#canvas)">\n'
        + "\n".join(grid_body + piece_body + marker_body)
        + "\n</g>\n</svg>\n"
    )


def main():
    write = "--write" in sys.argv[1:]
    pinned = TESTS.read_text()
    failed = False
    for theme in THEMES:
        stem = f"domain-piecewise-{theme}"
        commands = (GOLDENS / f"{stem}.txt").read_text()
        if commands not in pinned:
            print(f"golden drift: ui/domain_piecewise_tests.blood does not pin {stem}.txt")
            failed = True
        expected = render(commands, theme)
        path = GOLDENS / f"{stem}.svg"
        if write:
            path.write_text(expected)
            print(f"wrote {path.relative_to(ROOT)}")
            continue
        actual = path.read_text() if path.exists() else ""
        if actual != expected:
            print(f"golden drift: {path.relative_to(ROOT)}")
            failed = True
    if failed:
        return 1
    if not write:
        print("domain piecewise goldens match (light and dark, open and closed endpoints)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
