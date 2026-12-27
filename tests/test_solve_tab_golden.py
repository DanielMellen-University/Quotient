#!/usr/bin/env python3
"""Render and verify Solve tab SVG goldens in light and dark modes (QT-060).

Reads ui/goldens/solve-tab-<state>-<theme>.txt, the draw-command snapshots
that ui/solve_tab_tests.blood pins against
quotient_ui.solve_tab.golden_empty and golden_solved, checks every color
against ui/design.blood, and renders or checks
ui/goldens/solve-tab-<state>-<theme>.svg for the empty and solved states.
Pass --write to regenerate the SVGs.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"
TESTS = ROOT / "ui" / "solve_tab_tests.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
THEMES = ("light", "dark")
STATES = ("empty", "solved")


def design_colors():
    text = DESIGN.read_text()
    return {f"#{v.upper()}" for v in re.findall(r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", text)}


def render_svg(commands):
    lines = commands.strip().splitlines()
    m = re.match(r"(light|dark) (empty|solved) scene=([0-9.]+)x([0-9.]+) column=([0-9.]+),([0-9.]+)$", lines[0])
    assert m, f"bad header: {lines[0]}"
    w, h = m.group(3), m.group(4)
    assert float(m.group(6)) <= 760.0, "Solve column wider than 760 px"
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
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">\n'
        + "\n".join(body)
        + "\n</svg>\n"
    )


def main():
    write = "--write" in sys.argv[1:]
    colors = design_colors()
    tests = TESTS.read_text()
    failed = False
    for state in STATES:
        for theme in THEMES:
            stem = f"solve-tab-{state}-{theme}"
            txt_path = GOLDENS / f"{stem}.txt"
            svg_path = GOLDENS / f"{stem}.svg"
            assert txt_path.exists(), f"missing {txt_path.relative_to(ROOT)}"
            commands = txt_path.read_text()
            assert commands in tests, f"{txt_path.relative_to(ROOT)} drifted from ui/solve_tab_tests.blood"
            assert commands.startswith(f"{theme} {state} "), f"bad header in {stem}.txt"
            for color in re.findall(r"#[0-9A-F]{6}", commands):
                assert color in colors, f"{color} in {stem}.txt is not a ui/design.blood token"
            expected = render_svg(commands)
            if write:
                svg_path.write_text(expected)
                print(f"wrote {svg_path.relative_to(ROOT)}")
                svg = expected
            else:
                svg = svg_path.read_text() if svg_path.exists() else ""
                if svg != expected:
                    print(f"golden drift: {svg_path.relative_to(ROOT)}")
                    failed = True
            for chip in ("Auto", "Simplify", "Factor", "Expand", "Solve"):
                assert f">{chip}</text>" in svg, f"missing chip {chip} in {stem}.svg"
            if state == "empty":
                for example in ("x^2 - 5x + 6 = 0", "factor(x^3 - 8)", "2x + y = 5, x - y = 1", "x^2 - 4 &lt; 0"):
                    assert example in svg, f"missing example {example} in {stem}.svg"
                assert "Try one" in svg
            else:
                assert ">Answer</text>" in svg and ">x = 2</text>" in svg and ">x = 3</text>" in svg
    if failed:
        return 1
    print("solve tab goldens match ui/design.blood tokens (empty and solved, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
