#!/usr/bin/env python3
"""Check graph PNG/SVG export goldens (QT-096).

ui/goldens/graph-export-<variant>.svg is the standalone SVG that
quotient_ui.graph_export.export_svg writes for the reference scene, and
ui/graph_export_tests.blood pins the same text. This script checks that the
pinned strings match the files, that each file is well-formed standalone XML
with the canvas viewBox, and that it holds crisp axes, gridlines, labeled
ticks, smooth <path> curves, implicit and inequality overlays, and the legend
when the variant asks for one.
"""
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
SVG_NS = "http://www.w3.org/2000/svg"
XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
# stem -> (theme, background, legend)
VARIANTS = {
    "graph-export-light": ("light", "solid", True),
    "graph-export-dark": ("dark", "solid", True),
    "graph-export-light-transparent": ("light", "transparent", False),
}
CURVE_KINDS = {"explicit", "parametric", "polar"}


def tag(el):
    return el.tag.split("}", 1)[-1]


def verify_svg(text, theme, background, legend):
    if not text.startswith(XML_DECL):
        raise AssertionError("missing standalone XML declaration")
    if not text.endswith("</svg>\n"):
        raise AssertionError("SVG does not end with </svg>")
    root = ET.fromstring(text)
    if root.tag != f"{{{SVG_NS}}}svg":
        raise AssertionError(f"root element is {root.tag}")
    if root.get("viewBox") != "0 0 800.00 600.00":
        raise AssertionError(f"unexpected viewBox {root.get('viewBox')}")
    if root.get("width") != "800.00" or root.get("height") != "600.00":
        raise AssertionError("width/height do not match the canvas")
    if root.get("data-theme") != theme or root.get("data-background") != background:
        raise AssertionError("theme or background attribute mismatch")

    elements = list(root.iter())
    backgrounds = [e for e in elements if tag(e) == "rect" and e.get("id") == "background"]
    if background == "solid" and len(backgrounds) != 1:
        raise AssertionError("solid export needs exactly one background rect")
    if background == "transparent" and backgrounds:
        raise AssertionError("transparent export must not paint a background")

    def by_class(name):
        return [e for e in elements if name in (e.get("class") or "").split()]

    axes = by_class("axis")
    if len(axes) != 2:
        raise AssertionError(f"expected 2 axes, got {len(axes)}")
    for a in axes:
        if a.get("shape-rendering") != "crispEdges":
            raise AssertionError("axes must be crisp")
    grid = by_class("grid")
    if len(grid) < 10 or not all(g.get("shape-rendering") == "crispEdges" for g in grid):
        raise AssertionError(f"expected crisp gridlines, got {len(grid)}")
    ticks = by_class("tick")
    labels = {(t.text or "").strip() for t in ticks}
    if len(ticks) < 8 or "0" not in labels or "-4" not in labels:
        raise AssertionError(f"expected labeled ticks, got {sorted(labels)}")

    paths = [e for e in elements if tag(e) == "path"]
    curves = [p for p in paths if p.get("class") == "curve"]
    kinds = {p.get("data-kind") for p in curves}
    if not CURVE_KINDS <= kinds:
        raise AssertionError(f"missing curve kinds: {sorted(CURVE_KINDS - kinds)}")
    smooth = [p for p in curves if p.get("data-style") == "solid"]
    if not smooth or not all("C" in (p.get("d") or "") for p in smooth):
        raise AssertionError("solid curves must be smooth cubic <path> curves")
    for p in paths:
        d = p.get("d") or ""
        if not d.startswith("M") or re.search(r"[^MmLlCcZz0-9.,\- ]", d):
            raise AssertionError(f"bad path data: {d[:40]}")
    if not any(p.get("class") == "implicit" for p in paths):
        raise AssertionError("missing implicit curve path")
    if len([p for p in paths if p.get("class") == "inequality"]) < 2:
        raise AssertionError("missing inequality boundary paths")
    fills = by_class("ineq-fill")
    if len(fills) < 2 or not all(f.get("fill-opacity") == "0.18" for f in fills):
        raise AssertionError("missing 18% inequality fills")

    legends = [e for e in elements if tag(e) == "g" and e.get("id") == "legend"]
    if legend:
        if len(legends) != 1:
            raise AssertionError("expected one legend")
        entries = [e for e in legends[0] if e.get("class") == "legend-label"]
        if len(entries) != 7:
            raise AssertionError(f"expected 7 legend entries, got {len(entries)}")
    elif legends:
        raise AssertionError("legend present although the variant has none")


def pinned_in_tests():
    """Golden SVG strings embedded in ui/graph_export_tests.blood, keyed by stem."""
    text = (ROOT / "ui" / "graph_export_tests.blood").read_text()
    found = {}
    pattern = re.compile(
        r'test "golden graph export SVG in (\S+(?: \S+)?) mode[^{]*\{[^{]*?'
        r'let golden = r##"(.*?)"##',
        re.S,
    )
    for label, body in pattern.findall(text):
        found["graph-export-" + label.replace(" ", "-")] = body
    return found


def main():
    check = "--check" in sys.argv[1:]
    failed = False
    pinned = pinned_in_tests()
    for stem, (theme, background, legend) in VARIANTS.items():
        path = GOLDENS / f"{stem}.svg"
        if not path.exists():
            print(f"missing golden: {path.relative_to(ROOT)}")
            failed = True
            continue
        text = path.read_text()
        if check and pinned.get(stem) != text:
            print(f"golden drift: ui/graph_export_tests.blood does not pin {stem}.svg")
            failed = True
        try:
            verify_svg(text, theme, background, legend)
        except (AssertionError, ET.ParseError) as err:
            print(f"golden invalid: {path.relative_to(ROOT)}: {err}")
            failed = True
    if failed:
        return 1
    if check:
        print("graph export goldens match the pinned SVG (light, dark, light transparent; standalone XML, viewBox, axes, gridlines, ticks, smooth paths, overlays, legend)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
