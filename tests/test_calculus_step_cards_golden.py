#!/usr/bin/env python3
"""Render and verify calculus step card SVG goldens in light and dark modes (QT-082).

The draw-command snapshots are pinned by ui/calculus_step_cards_tests.blood
against quotient_ui.calculus_step_cards.golden_usub (int(2x*cos(x^2)), with
the u-substitution callout) and golden_ibp (int(x*e^x), with the 2x2
integration-by-parts grid). Math commands come from ui/typeset.blood. This
script checks every color against ui/design.blood and renders or checks
ui/goldens/calculus-step-cards-<case>-<theme>.svg. Pass --write to
regenerate the SVGs.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TESTS = ROOT / "ui" / "calculus_step_cards_tests.blood"
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
THEMES = ("light", "dark")
CASES = ("usub", "ibp")


def design_colors():
    text = DESIGN.read_text()
    return {f"#{v.upper()}" for v in re.findall(r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", text)}


def pinned_snapshot(tests, case, theme):
    marker = f'let golden = r##"{theme} steps='
    found = []
    start = 0
    while True:
        at = tests.find(marker, start)
        if at < 0:
            break
        at += len('let golden = r##"')
        end = tests.find('"##', at)
        assert end >= 0, f"unterminated pinned snapshot in {TESTS.name}"
        found.append(tests[at:end])
        start = end
    want_usub = "1" if case == "usub" else "0"
    for snap in found:
        head = snap.splitlines()[0]
        if f" usub={want_usub} " in head:
            return snap
    raise AssertionError(f"missing pinned {case} {theme} snapshot in ui/{TESTS.name}")


def render_svg(commands, theme):
    lines = commands.strip().splitlines()
    m = re.match(
        r"(light|dark) steps=([0-9]+) usub=([0-9]+) ibp=([0-9]+) scene=([0-9.]+)x([0-9.]+)$",
        lines[0],
    )
    assert m, f"bad header: {lines[0]}"
    assert m.group(1) == theme, f"header theme {m.group(1)} is not {theme}"
    w, h = m.group(5), m.group(6)
    body = []
    math_runs = 0
    for line in lines[1:]:
        if not line:
            continue
        parts = line.split(" ")
        kind = parts[0]
        if kind == "ui_rect":
            _, x, y, rw, rh, rx, fill, stroke = parts
            rx_attr = f' rx="{rx}"' if float(rx) > 0.0 else ""
            stroke_attr = f' stroke="{stroke}" stroke-width="1"' if stroke != "none" else ""
            body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}"{rx_attr} fill="{fill}"{stroke_attr}/>')
        elif kind == "ui_text":
            mt = re.match(r'^ui_text ([0-9.]+) ([0-9.]+) ([0-9.]+) (#[0-9A-F]{6}) (\w+) "(.*)"$', line)
            assert mt, f"bad ui_text line: {line}"
            x, y, size, fill, role, label = mt.groups()
            body.append(
                f'<text x="{x}" y="{y}" font-family="{FONTS[role]}" font-size="{size}" '
                f'fill="{fill}">{html.escape(label)}</text>'
            )
        elif kind == "math_text":
            mt = re.match(
                r'^math_text (-?[0-9.]+) (-?[0-9.]+) ([0-9.]+) (italic|normal) (#[0-9A-F]{6}) "(.*)"$',
                line,
            )
            assert mt, f"bad math_text line: {line}"
            x, y, size, style, fill, label = mt.groups()
            baseline = float(y) + float(size) * 0.78
            body.append(
                f'<text x="{x}" y="{baseline:.2f}" font-family="{FONT_MATH}" font-size="{size}" '
                f'font-style="{style}" fill="{fill}">{html.escape(label)}</text>'
            )
            math_runs += 1
        elif kind == "math_rule":
            _, x, y, rw, rh, fill = parts
            body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}" fill="{fill}"/>')
            math_runs += 1
        elif kind == "math_stroke":
            _, x0, y0, x1, y1, thickness, color = parts
            body.append(
                f'<line x1="{x0}" y1="{y0}" x2="{x1}" y2="{y1}" stroke="{color}" '
                f'stroke-width="{thickness}" stroke-linecap="round"/>'
            )
            math_runs += 1
        else:
            raise AssertionError(f"unknown draw command: {line}")
    assert math_runs > 0, "golden snapshot has no typeset math"
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">\n'
        + "\n".join(body)
        + "\n</svg>\n"
    )


def check_case(svg, case, name):
    if case == "usub":
        assert ">Substitution</text>" in svg, f"missing substitution callout in {name}"
        assert ">Integration by parts</text>" not in svg, f"unexpected parts grid in {name}"
        assert ">Substitute u = x^2</text>" in svg, f"missing substitution step in {name}"
        assert ">du</text>" in svg, f"missing du line in {name}"
    else:
        assert ">Integration by parts</text>" in svg, f"missing parts grid in {name}"
        assert ">Substitution</text>" not in svg, f"unexpected substitution callout in {name}"
        for label in ("u", "dv", "du", "v"):
            assert f">{label}</text>" in svg, f"missing grid label {label} in {name}"
        assert ">Choose u and dv by LIATE</text>" in svg, f"missing LIATE step in {name}"
    assert ">Solution steps</text>" in svg, f"missing header in {name}"
    assert ">Add the constant of integration</text>" in svg, f"missing constant step in {name}"


def main():
    write = "--write" in sys.argv[1:]
    colors = design_colors()
    tests = TESTS.read_text()
    failed = False
    for case in CASES:
        for theme in THEMES:
            svg_path = GOLDENS / f"calculus-step-cards-{case}-{theme}.svg"
            commands = pinned_snapshot(tests, case, theme)
            assert commands.startswith(f"{theme} steps="), f"bad header in {case} {theme} snapshot"
            for color in re.findall(r"#[0-9A-F]{6}", commands):
                assert color in colors, f"{color} in the {case} {theme} snapshot is not a ui/design.blood token"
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
            check_case(svg, case, str(svg_path.relative_to(ROOT)))
    if failed:
        return 1
    print("calculus step card goldens match ui/design.blood tokens (u-substitution and integration by parts, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
