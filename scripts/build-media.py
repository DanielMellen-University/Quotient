#!/usr/bin/env python3
"""Build the demo media under docs/media from live web app captures.

Usage:
  bash scripts/build-ui-web.sh
  node scripts/capture-media.mjs
  python3 scripts/build-media.py [FRAMES_DIR]
"""
import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
MEDIA = ROOT / "docs" / "media"
GIF_W, GIF_H = 960, 600


def build_gif(frames_dir, frames, out):
    images = []
    for f in frames:
        with Image.open(frames_dir / f["file"]) as im:
            images.append(im.convert("RGB").resize((GIF_W, GIF_H), Image.LANCZOS))
    # One shared palette keeps colors steady from frame to frame. Every
    # frame feeds it so a curve that appears late keeps its color.
    cols = 4
    rows = (len(images) + cols - 1) // cols
    sample = Image.new("RGB", (GIF_W // 2 * cols, GIF_H // 2 * rows))
    for i, im in enumerate(images):
        sample.paste(im.resize((GIF_W // 2, GIF_H // 2), Image.NEAREST), ((i % cols) * GIF_W // 2, (i // cols) * GIF_H // 2))
    palette = sample.quantize(colors=255, method=Image.Quantize.MAXCOVERAGE)
    quantized = [im.quantize(palette=palette, dither=Image.Dither.NONE) for im in images]
    quantized[0].save(out, save_all=True, append_images=quantized[1:],
                      duration=[f["ms"] for f in frames], loop=0, optimize=True, disposal=1)


def main():
    frames_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "build" / "media-frames"
    MEDIA.mkdir(parents=True, exist_ok=True)
    for view in ("solve", "graph"):
        for theme in ("light", "dark"):
            with Image.open(frames_dir / f"live-{view}-{theme}.png") as im:
                im.convert("RGB").save(MEDIA / f"quotient-{view}-{theme}.png", optimize=True)
    sequences = json.loads((frames_dir / "frames.json").read_text())
    for name, frames in sequences.items():
        build_gif(frames_dir, frames, MEDIA / f"{name}.gif")
    for p in sorted(MEDIA.glob("quotient-*.png")) + sorted(MEDIA.glob("demo-*.gif")):
        with Image.open(p) as im:
            print(f"{p.relative_to(ROOT)} {im.width}x{im.height} {p.stat().st_size} bytes")


if __name__ == "__main__":
    main()
