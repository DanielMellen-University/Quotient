#!/usr/bin/env python3
"""Render and check developer perf HUD SVG goldens (QT-106).

Each ui/goldens/perf-hud-<theme>.txt is the draw-command snapshot that
ui/perf_hud_tests.blood pins against quotient_ui.perf_hud.scene_snapshot
for the twenty-curve performance scene with the ?perf=1 HUD visible.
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


def verify_perf_scene(commands):
    """Ensure twenty curve ids are drawn and the HUD reports p50, p95, and cache hits."""
    ids = set()
    panel = 0
    texts = []
    for line in commands.split("\n")[1:]:
        if line.startswith("curve_path "):
            ids.add(line.split(" ")[1])
        elif line.startswith("hud_panel "):
            panel += 1
        elif line.startswith("hud_text "):
            texts.append(line.split('"')[1])
    if len(ids) != 20:
        raise AssertionError(f"expected 20 curve ids in perf HUD golden, found {len(ids)}")
    if panel != 1:
        raise AssertionError(f"expected one HUD panel, found {panel}")
    if len(texts) != 3 or "p50" not in texts[0] or "p95" not in texts[0]:
        raise AssertionError(f"expected p50/p95 HUD line, found {texts}")
    if "cache hit 100%" not in texts[1] or "curves 20" not in texts[1]:
        raise AssertionError(f"expected cache hit and curve count line, found {texts}")


def render(commands, theme):
    verify_perf_scene(commands)
    grid_body = []
    curve_body = []
    hud_body = []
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
        elif kind == "hud_panel":
            x, y, w, h = parts[1], parts[2], parts[3], parts[4]
            fill, stroke = parts[5].upper(), parts[6].upper()
            hud_body.append(
                f'<rect data-perf-hud="panel" x="{x}" y="{y}" width="{w}" height="{h}" '
                f'rx="8" ry="8" fill="{fill}" stroke="{stroke}" stroke-width="1"/>'
            )
        elif kind == "hud_text":
            text = html.escape(line.split('"')[1])
            y = float(parts[2]) + BASELINE
            hud_body.append(
                f'<text data-perf-hud="text" x="{parts[1]}" y="{y:.2f}" fill="{parts[3].upper()}" '
                f'font-family="monospace" font-size="12">{text}</text>'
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
        + "\n".join(hud_body)
        + "\n</g>\n</svg>\n"
    )


def pinned_in_tests():
    """Golden strings embedded in ui/perf_hud_tests.blood, keyed by stem."""
    path = ROOT / "ui" / "perf_hud_tests.blood"
    if not path.exists():
        return {}
    text = path.read_text()
    found = {}
    pattern = re.compile(
        r'test "golden perf HUD view in (\S+) mode[^{]*\{[^{]*?'
        r'let golden = r##"(.*?)"##',
        re.S,
    )
    for theme, body in pattern.findall(text):
        found[f"perf-hud-{theme}"] = body
    return found


def main():
    check = "--check" in sys.argv[1:]
    failed = False
    pinned = pinned_in_tests()
    for theme in THEMES:
        stem = f"perf-hud-{theme}"
        commands = (GOLDENS / f"{stem}.txt").read_text()
        if check and pinned.get(stem) != commands:
            print(f"golden drift: ui/perf_hud_tests.blood does not pin {stem}.txt")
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
        print(f"perf HUD goldens ok ({len(THEMES)} svgs, 20 curves and HUD verified)")


if __name__ == "__main__":
    main()
