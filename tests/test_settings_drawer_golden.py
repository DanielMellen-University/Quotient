#!/usr/bin/env python3
"""Render and verify settings popover SVG goldens in light and dark modes (QT-097).

The draw-command snapshots are pinned in tests/settings_drawer_tests.blood
against quotient_ui.settings_drawer.golden_snapshot. Each scene shows the
Solve decimal readout, the graph preview, and the open settings popover
with angle mode, theme, decimal precision, grid, and high-contrast
controls. Every color is a token hex parsed from ui/design.blood.
Pass --write to regenerate the SVGs.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TESTS = ROOT / "tests" / "settings_drawer_tests.blood"
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
THEMES = ("light", "dark")
LABELS = (
    "Settings", "Angle Mode", "Radians", "Degrees", "Theme", "System", "Light", "Dark",
    "Decimal Precision", "6 digits", "Grid", "Cartesian", "Polar", "Off", "High-Contrast Mode", "On",
    "Solve decimal readout", "sin(30) = -0.988032", "pi = 3.141593", "Grid: cartesian, radians",
)


def design_colors():
    text = DESIGN.read_text()
    return {f"#{v.upper()}" for v in re.findall(r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", text)}


def pinned_snapshot(tests, theme):
    m = re.search(
        rf'test "golden {theme} snapshot matches the settings popover" \{{\s*let golden = r##"(.*?)"##',
        tests,
        re.S,
    )
    assert m, f"missing pinned {theme} snapshot in tests/settings_drawer_tests.blood"
    return m.group(1)


def render_svg(commands, theme):
    lines = commands.strip().splitlines()
    m = re.match(r"(light|dark) settings scene=([0-9.]+)x([0-9.]+) (.*)$", lines[0])
    assert m, f"bad header: {lines[0]}"
    assert m.group(1) == theme, f"header theme {m.group(1)} is not {theme}"
    w, h = m.group(2), m.group(3)
    body = []
    counts = {"line": 0, "circle": 0, "ui_rect": 0, "ui_text": 0}
    for line in lines[1:]:
        if not line:
            continue
        if line.startswith("ui_rect "):
            _, x, y, rw, rh, rx, fill, stroke = line.split(" ")
            rx_attr = f' rx="{rx}"' if float(rx) > 0.0 else ""
            stroke_attr = f' stroke="{stroke}" stroke-width="1"' if stroke != "none" else ""
            body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}"{rx_attr} fill="{fill}"{stroke_attr}/>')
            counts["ui_rect"] += 1
        elif line.startswith("ui_text "):
            mt = re.match(r'^ui_text ([0-9.]+) ([0-9.]+) ([0-9.]+) (#[0-9A-F]{6}) (\w+) "(.*)"$', line)
            assert mt, f"bad ui_text line: {line}"
            x, y, size, fill, role, label = mt.groups()
            body.append(
                f'<text x="{x}" y="{y}" font-family="{FONTS[role]}" font-size="{size}" '
                f'fill="{fill}">{html.escape(label)}</text>'
            )
            counts["ui_text"] += 1
        elif line.startswith("line "):
            _, x0, y0, x1, y1, width, color = line.split(" ")
            body.append(
                f'<line x1="{x0}" y1="{y0}" x2="{x1}" y2="{y1}" stroke="{color}" '
                f'stroke-width="{width}" stroke-linecap="round"/>'
            )
            counts["line"] += 1
        elif line.startswith("circle "):
            _, cx, cy, r, width, color = line.split(" ")
            body.append(
                f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{color}" stroke-width="{width}"/>'
            )
            counts["circle"] += 1
        else:
            raise AssertionError(f"unknown draw command: {line}")
    assert counts["ui_rect"] >= 10, "golden snapshot is missing the popover and control rects"
    assert counts["line"] >= 10, "golden snapshot is missing the graph preview grid"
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
        svg_path = GOLDENS / f"settings-drawer-{theme}.svg"
        commands = pinned_snapshot(tests, theme)
        for color in re.findall(r"#[0-9A-F]{6}", commands):
            assert color in colors, f"{color} in the {theme} snapshot is not a ui/design.blood token"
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
        assert f'data-theme="{theme}"' in svg
        assert "\u2014" not in svg, f"em dash in {svg_path.name}"
    if failed:
        return 1
    print("settings drawer goldens match pinned snapshots (popover, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
