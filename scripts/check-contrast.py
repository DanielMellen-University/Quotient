#!/usr/bin/env python3
"""WCAG 2.1 AA contrast audit for Quotient palettes (QT-107).

Reads the light and dark tokens from ui/design.blood, the high-contrast
light and dark overrides from ui/settings_drawer.blood, and the
accessible secondary text overrides from ui/a11y.blood. The light and
dark palettes are audited with those accessible overrides applied, then checks
every text, focus ring, and high-contrast border pair.

Normal text needs 4.5:1. Focus rings and UI borders need 3.0:1.
Exits non-zero on any violation, or when a palette cannot be read.
"""
import argparse
import re
import sys
from pathlib import Path

TOKENS = [
    "canvas", "surface", "raised", "ink", "muted", "subtle", "hairline",
    "accent", "accent_ink", "danger", "success", "warning",
]
BACKGROUNDS = ["canvas", "surface", "raised"]
TEXT = ["ink", "muted", "subtle", "accent", "danger", "success", "warning"]

TEXT_MIN = 4.5
UI_MIN = 3.0

COLOR = r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32"


def function_body(source, name):
    """Text of the function named by name up to the next top-level pub fn."""
    start = re.search(r"^pub fn " + re.escape(name) + r"\(", source, re.M)
    if not start:
        raise ValueError(f"function {name} not found")
    rest = source[start.end():]
    nxt = re.search(r"^pub fn ", rest, re.M)
    return rest[: nxt.start()] if nxt else rest


def struct_tokens(body):
    found = {}
    for token in TOKENS:
        m = re.search(r"^\s*" + token + r":\s*" + COLOR, body, re.M)
        if m:
            found[token] = int(m.group(1), 16)
    return found


def override_tokens(body):
    found = {}
    for token in TOKENS:
        m = re.search(r"^\s*t\." + token + r"\s*=\s*" + COLOR, body, re.M)
        if m:
            found[token] = int(m.group(1), 16)
    return found


def require_all(name, tokens):
    missing = [t for t in TOKENS if t not in tokens]
    if missing:
        raise ValueError(f"{name} palette is missing tokens: {', '.join(missing)}")
    return tokens


def load_palettes(root):
    design = (root / "ui" / "design.blood").read_text()
    settings = (root / "ui" / "settings_drawer.blood").read_text()
    a11y_path = root / "ui" / "a11y.blood"
    a11y = a11y_path.read_text() if a11y_path.exists() else ""

    light = require_all("light", struct_tokens(function_body(design, "light")))
    dark = require_all("dark", struct_tokens(function_body(design, "dark")))
    hc_light = dict(light)
    hc_light.update(override_tokens(function_body(settings, "high_contrast_light")))
    hc_dark = dict(dark)
    hc_dark.update(override_tokens(function_body(settings, "high_contrast_dark")))
    require_all("high-contrast light", hc_light)
    require_all("high-contrast dark", hc_dark)

    base = {"light": light, "dark": dark}
    palettes = {}
    for name, fn in (("light", "accessible_light"), ("dark", "accessible_dark")):
        merged = dict(base[name])
        if a11y:
            merged.update(override_tokens(function_body(a11y, fn)))
        palettes[name] = merged
    palettes["high-contrast light"] = hc_light
    palettes["high-contrast dark"] = hc_dark
    return palettes, base


def channel(byte):
    c = byte / 255.0
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def luminance(rgb):
    r = channel((rgb >> 16) & 0xFF)
    g = channel((rgb >> 8) & 0xFF)
    b = channel(rgb & 0xFF)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast_ratio(a, b):
    la, lb = luminance(a), luminance(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def pairs_for(name, palette):
    """(foreground, background, minimum, kind) checks for one palette."""
    pairs = []
    for fg in TEXT:
        for bg in BACKGROUNDS:
            pairs.append((fg, bg, TEXT_MIN, "text"))
    pairs.append(("accent_ink", "accent", TEXT_MIN, "text"))
    for bg in BACKGROUNDS:
        pairs.append(("accent", bg, UI_MIN, "focus ring"))
    if name.startswith("high-contrast"):
        for bg in BACKGROUNDS:
            pairs.append(("hairline", bg, UI_MIN, "border"))
    return pairs


def audit(palettes):
    rows = []
    for name, palette in palettes.items():
        for fg, bg, minimum, kind in pairs_for(name, palette):
            ratio = contrast_ratio(palette[fg], palette[bg])
            rows.append({
                "palette": name,
                "fg": fg,
                "bg": bg,
                "fg_hex": palette[fg],
                "bg_hex": palette[bg],
                "ratio": ratio,
                "minimum": minimum,
                "kind": kind,
                "pass": ratio + 1e-9 >= minimum,
            })
    return rows


def hex_of(value):
    return f"#{value:06X}"


def main(argv=None):
    parser = argparse.ArgumentParser(description="WCAG 2.1 AA contrast audit")
    parser.add_argument("--root", default=None, help="repository root")
    args = parser.parse_args(argv)
    root = Path(args.root) if args.root else Path(__file__).resolve().parent.parent
    try:
        palettes, base = load_palettes(root)
    except (OSError, ValueError) as err:
        print(f"contrast audit: {err}", file=sys.stderr)
        return 2

    rows = audit(palettes)
    print(f"{'palette':<20} {'foreground':<20} {'background':<20} {'kind':<10} {'ratio':>7} {'min':>5}  result")
    for row in rows:
        result = "pass" if row["pass"] else "FAIL"
        fg = row["fg"] + " " + hex_of(row["fg_hex"])
        bg = row["bg"] + " " + hex_of(row["bg_hex"])
        print(
            f"{row['palette']:<20} {fg:<20} {bg:<20} {row['kind']:<10} "
            f"{row['ratio']:>6.2f}:1 {row['minimum']:>4.1f}  {result}"
        )

    # The unmodified QT-010 subtle token is reported for reference. It is
    # replaced by the accessible secondary text token in the audited palette.
    for name in ("light", "dark"):
        if base[name]["subtle"] != palettes[name]["subtle"]:
            ratios = ", ".join(
                f"{bg} {contrast_ratio(base[name]['subtle'], base[name][bg]):.2f}:1" for bg in BACKGROUNDS
            )
            print(
                f"note: default {name} subtle {hex_of(base[name]['subtle'])} ({ratios}) is replaced by "
                f"accessible subtle {hex_of(palettes[name]['subtle'])}"
            )

    failures = [r for r in rows if not r["pass"]]
    print()
    for name in palettes:
        group = [r for r in rows if r["palette"] == name]
        worst = min(group, key=lambda r: r["ratio"] / r["minimum"])
        print(
            f"{name}: {len(group)} pairs, lowest margin {worst['fg']} on {worst['bg']} "
            f"{worst['ratio']:.2f}:1 (min {worst['minimum']:.1f})"
        )
    print(f"contrast audit: {len(rows)} pairs across {len(palettes)} palettes, {len(failures)} violations")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
