#!/usr/bin/env python3
"""Run UI checks while the CI workflow has no UI step of its own."""
from pathlib import Path
import os
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
UI_COMMAND = re.compile(
    r"^[ \t]*(?:-[ \t]+)?(?:run:[ \t]+)?(?:bash[ \t]+)?"
    r"(?:\./)?scripts/check-ui\.sh(?:[ \t]+.*)?$"
)


def workflow_runs_ui(root: Path = ROOT) -> bool:
    workflow = root / ".github" / "workflows" / "ci.yml"
    return any(
        UI_COMMAND.match(line)
        for line in workflow.read_text(encoding="utf-8").splitlines()
    )


def main() -> int:
    if workflow_runs_ui():
        return 0
    temp = os.environ.get("RUNNER_TEMP")
    if not temp:
        print("RUNNER_TEMP is required for CI UI checks", file=sys.stderr)
        return 2
    # Reuse the engine and core modules built by the preceding engine check.
    out = Path(temp) / "quotient-engine" / "ui"
    env = os.environ.copy()
    env.pop("BLOOD_OFFLINE", None)
    env.pop("QUOTIENT_ENGINE_STAGE", None)
    print("::group::Run UI checks", flush=True)
    result = subprocess.run(
        ["bash", str(ROOT / "scripts" / "check-ui.sh"), str(out)],
        cwd=ROOT, env=env, check=False,
    )
    print("::endgroup::", flush=True)
    return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())
