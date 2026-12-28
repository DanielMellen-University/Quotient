#!/usr/bin/env python3
"""Render and verify matrix editor SVG goldens in light and dark modes (QT-093).

The draw-command snapshots are pinned in ui/matrix_editor_tests.blood against
quotient_ui.matrix_editor.golden_inverse, which shows the 2 by 2 grid for
[[1, 2], [3, 4]] with its inverse and the Gauss-Jordan steps, typeset by
ui/typeset.blood. This script reads those pinned snapshots, checks every
color against ui/design.blood, and renders or checks
ui/goldens/matrix-editor-<theme>.svg. Pass --write to regenerate the SVGs.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"
TESTS = ROOT / "ui" / "matrix_editor_tests.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
THEMES = ("light", "dark")


def design_colors():
    text = DESIGN.read_text()
    return {f"#{v.upper()}" for v in re.findall(r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", text)}


def pinned_snapshot(tests, theme):
    m = re.search(
        rf'test "golden inverse {theme} snapshot matches" \{{\s*let golden = r##"(.*?)"##',
        tests,
        re.S,
    )
    assert m, f"missing pinned {theme} snapshot in ui/matrix_editor_tests.blood"
    return m.group(1)


def render_svg(commands, theme):
    lines = commands.strip().splitlines()
    m = re.match(r"(light|dark) rows=([0-9]+) cols=([0-9]+) steps=([0-9]+) scene=([0-9.]+)x([0-9.]+)$", lines[0])
    assert m, f"bad header: {lines[0]}"
    assert m.group(1) == theme, f"header theme {m.group(1)} is not {theme}"
    assert (m.group(2), m.group(3), m.group(4)) == ("2", "2", "5"), f"unexpected grid or step count: {lines[0]}"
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
        elif line.startswith("ui_rule "):
            _, x, y, rw, rh, fill = line.split(" ")
            body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}" fill="{fill}"/>')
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
        svg_path = GOLDENS / f"matrix-editor-{theme}.svg"
        commands = pinned_snapshot(tests, theme)
        assert commands.startswith(f"{theme} rows="), f"bad header for {theme}"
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
        for label in ("Matrix", "[[1, 2], [3, 4]]", "Hide grid", "2 x 2", "+ Row", "- Col",
                      "RREF", "Determinant", "Inverse", "Transpose", "Steps, 5 steps"):
            assert f">{html.escape(label)}</text>" in svg, f"missing {label} in {svg_path.relative_to(ROOT)}"
        for n in range(1, 6):
            assert f">{n}</text>" in svg, f"missing step number {n} in {svg_path.relative_to(ROOT)}"
        for value in ("1", "2", "3", "4"):
            assert f">{value}</text>" in svg, f"missing grid entry {value} in {svg_path.relative_to(ROOT)}"
        assert svg.count("<rect") > 40, f"missing matrix brackets and rules in {svg_path.relative_to(ROOT)}"
    if failed:
        return 1
    print("matrix editor goldens match ui/design.blood tokens (2x2 grid and inverse steps, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
