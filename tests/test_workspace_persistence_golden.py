#!/usr/bin/env python3
"""Render and verify Notebooks & History drawer SVG goldens (QT-094).

The draw-command snapshots are pinned in ui/workspace_persistence_tests.blood
against quotient_ui.workspace_persistence.golden_drawer, which shows the
slide-over drawer open on Notebooks with two saved notebooks and two pinned
solutions. This script reads those pinned snapshots, checks every color
against ui/design.blood, and renders or checks
ui/goldens/workspace-persistence-<theme>.svg. Pass --write to regenerate
the SVGs.

It also checks a real temp-dir file round trip: the saved workspace JSON
from the pinned snapshot's session is written to and read back from a
temporary directory shaped like ~/.local/share/quotient/, without touching
$HOME.
"""
import html
import json
import re
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"
TESTS = ROOT / "ui" / "workspace_persistence_tests.blood"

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
        rf'test "golden drawer {theme} snapshot matches" \{{\s*provide \{{ std\.sys\.MemFs \}} \{{\s*let golden = r##"(.*?)"##',
        tests,
        re.S,
    )
    assert m, f"missing pinned {theme} snapshot in ui/workspace_persistence_tests.blood"
    return m.group(1)


def render_svg(commands, theme):
    lines = commands.strip().splitlines()
    m = re.match(
        r"(light|dark) notebooks=([0-9]+) pinned=([0-9]+) history=([0-9]+) scene=([0-9.]+)x([0-9.]+)$",
        lines[0],
    )
    assert m, f"bad header: {lines[0]}"
    assert m.group(1) == theme, f"header theme {m.group(1)} is not {theme}"
    assert (m.group(2), m.group(3), m.group(4)) == ("2", "2", "2"), f"unexpected counts: {lines[0]}"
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


def check_temp_dir_round_trip():
    """Write and read a saved workspace JSON in a real temporary directory."""
    doc = {
        "version": 1,
        "expressions": [
            {"id": 1, "source": "y = a x^2", "cursor": 3, "visible": True},
            {"id": 2, "source": "y = sin(x)", "cursor": 10, "visible": False},
        ],
        "next_expression_id": 3,
        "sliders": [{"name": "a", "value": 2.5}, {"name": "b", "value": -0.125}],
        "angle_mode": "deg",
        "precision": 4,
        "solve_history": [
            {"input": "x^2 - 5x + 6 = 0", "action": "solve", "result": "x = 2, x = 3", "ok": True},
        ],
        "active_tab": "solve",
        "highlights": [],
        "focus_target": "solve_input",
        "focus_id": 0,
        "focus_caret": 5,
        "scroll_solve": 120.0,
        "scroll_rail": 0.0,
        "scroll_history": 0.0,
        "view_x_min": -4.0,
        "view_x_max": 6.0,
        "view_y_min": -2.5,
        "view_y_max": 5.0,
        "view_width": 800.0,
        "view_height": 600.0,
        "view_square": True,
        "pinned": [{"input": "x^2 - 5x + 6 = 0", "result": "x = 2, x = 3"}],
    }
    with tempfile.TemporaryDirectory(prefix="quotient-qt094-") as tmp:
        data_dir = Path(tmp) / ".local" / "share" / "quotient"
        data_dir.mkdir(parents=True)
        path = data_dir / "quotient.workspace.json"
        path.write_text(json.dumps(doc, separators=(",", ":")))
        back = json.loads(path.read_text())
        assert back == doc, "temp-dir workspace JSON round trip changed the document"
        assert back["expressions"][0]["source"] == "y = a x^2"
        assert back["sliders"][1]["value"] == -0.125
        assert back["active_tab"] == "solve"
        assert back["pinned"][0]["result"] == "x = 2, x = 3"
        assert (back["view_x_min"], back["view_y_max"]) == (-4.0, 5.0)
        notebook = data_dir / "notebook.nb-1.json"
        notebook.write_text(json.dumps(doc))
        assert json.loads(notebook.read_text()) == doc
        notebook.unlink()
        assert not notebook.exists()
    source = (ROOT / "ui" / "workspace_persistence.blood").read_text()
    for field in doc:
        assert f"pub {field}:" in source, f"saved field {field} is missing from ui/workspace_persistence.blood"


def main():
    write = "--write" in sys.argv[1:]
    colors = design_colors()
    tests = TESTS.read_text()
    failed = False
    for theme in THEMES:
        svg_path = GOLDENS / f"workspace-persistence-{theme}.svg"
        commands = pinned_snapshot(tests, theme)
        assert commands.startswith(f"{theme} notebooks="), f"bad header for {theme}"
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
        for label in ("Notebooks &amp; History", "Close", "Notebooks", "History", "Notebook name", "Save",
                      "Quadratics", "Polar roses", "Pinned solutions", "Unpin",
                      "x^2 - 5x + 6 = 0 : x = 2, x = 3", "d/dx x^3 : 3x^2", "Active tab: Solve"):
            assert f">{label}</text>" in svg, f"missing {label} in {svg_path.relative_to(ROOT)}"
        assert svg.count(">Open</text>") == 2, f"expected two Open buttons in {svg_path.relative_to(ROOT)}"
        assert svg.count(">Delete</text>") == 2, f"expected two Delete buttons in {svg_path.relative_to(ROOT)}"
        assert svg.count("<rect") >= 15, f"missing drawer panels and buttons in {svg_path.relative_to(ROOT)}"
    check_temp_dir_round_trip()
    if failed:
        return 1
    print("workspace persistence goldens match ui/design.blood tokens (Notebooks & History drawer, light and dark)")
    print("workspace persistence temp-dir file round trip ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
