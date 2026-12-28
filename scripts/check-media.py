#!/usr/bin/env python3
"""Check the demo media under docs/media.

Each required file must exist, be a valid PNG or GIF, have non-zero
dimensions, and stay under 3 MB. Each GIF must hold more than one frame
and loop forever (NETSCAPE loop count 0).
"""
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MEDIA = ROOT / "docs" / "media"
MAX_BYTES = 3 * 1024 * 1024

PNGS = [
    "quotient-solve-light.png",
    "quotient-solve-dark.png",
    "quotient-graph-light.png",
    "quotient-graph-dark.png",
]
GIFS = [
    "demo-solve-to-graph.gif",
    "demo-slider-implicit-derivative.gif",
]


def png_size(data):
    if data[:8] != b"\x89PNG\r\n\x1a\n" or data[12:16] != b"IHDR":
        raise ValueError("not a PNG")
    width, height = struct.unpack(">II", data[16:24])
    if b"IEND" not in data[-16:]:
        raise ValueError("PNG is truncated")
    return width, height


def gif_info(data):
    if data[:6] not in (b"GIF87a", b"GIF89a"):
        raise ValueError("not a GIF")
    width, height = struct.unpack("<HH", data[6:10])
    frames = data.count(b"\x2c")  # refined below
    frames = 0
    loop = None
    i = 13
    flags = data[10]
    if flags & 0x80:
        i += 3 * (2 << (flags & 7))

    def skip_blocks(j):
        while True:
            n = data[j]
            j += 1
            if n == 0:
                return j
            j += n

    while i < len(data):
        b = data[i]
        if b == 0x3B:
            break
        if b == 0x21:
            label = data[i + 1]
            if label == 0xFF and data[i + 3:i + 14] == b"NETSCAPE2.0":
                j = i + 14
                if data[j] >= 3 and data[j + 1] == 1:
                    loop = struct.unpack("<H", data[j + 2:j + 4])[0]
            i = skip_blocks(i + 2)
        elif b == 0x2C:
            frames += 1
            lflags = data[i + 9]
            i += 10
            if lflags & 0x80:
                i += 3 * (2 << (lflags & 7))
            i += 1  # LZW minimum code size
            i = skip_blocks(i)
        else:
            raise ValueError(f"unexpected GIF block 0x{b:02x}")
    return width, height, frames, loop


def main():
    errors = []
    for name in PNGS + GIFS:
        path = MEDIA / name
        if not path.is_file():
            errors.append(f"{name}: missing")
            continue
        data = path.read_bytes()
        if len(data) >= MAX_BYTES:
            errors.append(f"{name}: {len(data)} bytes, limit is {MAX_BYTES}")
        try:
            if name in PNGS:
                w, h = png_size(data)
                extra = ""
            else:
                w, h, frames, loop = gif_info(data)
                extra = f", {frames} frames, loop={loop}"
                if frames < 2:
                    errors.append(f"{name}: only {frames} frame(s)")
                if loop != 0:
                    errors.append(f"{name}: loop is {loop}, expected 0")
        except (ValueError, IndexError, struct.error) as err:
            errors.append(f"{name}: {err}")
            continue
        if w == 0 or h == 0:
            errors.append(f"{name}: zero dimension {w}x{h}")
        print(f"docs/media/{name}: {w}x{h}, {len(data)} bytes{extra}")
    if errors:
        for e in errors:
            print("media check failed:", e, file=sys.stderr)
        return 1
    print("demo media ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
