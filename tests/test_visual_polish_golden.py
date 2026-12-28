#!/usr/bin/env python3
"""Render and verify the visual polish goldens and the 12-screen light/dark suite (QT-108).

The polish board snapshots are pinned in ui/visual_polish_tests.blood
against quotient_ui.visual_polish.golden_polish, which lays out the
button feedback rows, the calm empty and error cards, and step cards at
collapsed, mid-transition, and expanded progress. This script renders or
checks ui/goldens/visual-polish-<theme>.svg from those snapshots.

It then checks the 12 key screens in both light and dark modes (24
pinned SVGs). Each screen golden is produced by its own golden checker,
which already ran earlier in scripts/check-ui.sh, so this suite confirms
every one of those files exists, is a well-formed SVG, carries its
appearance's canvas or surface color, differs between light and dark,
and keeps hairline borders at 1px on the chrome screens. Pass --write to
regenerate the polish board SVGs.
"""
import html
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"
TESTS = ROOT / "ui" / "visual_polish_tests.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
THEMES = ("light", "dark")

# The 12 key screens, each pinned in light and dark.
KEY_SCREENS = (
    ("desktop shell", "shell-desktop"),
    ("Solve tab empty state", "solve-tab-empty"),
    ("Solve tab solved", "solve-tab-solved"),
    ("step viewer", "step-viewer"),
    ("calculus step cards", "calculus-step-cards-usub"),
    ("expression rail", "expression-rail"),
    ("graph curves", "curve-renderer"),
    ("math input error", "math-input-error"),
    ("settings drawer", "settings-drawer"),
    ("command palette", "command-palette"),
    ("example gallery", "example-gallery"),
    ("split screen", "split-screen"),
)

# Chrome screens whose borders are hairlines only.
HAIRLINE_ONLY = {"solve-tab-empty", "solve-tab-solved", "step-viewer", "calculus-step-cards-usub",
                 "command-palette", "example-gallery"}

BACKGROUND = {
    "light": {"#FAFAFA", "#FFFFFF"},
    "dark": {"#111214", "#17181C"},
}


def design_colors():
    text = DESIGN.read_text()
    return {f"#{v.upper()}" for v in re.findall(r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", text)}


def pinned_snapshot(tests, theme):
    m = re.search(
        rf'test "golden polish {theme} snapshot matches" \{{\s*let golden = r##"(.*?)"##',
        tests,
        re.S,
    )
    assert m, f"missing pinned {theme} snapshot in ui/visual_polish_tests.blood"
    return m.group(1)


def render_svg(commands, theme):
    lines = commands.strip().splitlines()
    m = re.match(r"(light|dark) polish scene=([0-9.]+)x([0-9.]+)$", lines[0])
    assert m, f"bad header: {lines[0]}"
    assert m.group(1) == theme, f"header theme {m.group(1)} is not {theme}"
    w, h = m.group(2), m.group(3)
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


def check_polish_board(write, colors):
    tests = TESTS.read_text()
    failed = False
    for theme in THEMES:
        svg_path = GOLDENS / f"visual-polish-{theme}.svg"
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
        for needle in ("Visual polish", "Primary", "Secondary", "Rest", "Hover", "Pressed", "Disabled",
                       "Nothing plotted yet", "Could not read that input"):
            assert f">{needle}</text>" in svg, f"missing {needle!r} in {svg_path.relative_to(ROOT)}"
        widths = set(re.findall(r'stroke-width="([^"]*)"', svg))
        assert widths <= {"1"}, f"polish board borders are not 1px hairlines: {sorted(widths)}"
    return failed


def check_key_screens():
    checked = 0
    problems = []
    for label, stem in KEY_SCREENS:
        pair = {}
        for theme in THEMES:
            path = GOLDENS / f"{stem}-{theme}.svg"
            if not path.exists():
                problems.append(f"missing {path.relative_to(ROOT)} ({label}, {theme})")
                continue
            svg = path.read_text()
            try:
                root = ET.fromstring(svg)
            except ET.ParseError as err:
                problems.append(f"{path.relative_to(ROOT)} is not well-formed SVG: {err}")
                continue
            if not root.tag.endswith("svg"):
                problems.append(f"{path.relative_to(ROOT)} root is not svg")
            fills = re.findall(r'fill="(#[0-9A-Fa-f]{6})"', svg)
            if not fills or fills[0].upper() not in BACKGROUND[theme]:
                problems.append(f"{path.relative_to(ROOT)} does not open on the {theme} canvas")
            if stem in HAIRLINE_ONLY:
                widths = {float(v) for v in re.findall(r'stroke-width="([^"]*)"', svg)}
                if widths - {1.0}:
                    problems.append(f"{path.relative_to(ROOT)} has non-hairline borders: {sorted(widths)}")
            pair[theme] = svg
            checked += 1
        if len(pair) == 2 and pair["light"] == pair["dark"]:
            problems.append(f"{stem} light and dark goldens are identical")
    for p in problems:
        print(p)
    return checked, not problems


def main():
    write = "--write" in sys.argv[1:]
    colors = design_colors()
    failed = check_polish_board(write, colors)
    checked, ok = check_key_screens()
    if failed or not ok:
        return 1
    print("visual polish goldens match ui/design.blood tokens (polish board, light and dark)")
    print(f"visual polish key screen suite: {checked}/{len(KEY_SCREENS) * 2} goldens "
          f"({len(KEY_SCREENS)} screens x light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
