#!/usr/bin/env python3
"""Render and verify mobile 390x844 Solve and Graph SVG goldens (QT-110).

The draw-command snapshots are pinned in ui/mobile_responsive_tests.blood
against quotient_ui.mobile_responsive.golden_solve and golden_graph (Graph
shows the expression rail as a bottom sheet at the peek detent). This script
reads those pinned snapshots, checks every color against ui/design.blood,
checks the 390x844 frame and 44 px touch targets, and renders or checks
ui/goldens/mobile-{solve,graph}-{light,dark}.svg. Pass --write to regenerate.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"
TESTS = ROOT / "ui" / "mobile_responsive_tests.blood"

FONTS = {
    "ui": "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
    "math": "STIX Two Math, STIX Two Text, Cambria Math, serif",
    "mono": "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
}
THEMES = ("light", "dark")
TABS = ("solve", "graph")
NUM = r"-?[0-9]+(?:\.[0-9]+)?"
MIN_TOUCH = 44.0


def design_colors():
    text = DESIGN.read_text()
    return {f"#{v.upper()}" for v in re.findall(r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", text)}


def pinned_snapshot(tests, tab, theme):
    m = re.search(
        rf'test "golden {tab} {theme} 390x844 snapshot matches" \{{\s*let golden = r##"(.*?)"##',
        tests,
        re.S,
    )
    assert m, f"missing pinned {tab} {theme} snapshot in ui/mobile_responsive_tests.blood"
    return m.group(1)


def render_svg(commands, tab, theme):
    lines = commands.strip().splitlines()
    m = re.match(r"(light|dark) tab=(solve|graph)(?: sheet=(\w+))? scene=([0-9.]+)x([0-9.]+)$", lines[0])
    assert m, f"bad header: {lines[0]}"
    assert m.group(1) == theme and m.group(2) == tab, f"header {lines[0]} is not {tab} {theme}"
    if tab == "graph":
        assert m.group(3) == "peek", "graph golden must show the peek detent"
    w, h = m.group(4), m.group(5)
    assert (w, h) == ("390.00", "844.00"), f"golden frame is {w}x{h}, expected 390x844"
    body = []
    for line in lines[1:]:
        if not line:
            continue
        if line.startswith("ui_rect "):
            _, x, y, rw, rh, rx, fill, stroke = line.split(" ")
            rx_attr = f' rx="{rx}"' if float(rx) > 0.0 else ""
            stroke_attr = f' stroke="{stroke}" stroke-width="1"' if stroke != "none" else ""
            body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}"{rx_attr} fill="{fill}"{stroke_attr}/>')
        elif line.startswith("ui_line "):
            _, x1, y1, x2, y2, sw, stroke = line.split(" ")
            body.append(
                f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{stroke}" '
                f'stroke-width="{sw}" stroke-linecap="round"/>'
            )
        elif line.startswith("ui_text "):
            mt = re.match(r'^ui_text (' + NUM + r') (' + NUM + r') (' + NUM + r') (#[0-9A-F]{6}) (\w+) "(.*)"$', line)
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


def check_touch_targets(commands, tab, name):
    # Every drawn button is a rounded rect with radius 8. Tabs, actions,
    # keypad keys and zoom buttons must be at least 44 px tall; buttons
    # narrower than 44 px are not allowed either.
    small = []
    for line in commands.splitlines():
        if line.startswith("ui_rect "):
            _, x, y, w, h, r, fill, stroke = line.split(" ")
            if r == "8.00" and (float(h) < MIN_TOUCH or float(w) < MIN_TOUCH):
                small.append(line)
    assert not small, f"{name}: controls below 44 px: {small}"


def main():
    write = "--write" in sys.argv[1:]
    colors = design_colors()
    tests = TESTS.read_text()
    failed = False
    checked = 0
    for tab in TABS:
        for theme in THEMES:
            name = f"mobile-{tab}-{theme}.svg"
            svg_path = GOLDENS / name
            commands = pinned_snapshot(tests, tab, theme)
            for color in re.findall(r"#[0-9A-F]{6}", commands):
                assert color in colors, f"{color} in {name} is not a ui/design.blood token"
            check_touch_targets(commands, tab, name)
            expected = render_svg(commands, tab, theme)
            if write:
                svg_path.write_text(expected)
                print(f"wrote ui/goldens/{name}")
                svg = expected
            else:
                svg = svg_path.read_text() if svg_path.exists() else ""
                if svg != expected:
                    print(f"golden drift: ui/goldens/{name}")
                    failed = True
            needles = [">Quotient</text>", ">Solve</text>", ">Graph</text>"]
            if tab == "solve":
                needles += [">2x + 3 = 11</text>", ">x = 4</text>", ">Backspace</text>"]
            else:
                needles += [">Expressions</text>", ">y = sin(x)</text>", ">Expand</text>", 'width="390.00" height="732.00"']
            for needle in needles:
                assert needle in svg, f"missing {needle!r} in ui/goldens/{name}"
            assert "\u2014" not in svg, f"em dash in ui/goldens/{name}"
            checked += 1
    if failed:
        return 1
    print(f"mobile goldens match ui/design.blood tokens ({checked}/4 at 390x844: solve and graph, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
