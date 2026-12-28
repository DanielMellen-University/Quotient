#!/usr/bin/env python3
"""Build the QT-113 demo media under docs/media.

Screenshots come from the live ui.web app captured by
scripts/capture-media.mjs (frames in build/media-frames). The feature
demos that the browser shell does not mount yet (step viewer,
Solve-to-Graph pinned roots, Taylor slider, implicit curves, derivative
overlay) come from the pinned Blood UI draw-command goldens under
ui/goldens, rasterized by headless Chrome so polylines stay crisp.

The Taylor slider frames for orders 1..9 are real scene snapshots from
quotient_ui.taylor_slider.scene_snapshot, dumped by a temporary test that
is removed again afterwards, and painted by scripts/taylor_slider_golden.py.

Usage:
  bash scripts/build-ui-web.sh
  node scripts/capture-media.mjs
  python3 scripts/build-media.py
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
FRAMES = ROOT / "build" / "media-frames"
GOLDENS = ROOT / "ui" / "goldens"
MEDIA = ROOT / "docs" / "media"
WORK = ROOT / "build" / "media-work"

GIF_W, GIF_H = 960, 654
TAYLOR_ORDERS = range(1, 10)

DUMP_TEST = """namespace quotient_ui.zz_media_dump_tests

fn dump(name: str, snap: str) -> bool needs { std.sys.Fs } {
    try { std.sys.write_text(name, snap)? ; true } catch { _ => false }
}

test "dump taylor frames" {
    provide { std.sys.Host } {
        let view = quotient_ui.taylor_slider.golden_view()
        for n in 1i64..10i64 {
            let s = quotient_ui.taylor_slider.golden_state(true)
            quotient_ui.taylor_slider.slide_order(mut s, n)
            let snap = quotient_ui.taylor_slider.scene_snapshot(s, view, Map.new<str, f64>(), .Rad, true)
            let name = "WORK_DIR/taylor-dark-"
            name.push_i64(n)
            name.push(".txt")
            let _ = dump(name, snap)
        }
    }
    assert true
}
"""


def chrome_bin():
    for c in (os.environ.get("CHROME_BIN"), "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"):
        if c and Path(c).exists():
            return c
    raise SystemExit("no Chrome or Chromium binary found")


def svg_size(path):
    head = path.read_text()[:400]
    m = re.search(r'width="([0-9.]+)"\s+height="([0-9.]+)"', head)
    return int(float(m.group(1))), int(float(m.group(2)))


def rasterize(svg, png, scale=2):
    w, h = svg_size(svg)
    subprocess.run(
        [chrome_bin(), "--headless=new", "--no-sandbox", "--hide-scrollbars",
         f"--window-size={w},{h}", f"--force-device-scale-factor={scale}",
         f"--screenshot={png}", svg.resolve().as_uri()],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=90,
    )
    return Image.open(png).convert("RGB")


def dump_taylor_frames():
    test_file = ROOT / "ui" / "zz_media_dump_tests.blood"
    package = ROOT / "ui" / "package.blood"
    original = package.read_text()
    test_file.write_text(DUMP_TEST.replace("WORK_DIR", str(WORK)))
    try:
        if "test_caps" not in original:
            package.write_text(original.replace("    caps: []\n", "    caps: []\n    test_caps: [.Fs]\n", 1))
        env = dict(os.environ)
        env.setdefault("BLOOD_CC", str(ROOT / "scripts" / "clang-ui.py"))
        env["BLOOD_TOOLCHAIN_AUTO"] = "0"
        env["BLOOD_NO_VERDICT_CACHE"] = "1"
        subprocess.run(["blood", "test", "--engine", "native", "ui/zz_media_dump_tests.blood"],
                       cwd=ROOT, env=env, check=True, stdout=subprocess.DEVNULL)
    finally:
        package.write_text(original)
        test_file.unlink(missing_ok=True)
    sys.path.insert(0, str(ROOT / "scripts"))
    import taylor_slider_golden
    taylor_slider_golden.verify_commands = lambda commands, theme: None
    frames = []
    for n in TAYLOR_ORDERS:
        commands = (WORK / f"taylor-dark-{n}.txt").read_text()
        svg = WORK / f"taylor-dark-{n}.svg"
        svg.write_text(taylor_slider_golden.render(commands, "dark"))
        frames.append(rasterize(svg, WORK / f"taylor-dark-{n}.png"))
    # Order 5 must match the committed golden rendering.
    if (WORK / "taylor-dark-5.txt").read_text() != (GOLDENS / "taylor-slider-dark.txt").read_text():
        raise SystemExit("taylor order 5 snapshot drifted from ui/goldens/taylor-slider-dark.txt")
    return frames


def fit(img, w, h, bg):
    """Scale img to fit w x h and center it on a w x h canvas."""
    scale = min(w / img.width, h / img.height)
    size = (max(1, round(img.width * scale)), max(1, round(img.height * scale)))
    resized = img.resize(size, Image.LANCZOS)
    canvas = Image.new("RGB", (w, h), bg)
    canvas.paste(resized, ((w - size[0]) // 2, (h - size[1]) // 2))
    return canvas


def scroll_window(img, w, h, t, bg):
    """Scale img to width w and show a vertical window at fraction t."""
    scale = w / img.width
    resized = img.resize((w, round(img.height * scale)), Image.LANCZOS)
    if resized.height <= h:
        return fit(img, w, h, bg)
    top = round((resized.height - h) * t)
    return resized.crop((0, top, w, top + h))


def hold(frame, n):
    return [frame] * n


def save_gif(frames, durations, path):
    """Encode with ffmpeg's two-pass palette (full stats, no dither) so
    accent colors such as the red Solve button survive quantization."""
    tmp = Path(tempfile.mkdtemp(prefix="gif-", dir=WORK))
    lines = []
    for i, (frame, ms) in enumerate(zip(frames, durations)):
        name = tmp / f"f{i:04d}.png"
        frame.save(name)
        lines.append(f"file '{name}'")
        lines.append(f"duration {ms / 1000:.3f}")
    lines.append(f"file '{tmp / f'f{len(frames) - 1:04d}.png'}'")
    concat = tmp / "frames.txt"
    concat.write_text("\n".join(lines) + "\n")
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(concat),
         "-vf", "split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle",
         "-loop", "0", "-fps_mode", "vfr", str(path)],
        check=True,
    )
    shutil.rmtree(tmp)


def save_png(img, path):
    img.save(path, optimize=True)


def build_screenshots():
    # Solve tab: live ui.web capture, which draws crisp text and controls.
    for name in ("solve-dark", "solve-light"):
        img = Image.open(FRAMES / f"live-{name}.png").convert("RGB")
        save_png(img, MEDIA / f"quotient-{name}.png")
    # Graph tab: headless Chrome has no WebGPU adapter, so the live canvas
    # falls back to Canvas 2D and draws curves as unantialiased blocks. The
    # graph-to-solve golden is the same UI painted from Blood draw commands
    # as SVG, which Chrome rasterizes with smooth curves.
    for theme in ("light", "dark"):
        img = rasterize(GOLDENS / f"graph-to-solve-{theme}.svg", WORK / f"graph-to-solve-{theme}.png")
        save_png(img, MEDIA / f"quotient-graph-{theme}.png")


def camera(img, zoom, cx, cy):
    """Crop img around (cx, cy) in source pixels at the given zoom and
    scale the crop to the GIF frame. zoom 1 shows the whole image."""
    cw = img.width / zoom
    ch = cw * GIF_H / GIF_W
    if ch > img.height:
        ch = img.height / zoom
        cw = ch * GIF_W / GIF_H
    left = min(max(cx - cw / 2, 0), img.width - cw)
    top = min(max(cy - ch / 2, 0), img.height - ch)
    crop = img.crop((round(left), round(top), round(left + cw), round(top + ch)))
    return crop.resize((GIF_W, GIF_H), Image.LANCZOS)


def build_solve_gif(steps_img, roots_img):
    bg = (17, 18, 20)
    solve = fit(Image.open(FRAMES / "live-solve-dark.png").convert("RGB"), GIF_W, GIF_H, bg)
    frames, durations = [], []

    def add(items, ms):
        for f in items:
            frames.append(f)
            durations.append(ms)

    add(hold(solve, 1), 1500)
    top = scroll_window(steps_img, GIF_W, GIF_H, 0.0, bg)
    add([top], 1000)
    scroll_steps = 8
    for i in range(1, scroll_steps + 1):
        add([scroll_window(steps_img, GIF_W, GIF_H, i / scroll_steps, bg)], 140)
    add([scroll_window(steps_img, GIF_W, GIF_H, 1.0, bg)], 1000)
    # Roots sit near the middle of the pinned-roots view.
    cx, cy = roots_img.width * 0.50, roots_img.height * 0.52
    roots = fit(roots_img, GIF_W, GIF_H, bg)
    add([roots], 1800)
    for z in (1.25, 1.5, 1.8, 2.1):
        add([camera(roots_img, z, cx, cy)], 260)
    add([camera(roots_img, 2.1, cx, cy)], 900)
    # Pan right, then back, while zoomed in.
    for dx in (60, 120, 180):
        add([camera(roots_img, 2.1, cx + dx, cy)], 260)
    add([camera(roots_img, 2.1, cx + 180, cy)], 700)
    for dx in (120, 60, 0):
        add([camera(roots_img, 2.1, cx + dx, cy)], 260)
    for z in (1.8, 1.5, 1.25):
        add([camera(roots_img, z, cx, cy)], 260)
    add([roots], 1200)
    save_gif(frames, durations, MEDIA / "demo-solve-to-graph.gif")


def build_slider_gif(taylor, implicit, derivative):
    bg = (17, 18, 20)
    frames, durations = [], []

    def add(items, ms):
        for f in items:
            frames.append(f)
            durations.append(ms)

    tframes = [fit(t, GIF_W, GIF_H, bg) for t in taylor]
    add(hold(tframes[0], 1), 1000)
    for f in tframes[1:]:
        add([f], 420)
    add(hold(tframes[-1], 1), 1200)
    for f in reversed(tframes[:-1]):
        add([f], 260)
    add(hold(tframes[0], 1), 500)
    imp = fit(implicit, GIF_W, GIF_H, bg)
    add(hold(imp, 1), 2000)
    der = fit(derivative, GIF_W, GIF_H, bg)
    add(hold(der, 1), 2400)
    save_gif(frames, durations, MEDIA / "demo-slider-implicit-derivative.gif")


def main():
    MEDIA.mkdir(parents=True, exist_ok=True)
    if WORK.exists():
        shutil.rmtree(WORK)
    WORK.mkdir(parents=True)
    build_screenshots()
    steps = rasterize(GOLDENS / "step-viewer-dark.svg", WORK / "step-viewer-dark.png")
    roots = rasterize(GOLDENS / "solve-to-graph-dark.svg", WORK / "solve-to-graph-dark.png")
    implicit = rasterize(GOLDENS / "implicit-renderer-dark.svg", WORK / "implicit-renderer-dark.png")
    derivative = rasterize(GOLDENS / "split-screen-dark.svg", WORK / "split-screen-dark.png")
    taylor = dump_taylor_frames()
    build_solve_gif(steps, roots)
    build_slider_gif(taylor, implicit, derivative)
    for p in sorted(MEDIA.glob("quotient-*.png")) + sorted(MEDIA.glob("demo-*.gif")):
        with Image.open(p) as im:
            print(f"{p.relative_to(ROOT)} {im.width}x{im.height} {p.stat().st_size} bytes")


if __name__ == "__main__":
    main()
