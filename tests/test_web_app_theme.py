#!/usr/bin/env python3
"""WCAG AA contrast checks for the web app light and dark themes."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CSS = (ROOT / "ui/web/app/app.css").read_text()
GRAPH = (ROOT / "ui/web/app/graph.js").read_text()


def rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def lum(c):
    f = lambda v: v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = map(f, c)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def ratio(a, b):
    x, y = sorted((lum(a), lum(b)), reverse=True)
    return (x + 0.05) / (y + 0.05)


def tokens(theme):
    body = re.search(r'\[data-theme="%s"\] \{(.*?)\}' % theme, CSS, re.S).group(1)
    out = {}
    for name, value in re.findall(r"--([\w-]+):\s*([^;]+);", body):
        value = value.strip()
        if value.startswith("#"):
            out[name] = rgb(value)
        elif value.startswith("rgba"):
            r, g, b, a = (float(v) for v in value[5:-1].split(","))
            out[name] = ((r / 255, g / 255, b / 255), a)
    return out


def over(soft, base):
    c, a = soft
    return tuple(c[i] * a + base[i] * (1 - a) for i in range(3))


def pairs(t):
    yield "ink on bg", t["ink"], t["bg"]
    yield "ink on surface", t["ink"], t["surface"]
    yield "ink on raised", t["ink"], t["raised"]
    yield "ink on hover", t["ink"], t["hover"]
    yield "muted on bg", t["muted"], t["bg"]
    yield "muted on surface", t["muted"], t["surface"]
    yield "muted on raised", t["muted"], t["raised"]
    yield "accent ink on accent", t["accent-ink"], t["accent"]
    yield "accent on surface", t["accent"], t["surface"]
    yield "accent on accent soft", t["accent"], over(t["accent-soft"], t["surface"])
    yield "danger on surface", t["danger"], t["surface"]
    yield "danger on danger soft", t["danger"], over(t["danger-soft"], t["bg"])
    yield "success on success soft", t["success"], over(t["success-soft"], t["surface"])


def main():
    count = 0
    for theme in ("dark", "light"):
        for name, fg, bg in pairs(tokens(theme)):
            r = ratio(fg, bg)
            assert r >= 4.5, f"{theme} {name}: {r:.2f}"
            count += 1
        block = re.search(theme + r": \{(.*?)\}", GRAPH, re.S).group(1)
        g = {k: rgb(v) for k, v in re.findall(r"(\w+): '(#[0-9a-f]{6})'", block)}
        for name, fg, bg in (("axis label", g["label"], g["bg"]), ("callout", g["pillText"], g["pill"])):
            r = ratio(fg, bg)
            assert r >= 4.5, f"{theme} {name}: {r:.2f}"
            count += 1
    print(f"web app theme contrast ok: {count} pairs")


if __name__ == "__main__":
    main()
