#!/usr/bin/env python3
"""Render and verify example gallery modal SVG goldens (QT-101).

The draw-command snapshots are pinned in ui/example_gallery_tests.blood
against quotient_ui.example_gallery.golden_modal, which shows the gallery
modal open on All with all ten curated examples. This script reads those
pinned snapshots, checks every color against ui/design.blood, and renders
or checks ui/goldens/example-gallery-<theme>.svg. Pass --write to
regenerate the SVGs.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"
TESTS = ROOT / "ui" / "example_gallery_tests.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
THEMES = ("light", "dark")

CARD_TITLES = (
    "Quadratic roots",
    "Intersecting lines",
    "Cubic extrema",
    "Area under a parabola",
    "Polar rose",
    "Cardioid",
    "Folium of Descartes",
    "Half plane",
    "Closed disk",
    "Taylor series of sin(x)",
)


def design_colors():
    text = DESIGN.read_text()
    return {f"#{v.upper()}" for v in re.findall(r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", text)}


def pinned_snapshot(tests, theme):
    m = re.search(
        rf'test "golden modal {theme} snapshot matches" \{{\s*let golden = r##"(.*?)"##',
        tests,
        re.S,
    )
    assert m, f"missing pinned {theme} snapshot in ui/example_gallery_tests.blood"
    return m.group(1)


def render_svg(commands, theme):
    lines = commands.strip().splitlines()
    m = re.match(
        r"(light|dark) open=([0-9]+) filter=([A-Za-z ]+) shown=([0-9]+) scene=([0-9.]+)x([0-9.]+)$",
        lines[0],
    )
    assert m, f"bad header: {lines[0]}"
    assert m.group(1) == theme, f"header theme {m.group(1)} is not {theme}"
    assert (m.group(2), m.group(3), m.group(4)) == ("1", "All", "10"), f"unexpected counts: {lines[0]}"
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
        svg_path = GOLDENS / f"example-gallery-{theme}.svg"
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
        assert ">Example gallery</text>" in svg, f"missing modal title in {svg_path.relative_to(ROOT)}"
        for title in CARD_TITLES:
            assert f">{html.escape(title)}</text>" in svg, f"missing {title!r} in {svg_path.relative_to(ROOT)}"
        assert svg.count(">Load</text>") == 10, f"expected ten Load buttons in {svg_path.relative_to(ROOT)}"
    if failed:
        return 1
    print("example gallery goldens match ui/design.blood tokens (gallery modal, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
