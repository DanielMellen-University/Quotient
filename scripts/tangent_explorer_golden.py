#!/usr/bin/env python3
"""Render and check tangent-line and secant-line explorer SVG goldens (QT-083).

Each ui/goldens/tangent-explorer-<theme>.txt is the draw-command snapshot that
ui/tangent_explorer_tests.blood pins against
quotient_ui.tangent_explorer.scene_snapshot for y = x^2 with the tangent at
x0 = 1 and the secant handle at x1 = 2. This script paints that command list
into ui/goldens/tangent-explorer-<theme>.svg and verifies the tangent line,
secant line, both draggable handles, and the compact badge text.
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


def verify_explorer_commands(commands):
    """Ensure the snapshot has the tangent, secant, handles x0/x1, and badge."""
    lines = commands.split("\n")[1:]
    tangent = [ln for ln in lines if ln.startswith("tangent_line ")]
    secant = [ln for ln in lines if ln.startswith("secant_line ")]
    has_x0 = any(ln.startswith("handle x0 ") for ln in lines)
    has_x1 = any(ln.startswith("handle x1 ") for ln in lines)
    has_badge = any(ln.startswith("badge ") for ln in lines)
    texts = [ln.split('"')[1] for ln in lines if ln.startswith("badge_text ")]
    if len(tangent) != 1 or len(secant) != 1:
        raise AssertionError(f"expected one tangent_line and one secant_line, got {len(tangent)} and {len(secant)}")
    if not (has_x0 and has_x1):
        raise AssertionError(f"expected draggable handles x0 and x1, got x0={has_x0} x1={has_x1}")
    if not has_badge or texts != ["f'(1) = 2    y = 2x - 1", "secant [1, 2] = 3"]:
        raise AssertionError(f"expected badge with slope, tangent equation, and secant slope, got {texts}")


def render(commands, theme):
    verify_explorer_commands(commands)
    grid_body = []
    curve_body = []
    line_body = []
    handle_body = []
    badge_body = []

    for line in commands.split("\n")[1:]:
        if not line:
            continue
        parts = line.split(" ")
        kind = parts[0]
        if kind == "label":
            text = html.escape(line.split('"')[1])
            y = float(parts[2]) + BASELINE
            grid_body.append(
                f'<text x="{parts[1]}" y="{y:.2f}" fill="{parts[5].upper()}" '
                f'font-family="monospace" font-size="12">{text}</text>'
            )
        elif kind in ("minor", "major", "axis"):
            grid_body.append(
                f'<rect x="{parts[1]}" y="{parts[2]}" width="{parts[3]}" '
                f'height="{parts[4]}" fill="{parts[5].upper()}"/>'
            )
        elif kind == "curve_path":
            curve_id = parts[1]
            width = parts[3]
            color = parts[4].upper()
            pts = " ".join(parts[5:])
            curve_body.append(
                f'<polyline data-curve="{curve_id}" fill="none" stroke="{color}" '
                f'stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round" '
                f'points="{pts}"/>'
            )
        elif kind in ("tangent_line", "secant_line"):
            x0, y0, x1, y1, width, color = parts[1], parts[2], parts[3], parts[4], parts[5], parts[6].upper()
            dash = ' stroke-dasharray="7 5"' if kind == "secant_line" else ""
            name = "tangent" if kind == "tangent_line" else "secant"
            line_body.append(
                f'<line data-line="{name}" x1="{x0}" y1="{y0}" x2="{x1}" y2="{y1}" '
                f'stroke="{color}" stroke-width="{width}" stroke-linecap="round"{dash}/>'
            )
        elif kind == "handle":
            name = parts[1]
            cx, cy, r = parts[2], parts[3], parts[4]
            color, ring = parts[5].upper(), parts[6].upper()
            handle_body.append(
                f'<circle data-handle-ring="{name}" cx="{cx}" cy="{cy}" r="8" fill="{ring}"/>'
            )
            handle_body.append(
                f'<circle data-handle="{name}" cx="{cx}" cy="{cy}" r="{r}" fill="{color}"/>'
            )
            lx = float(cx) + 11.0
            ly = float(cy) - 6.0
            handle_body.append(
                f'<text x="{lx:.2f}" y="{ly:.2f}" fill="{color}" '
                f'font-family="monospace" font-size="12">{html.escape(name)}</text>'
            )
        elif kind == "badge":
            x, y, w, h, rx = parts[1], parts[2], parts[3], parts[4], parts[5]
            fill_col, stroke_col = parts[6].upper(), parts[7].upper()
            badge_body.append(
                f'<rect data-badge="true" x="{x}" y="{y}" width="{w}" height="{h}" '
                f'rx="{rx}" fill="{fill_col}" stroke="{stroke_col}" stroke-width="1"/>'
            )
        elif kind == "badge_text":
            x = parts[1]
            y = float(parts[2]) + BASELINE
            color = parts[3].upper()
            label = html.escape(line.split('"')[1])
            badge_body.append(
                f'<text data-badge-text="true" x="{x}" y="{y:.2f}" fill="{color}" '
                f'font-family="monospace" font-size="12">{label}</text>'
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
        + "\n".join(line_body)
        + "\n"
        + "\n".join(handle_body)
        + "\n"
        + "\n".join(badge_body)
        + "\n</g>\n</svg>\n"
    )


def pinned_in_tests():
    """Golden strings embedded in ui/tangent_explorer_tests.blood, keyed by stem."""
    text = (ROOT / "ui" / "tangent_explorer_tests.blood").read_text()
    found = {}
    pattern = re.compile(
        r'test "golden tangent explorer in (\S+) mode[^{]*\{[^{]*?'
        r'let golden = r##"(.*?)"##',
        re.S,
    )
    for theme, body in pattern.findall(text):
        found[f"tangent-explorer-{theme}"] = body
    return found


def main():
    check = "--check" in sys.argv[1:]
    failed = False
    pinned = pinned_in_tests()
    for theme in THEMES:
        stem = f"tangent-explorer-{theme}"
        commands = (GOLDENS / f"{stem}.txt").read_text()
        if check and pinned.get(stem) != commands:
            print(f"golden drift: ui/tangent_explorer_tests.blood does not pin {stem}.txt")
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
        print("tangent explorer goldens match the draw-command snapshots (light and dark, tangent, secant, handles x0/x1, badge)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
