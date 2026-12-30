#!/usr/bin/env python3
"""Copy the repository into an offline workspace without the UI package."""
import os
from pathlib import Path
import re
import shutil
import sys

root = Path(sys.argv[1]).resolve()
out = Path(sys.argv[2]).resolve()
stage = out / "engine-stage"

if stage == root or stage in root.parents:
    raise SystemExit("output directory would replace the repository with the engine stage")

if stage.exists():
    shutil.rmtree(stage)


def ignore(directory, names):
    skip = {n for n in names if n in (".git", ".blood", "__pycache__")}
    here = Path(directory)
    if here == root:
        skip.update({"build", "package.lock"})
    for n in names:
        if here / n == out:
            skip.add(n)
    return skip


shutil.copytree(root, stage, ignore=ignore, symlinks=True)
workspace = stage / "workspace.blood"
text = workspace.read_text(encoding="utf-8")
changed, count = re.subn(r'"ui"\s*,\s*', "", text)
if count != 1:
    raise SystemExit("workspace.blood must list the ui member exactly once")
workspace.write_text(changed, encoding="utf-8")
tools = root / "build" / "tools"
tools.mkdir(parents=True, exist_ok=True)
(stage / "build").mkdir()
os.symlink(tools, stage / "build" / "tools")
