"""Exercise the built Linux engine through its exported C ABI."""

import ctypes
import sys
from pathlib import Path


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: python3 scripts/check-native.py LIBQUOTIENT.SO")
    engine = ctypes.CDLL(str(Path(sys.argv[1]).resolve(strict=True)))
    length = engine.quotient_engine_version_length
    length.argtypes = []
    length.restype = ctypes.c_uint32
    byte = engine.quotient_engine_version_byte
    byte.argtypes = [ctypes.c_uint32]
    byte.restype = ctypes.c_uint32

    expected = b"0.1.0-dev"
    reported_length = length()
    if reported_length != len(expected):
        raise SystemExit(f"unexpected native version length: {reported_length}")
    reported = bytes(byte(index) for index in range(reported_length))
    if reported != expected:
        raise SystemExit(f"unexpected native version: {reported!r}")
    if byte(reported_length) != 256 or byte(0xFFFFFFFF) != 256:
        raise SystemExit("native version accessor did not reject out-of-range offsets")
    print(f"Native engine smoke: {reported.decode('ascii')}")


if __name__ == "__main__":
    main()
