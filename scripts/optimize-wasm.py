#!/usr/bin/env python3
"""Optimize release WASM modules with a pinned Binaryen release."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]
VERSION = "120"
SHA256 = "41f4b7c4551381b6d87e872ed8bc9a20da8450f0a36a90eeca9fed71dce40ed3"
URL = (
    "https://github.com/WebAssembly/binaryen/releases/download/"
    f"version_{VERSION}/binaryen-version_{VERSION}-node.tar.gz"
)
CACHE = ROOT / "build" / "tools" / f"binaryen-{VERSION}"
SCRIPT = CACHE / "wasm-opt.js"


def install():
    if SCRIPT.is_file() and (CACHE / "wasm-opt.wasm").is_file():
        return
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="binaryen-", dir=CACHE.parent) as tmp:
        tmp = Path(tmp)
        archive = tmp / "binaryen.tar.gz"
        subprocess.run([
            "curl", "-q", "--proto", "=https", "--tlsv1.2", "--fail",
            "--silent", "--show-error", "--location", "--max-redirs", "5",
            "--connect-timeout", "20", "--max-time", "240", "--retry", "2",
            "--output", str(archive), URL,
        ], check=True)
        if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA256:
            raise SystemExit("Binaryen archive checksum mismatch")
        extracted = tmp / "extracted"
        extracted.mkdir()
        with tarfile.open(archive, "r:gz") as tar:
            for name in ("wasm-opt.js", "wasm-opt.wasm"):
                member = tar.extractfile(f"binaryen-version_{VERSION}/{name}")
                if member is None:
                    raise SystemExit(f"Binaryen archive is missing {name}")
                with member, (extracted / name).open("wb") as dest:
                    shutil.copyfileobj(member, dest)
        try:
            extracted.rename(CACHE)
        except OSError:
            if not (SCRIPT.is_file() and (CACHE / "wasm-opt.wasm").is_file()):
                raise


def optimize(path):
    path = Path(path).resolve()
    with tempfile.TemporaryDirectory(prefix="quotient-wasm-", dir=path.parent) as tmp:
        output = Path(tmp) / path.name
        subprocess.run([
            "node", str(SCRIPT), str(path), "--all-features", "-Os",
            "--converge", "-o", str(output),
        ], check=True)
        if output.stat().st_size < path.stat().st_size:
            shutil.copymode(path, output)
            os.replace(output, path)


def main():
    args = sys.argv[1:]
    if not args:
        raise SystemExit("usage: optimize-wasm.py --fetch | MODULE.wasm [...]")
    if args == ["--fetch"]:
        install()
        return
    if not SCRIPT.is_file() or not (CACHE / "wasm-opt.wasm").is_file():
        if os.environ.get("BLOOD_OFFLINE") == "1":
            raise SystemExit("Binaryen is not installed; run python3 scripts/optimize-wasm.py --fetch")
        install()
    for arg in args:
        optimize(arg)


if __name__ == "__main__":
    main()
