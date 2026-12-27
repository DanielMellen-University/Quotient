#!/usr/bin/env python3
"""Render and check implicit curve and inequality GPU renderer SVG goldens (QT-032).

Each ui/goldens/implicit-renderer-<theme>.txt is the draw-command snapshot that
ui/implicit_renderer_tests.blood pins against
quotient_ui.implicit_renderer.scene_snapshot for x^2 + y^2 = 16, y < x^2 - 2,
and y >= -x. This script verifies resolution, 18% fill opacity, solid vs dashed
boundary styles, and fill-before-stroke ordering, then renders
ui/goldens/implicit-renderer-<theme>.svg.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
THEMES = ("light", "dark")
BACKGROUND = {"light": "#FFFFFF", "dark": "#17181C"}
WIDTH, HEIGHT = 800, 600
BASELINE = 12.0


def verify_commands(commands):
    """Verify QT-032 invariants on the draw-command snapshot."""
    fills = {}
    implicits = []
    boundaries = {}
    seen_stroke = False
    for line in commands.split("\n")[1:]:
        if not line:
            continue
        parts = line.split(" ")
        kind = parts[0]
        if kind in ("fill_poly", "fill_rect"):
            if seen_stroke:
                raise AssertionError("inequality fill emitted after curve/boundary stroke")
            region_id = parts[1]
            opacity = float(parts[2])
            if abs(opacity - 0.18) > 1e-6:
                raise AssertionError(f"expected 0.18 fill opacity for region {region_id}, got {opacity}")
            fills[region_id] = fills.get(region_id, 0) + 1
        elif kind == "implicit_path":
            seen_stroke = True
            curve_id = parts[1]
            res = parts[2]
            style = parts[3]
            if curve_id == "1" and res != "128x128":
                raise AssertionError(f"expected settled 128x128 implicit curve, got {res}")
            if style != "solid":
                raise AssertionError(f"expected solid implicit curve, got {style}")
            implicits.append(curve_id)
        elif kind == "ineq_boundary":
            seen_stroke = True
            region_id = parts[1]
            relation = parts[2]
            style = parts[3]
            boundaries[region_id] = (relation, style)
    if "1" not in implicits:
        raise AssertionError("missing implicit_path for x^2 + y^2 = 16 (id 1)")
    if fills.get("2", 0) == 0 or fills.get("3", 0) == 0:
        raise AssertionError(f"expected overlapping 18% fills for regions 2 and 3, got {fills}")
    if boundaries.get("2") != ("<", "dashed"):
        raise AssertionError(f"expected dashed '<' boundary for y < x^2 - 2, got {boundaries.get('2')}")
    if boundaries.get("3") != (">=", "solid"):
        raise AssertionError(f"expected solid '>=' boundary for y >= -x, got {boundaries.get('3')}")


def render(commands, theme):
    verify_commands(commands)
    grid_body = []
    fill_body = []
    stroke_body = []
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
        elif kind == "fill_poly":
            region_id = parts[1]
            opacity = parts[2]
            color = parts[3].upper()
            pts = " ".join(parts[4:])
            fill_body.append(
                f'<polygon data-region="{region_id}" fill="{color}" '
                f'fill-opacity="{opacity}" points="{pts}"/>'
            )
        elif kind == "fill_rect":
            region_id = parts[1]
            opacity = parts[2]
            color = parts[3].upper()
            fill_body.append(
                f'<rect data-region="{region_id}" x="{parts[4]}" y="{parts[5]}" '
                f'width="{parts[6]}" height="{parts[7]}" fill="{color}" '
                f'fill-opacity="{opacity}"/>'
            )
        elif kind == "implicit_path":
            curve_id = parts[1]
            res = parts[2]
            width = parts[4]
            color = parts[5].upper()
            pts = " ".join(parts[6:])
            stroke_body.append(
                f'<polyline data-implicit="{curve_id}" data-resolution="{res}" fill="none" '
                f'stroke="{color}" stroke-width="{width}" stroke-linecap="round" '
                f'stroke-linejoin="round" points="{pts}"/>'
            )
        elif kind == "ineq_boundary":
            region_id = parts[1]
            relation = html.escape(parts[2])
            style = parts[3]
            width = parts[4]
            color = parts[5].upper()
            pts = " ".join(parts[6:])
            dash_attr = ' stroke-dasharray="10 6"' if style == "dashed" else ""
            stroke_body.append(
                f'<polyline data-boundary="{region_id}" data-relation="{relation}" fill="none" '
                f'stroke="{color}" stroke-width="{width}" stroke-linecap="round" '
                f'stroke-linejoin="round"{dash_attr} points="{pts}"/>'
            )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" '
        f'viewBox="0 0 {WIDTH} {HEIGHT}">\n'
        f'<defs><clipPath id="canvas"><rect width="{WIDTH}" height="{HEIGHT}"/></clipPath></defs>\n'
        f'<rect width="{WIDTH}" height="{HEIGHT}" fill="{BACKGROUND[theme]}"/>\n'
        f'<g clip-path="url(#canvas)">\n'
        + "\n".join(grid_body)
        + "\n"
        + "\n".join(fill_body)
        + "\n"
        + "\n".join(stroke_body)
        + "\n</g>\n</svg>\n"
    )


def pinned_in_tests():
    """Golden strings embedded in ui/implicit_renderer_tests.blood, keyed by stem."""
    text = (ROOT / "ui" / "implicit_renderer_tests.blood").read_text()
    found = {}
    pattern = re.compile(
        r'test "golden implicit and inequality view in (\S+) mode[^{]*\{[^{]*?'
        r'let golden = r##"(.*?)"##',
        re.S,
    )
    for theme, body in pattern.findall(text):
        found[f"implicit-renderer-{theme}"] = body
    return found


def main():
    check = "--check" in sys.argv[1:]
    failed = False
    pinned = pinned_in_tests()
    for theme in THEMES:
        stem = f"implicit-renderer-{theme}"
        commands = (GOLDENS / f"{stem}.txt").read_text()
        if check and pinned.get(stem) != commands:
            print(f"golden drift: ui/implicit_renderer_tests.blood does not pin {stem}.txt")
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
        print("implicit renderer goldens match the draw-command snapshots (light and dark, 128x128 circle, 18% overlapping fills, dashed < and solid >= boundaries)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
