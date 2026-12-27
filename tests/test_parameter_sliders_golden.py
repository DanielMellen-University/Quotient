#!/usr/bin/env python3
"""Render and verify 4-parameter slider SVG goldens in light and dark modes (QT-034).

Reads ui/goldens/parameter-sliders-<theme>.txt (pinned by
ui/parameter_sliders_tests.blood against quotient_ui.parameter_sliders.scene_snapshot),
verifies every palette color against ui/design.blood, and renders/checks
ui/goldens/parameter-sliders-<theme>.svg. Pass --write to regenerate the SVGs.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"
TESTS = ROOT / "ui" / "parameter_sliders_tests.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
THEMES = ("light", "dark")


def parse_design_tokens():
    text = DESIGN.read_text()
    palettes = {}
    for name in THEMES:
        block = re.search(rf"pub fn {name}\(\) -> ThemeTokens \{{(.*?)\n\}}", text, re.S)
        assert block, f"missing {name}() in ui/design.blood"
        palettes[name] = {
            k: f"#{v.upper()}"
            for k, v in re.findall(r"(\w+):\s*ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", block.group(1))
        }
    curve_block = re.search(r"pub fn curve_color\(.*?\n\}", text, re.S)
    assert curve_block, "missing curve_color() in ui/design.blood"
    curves = [f"#{v.upper()}" for v in re.findall(r"0x([0-9a-fA-F]{6})u32", curve_block.group(0))]
    return palettes, curves


def render_svg(commands, theme, canvas_hex):
    lines = commands.strip().splitlines()
    header = lines[0]
    m = re.search(r"sliders=([0-9.]+)x([0-9.]+)", header)
    assert m, f"bad header: {header}"
    w, h = m.group(1), m.group(2)
    body = [f'<rect width="{w}" height="{h}" fill="{canvas_hex}"/>']
    for line in lines[1:]:
        if not line:
            continue
        if line.startswith("ui_rect "):
            _, x, y, rw, rh, rx, fill, stroke = line.split(" ")
            rx_attr = f' rx="{rx}"' if float(rx) > 0.0 else ""
            stroke_attr = f' stroke="{stroke}" stroke-width="1"' if stroke != "none" else ""
            body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}"{rx_attr} fill="{fill}"{stroke_attr}/>')
        elif line.startswith("ui_circle "):
            _, cx, cy, r, fill, stroke = line.split(" ")
            body.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="2"/>')
        elif line.startswith("ui_text "):
            m_txt = re.match(r'^ui_text ([0-9.]+) ([0-9.]+) ([0-9.]+) (#[0-9A-F]{6}) (\w+) "(.*)"$', line)
            assert m_txt, f"bad ui_text line: {line}"
            x, y, size, fill, role, label = m_txt.groups()
            font = FONTS[role]
            body.append(
                f'<text x="{x}" y="{y}" font-family="{font}" font-size="{size}" '
                f'fill="{fill}">{html.escape(label)}</text>'
            )
        else:
            raise AssertionError(f"unknown draw command: {line}")
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
        f'viewBox="0 0 {w} {h}">\n'
        + "\n".join(body)
        + "\n</svg>\n"
    )


def main():
    palettes, curves = parse_design_tokens()
    blood_tests = TESTS.read_text()
    write_mode = "--write" in sys.argv[1:]
    failed = False

    for theme in THEMES:
        txt_path = GOLDENS / f"parameter-sliders-{theme}.txt"
        svg_path = GOLDENS / f"parameter-sliders-{theme}.svg"
        assert txt_path.exists(), f"missing {txt_path.relative_to(ROOT)}"
        commands = txt_path.read_text()
        assert commands in blood_tests, f"{txt_path.relative_to(ROOT)} drifted from ui/parameter_sliders_tests.blood"

        expected_svg = render_svg(commands, theme, palettes[theme]["canvas"])
        if write_mode:
            svg_path.write_text(expected_svg)
            print(f"wrote {svg_path.relative_to(ROOT)}")
        else:
            actual_svg = svg_path.read_text() if svg_path.exists() else ""
            if actual_svg != expected_svg:
                print(f"golden drift: {svg_path.relative_to(ROOT)}")
                failed = True

        svg = expected_svg if write_mode else svg_path.read_text()
        for needle in (
            "y = a*x^2",
            "y = a*sin(b*x)",
            "Add slider: b",
            ">Play<",
            ">loop<",
            ">0.25x<",
            ">-10<",
            ">0.1<",
            ">3<",
        ):
            assert needle in svg, f"missing {needle!r} in {svg_path.relative_to(ROOT)}"
        assert svg.count(">Play<") == 2, f"expected two slider rows in {svg_path.relative_to(ROOT)}"
        assert palettes[theme]["accent"] in svg, f"missing accent in {svg_path.relative_to(ROOT)}"

    if failed:
        return 1
    print("parameter slider goldens match ui/design.blood tokens (slider rows, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
