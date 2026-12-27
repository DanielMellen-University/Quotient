#!/usr/bin/env python3
"""Render and check Taylor polynomial comparison slider SVG goldens (QT-088).

Each ui/goldens/taylor-slider-<theme>.txt is the draw-command snapshot that
ui/taylor_slider_tests.blood pins against
quotient_ui.taylor_slider.scene_snapshot for sin(x) with T_5(x) about a = 0
overlaid. This script paints that command list into
ui/goldens/taylor-slider-<theme>.svg and verifies the dashed Taylor overlay,
the center marker, the panel, the typeset equation, and the linked n and a
sliders.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
THEMES = ("light", "dark")
BACKGROUND = {"light": "#FFFFFF", "dark": "#111214"}
WIDTH, HEIGHT = 800, 600
BASELINE = 12.0
EQUATION = 'equation_text "T_5(x) = x - (x^3/6) + x^5/120"'


def quoted(line):
    return html.escape(line.split('"')[1])


def verify_commands(commands, theme):
    """Ensure the snapshot shows sin(x), the dashed T_5(x) overlay, and the sliders."""
    lines = commands.split("\n")
    if not lines[0].startswith(f"{theme} canvas="):
        raise AssertionError(f"expected {theme} canvas header, got {lines[0]!r}")
    body = lines[1:]
    curves = [ln for ln in body if ln.startswith("curve_path ")]
    overlay = [ln for ln in body if ln.startswith("taylor_path ")]
    if len(curves) != 1 or " solid " not in curves[0]:
        raise AssertionError("expected one solid sin(x) curve")
    if len(overlay) != 1 or overlay[0].split(" ")[2] != "dashed":
        raise AssertionError("expected one dashed taylor_path overlay")
    if len(overlay[0].split(" ")[5:]) < 50:
        raise AssertionError("dashed Taylor overlay has too few points")
    if not any(ln.startswith("center_mark ") for ln in body):
        raise AssertionError("expected the center marker a = 0")
    if not any(ln.startswith("panel ") for ln in body):
        raise AssertionError("expected the Taylor panel")
    if EQUATION not in body:
        raise AssertionError(f"expected {EQUATION}")
    eq = [ln.split('"')[1] for ln in body if ln.startswith("eq_text ")]
    if eq[:4] != ["T", "5", "x", "="] or "120" not in eq:
        raise AssertionError(f"expected typeset T_5(x) equation, got {eq}")
    if sum(1 for ln in body if ln.startswith("eq_rule ")) != 2:
        raise AssertionError("expected two fraction bars in the typeset equation")
    thumbs = [ln.split(" ")[1] for ln in body if ln.startswith("slider_thumb ")]
    if thumbs != ["n", "a"]:
        raise AssertionError(f"expected linked sliders n and a, got {thumbs}")
    values = [ln.split('"')[1] for ln in body if ln.startswith("slider_value ")]
    if values != ["5", "0"]:
        raise AssertionError(f"expected slider values n = 5 and a = 0, got {values}")


def render(commands, theme):
    verify_commands(commands, theme)
    grid_body, curve_body, overlay_body, panel_body = [], [], [], []
    for line in commands.split("\n")[1:]:
        if not line:
            continue
        parts = line.split(" ")
        kind = parts[0]
        if kind == "label":
            y = float(parts[2]) + BASELINE
            grid_body.append(
                f'<text x="{parts[1]}" y="{y:.2f}" fill="{parts[5].upper()}" '
                f'font-family="monospace" font-size="12">{quoted(line)}</text>'
            )
        elif kind in ("minor", "major", "axis"):
            grid_body.append(
                f'<rect x="{parts[1]}" y="{parts[2]}" width="{parts[3]}" '
                f'height="{parts[4]}" fill="{parts[5].upper()}"/>'
            )
        elif kind == "curve_path":
            pts = " ".join(parts[5:])
            curve_body.append(
                f'<polyline data-curve="{parts[1]}" fill="none" stroke="{parts[4].upper()}" '
                f'stroke-width="{parts[3]}" stroke-linecap="round" stroke-linejoin="round" '
                f'points="{pts}"/>'
            )
        elif kind == "taylor_path":
            pts = " ".join(parts[5:])
            overlay_body.append(
                f'<polyline data-taylor="{parts[1]}" data-style="dashed" fill="none" stroke="{parts[4].upper()}" '
                f'stroke-width="{parts[3]}" stroke-dasharray="10 6" stroke-linecap="round" '
                f'stroke-linejoin="round" points="{pts}"/>'
            )
        elif kind == "center_mark":
            overlay_body.append(
                f'<line data-center="true" x1="{parts[1]}" y1="{parts[2]}" x2="{parts[3]}" y2="{parts[4]}" '
                f'stroke="{parts[5].upper()}" stroke-width="1" stroke-dasharray="2 4"/>'
            )
        elif kind == "panel":
            x, y, w, h, rx = parts[1:6]
            panel_body.append(
                f'<rect data-panel="true" x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" '
                f'fill="{parts[6].upper()}" stroke="{parts[7].upper()}" stroke-width="1"/>'
            )
        elif kind in ("panel_title", "slider_label", "slider_value"):
            y = float(parts[2]) + BASELINE
            panel_body.append(
                f'<text data-{kind.replace("_", "-")}="true" x="{parts[1]}" y="{y:.2f}" fill="{parts[4].upper()}" '
                f'font-family="monospace" font-size="{parts[3]}">{quoted(line)}</text>'
            )
        elif kind == "eq_text":
            size = float(parts[3])
            y = float(parts[2]) + size * 0.8
            panel_body.append(
                f'<text data-eq="true" x="{parts[1]}" y="{y:.2f}" fill="{parts[4].upper()}" '
                f'font-family="serif" font-style="italic" font-size="{parts[3]}">{quoted(line)}</text>'
            )
        elif kind == "eq_rule":
            panel_body.append(
                f'<rect data-eq-rule="true" x="{parts[1]}" y="{parts[2]}" width="{parts[3]}" '
                f'height="{parts[4]}" fill="{parts[6].upper()}"/>'
            )
        elif kind == "eq_stroke":
            panel_body.append(
                f'<line data-eq-stroke="true" x1="{parts[1]}" y1="{parts[2]}" x2="{parts[3]}" y2="{parts[4]}" '
                f'stroke="{parts[6].upper()}" stroke-width="{parts[5]}"/>'
            )
        elif kind in ("slider_track", "slider_fill"):
            panel_body.append(
                f'<rect data-{kind.replace("_", "-")}="true" x="{parts[1]}" y="{parts[2]}" width="{parts[3]}" '
                f'height="{parts[4]}" rx="{parts[5]}" fill="{parts[6].upper()}"/>'
            )
        elif kind == "slider_thumb":
            name, cx, cy, r = parts[1:5]
            panel_body.append(
                f'<circle data-thumb-ring="{name}" cx="{cx}" cy="{cy}" r="{r}" fill="{parts[6].upper()}"/>'
            )
            panel_body.append(
                f'<circle data-thumb="{name}" cx="{cx}" cy="{cy}" r="{float(r) - 2.0:.2f}" fill="{parts[5].upper()}"/>'
            )

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" '
        f'viewBox="0 0 {WIDTH} {HEIGHT}">\n'
        f'<defs><clipPath id="canvas"><rect width="{WIDTH}" height="{HEIGHT}"/></clipPath></defs>\n'
        f'<rect width="{WIDTH}" height="{HEIGHT}" fill="{BACKGROUND[theme]}"/>\n'
        f'<g clip-path="url(#canvas)">\n'
        + "\n".join(grid_body)
        + "\n"
        + "\n".join(curve_body)
        + "\n"
        + "\n".join(overlay_body)
        + "\n"
        + "\n".join(panel_body)
        + "\n</g>\n</svg>\n"
    )


def pinned_in_tests():
    """Golden strings embedded in ui/taylor_slider_tests.blood, keyed by stem."""
    text = (ROOT / "ui" / "taylor_slider_tests.blood").read_text()
    found = {}
    pattern = re.compile(
        r'test "golden Taylor slider in (\S+) mode[^{]*\{[^{]*?'
        r'let golden = r##"(.*?)"##',
        re.S,
    )
    for theme, body in pattern.findall(text):
        found[f"taylor-slider-{theme}"] = body
    return found


def main():
    check = "--check" in sys.argv[1:]
    failed = False
    pinned = pinned_in_tests()
    for theme in THEMES:
        stem = f"taylor-slider-{theme}"
        commands = (GOLDENS / f"{stem}.txt").read_text()
        if check and pinned.get(stem) != commands:
            print(f"golden drift: ui/taylor_slider_tests.blood does not pin {stem}.txt")
            failed = True
        expected = render(commands, theme)
        path = GOLDENS / f"{stem}.svg"
        if check:
            actual = path.read_text() if path.exists() else ""
            if actual != expected:
                print(f"golden drift: {path.relative_to(ROOT)}")
                failed = True
        else:
            path.write_text(expected)
            print(f"wrote {path.relative_to(ROOT)}")
    if failed:
        return 1
    if check:
        print("Taylor slider goldens match the draw-command snapshots (light and dark, sin(x), dashed T_5(x), equation, sliders n and a)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
