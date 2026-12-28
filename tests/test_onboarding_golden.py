#!/usr/bin/env python3
"""Render and verify shortcut sheet SVG goldens in light and dark modes (QT-109).

The draw-command snapshots are pinned in ui/onboarding_tests.blood
against quotient_ui.onboarding.golden_snapshot, which shows the first-visit
hint bar and the ? shortcut sheet open with every category.
This script reads those pinned snapshots, checks every color
against ui/design.blood, and renders or checks
ui/goldens/shortcut-sheet-<theme>.svg. Pass --write to regenerate the SVGs.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"
TESTS = ROOT / "ui" / "onboarding_tests.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
THEMES = ("light", "dark")

LABELS = (
    "Keyboard shortcuts",
    "Filter shortcuts",
    "All",
    "Math input",
    "Sliders",
    "Solve <-> Graph linking",
    "Command palette",
    "Settings",
    "Navigation",
    "Dismiss",
    "Close",
    "Graph this",
    "Ctrl/Cmd+K",
    "Press Esc or Close to dismiss",
)


def design_colors():
    text = DESIGN.read_text()
    return {f"#{v.upper()}" for v in re.findall(r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", text)}


def pinned_snapshot(tests, theme):
    marker = f'let golden = r##"{theme} hint='
    start = tests.find(marker)
    assert start >= 0, f"missing pinned {theme} snapshot in ui/onboarding_tests.blood"
    start += len('let golden = r##"')
    end = tests.find('"##', start)
    assert end >= 0, f"unterminated pinned {theme} snapshot"
    return tests[start:end]


def render_svg(commands, theme):
    lines = commands.strip().splitlines()
    m = re.match(
        r"(light|dark) hint=([0-9]+) sheet=([0-9]+) shortcuts=([0-9]+) scene=([0-9.]+)x([0-9.]+)$",
        lines[0],
    )
    assert m, f"bad header: {lines[0]}"
    assert m.group(1) == theme, f"header theme {m.group(1)} is not {theme}"
    assert m.group(2) == "1", f"golden must show the first-visit hint bar: {lines[0]}"
    assert m.group(3) == "1", f"golden must show the shortcut sheet open: {lines[0]}"
    assert m.group(4) == "26", f"golden must list 26 shortcuts: {lines[0]}"
    w, h = m.group(5), m.group(6)
    body = []
    for line in lines[1:]:
        if not line:
            continue
        if line.startswith("ui_rect "):
            _, x, y, rw, rh, rx, fill, stroke = line.split(" ")
            rx_attr = f' rx="{rx}"' if float(rx) > 0.0 else ""
            stroke_attr = f' stroke="{stroke}" stroke-width="1"' if stroke != "none" else ""
            body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}"{rx_attr} fill="{fill}"{stroke_attr}/>')
        elif line.startswith("ui_text "):
            mt = re.match(r'^ui_text ([0-9.]+) ([0-9.]+) ([0-9.]+) (#[0-9A-F]{6}) (\w+) "(.*)"$', line)
            assert mt, f"bad ui_text line: {line}"
            x, y, size, fill, role, label = mt.groups()
            body.append(
                f'<text x="{x}" y="{y}" font-family="{FONTS[role]}" font-size="{size}" '
                f'fill="{fill}">{html.escape(label)}</text>'
            )
        else:
            raise AssertionError(f"unknown draw command: {line}")
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" data-theme="{theme}">\n'
        + "\n".join(body)
        + "\n</svg>\n"
    )


def main():
    write = "--write" in sys.argv[1:]
    colors = design_colors()
    tests = TESTS.read_text()
    failed = False
    for theme in THEMES:
        svg_path = GOLDENS / f"shortcut-sheet-{theme}.svg"
        commands = pinned_snapshot(tests, theme)
        for color in re.findall(r"#[0-9A-Fa-f]{6}", commands):
            assert color.upper() in colors, f"{color} in the {theme} snapshot is not a ui/design.blood token"
        expected = render_svg(commands, theme)
        if write:
            svg_path.write_text(expected)
            print(f"wrote {svg_path.relative_to(ROOT)}")
            svg = expected
        else:
            svg = svg_path.read_text() if svg_path.exists() else ""
            if svg != expected:
                print(f"golden drift: {svg_path.relative_to(ROOT)}")
                failed = True
        for label in LABELS:
            assert f">{html.escape(label)}</text>" in svg, f"missing {label!r} in {svg_path.relative_to(ROOT)}"
    if failed:
        return 1
    print("shortcut sheet goldens match ui/design.blood tokens (hint bar and open sheet, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
