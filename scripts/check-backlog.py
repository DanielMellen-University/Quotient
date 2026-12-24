"""Check that the scaffold keeps the original ordered Quotient ticket IDs."""

from pathlib import Path
import re
import sys


FIRST_BATCH_SIZE = 117
TICKET_LINE = re.compile(r"^- \*\*QT-(\d{3}):\*\* (\S.*)$", re.M)


def check(path: Path) -> int:
    entries = TICKET_LINE.findall(path.read_text(encoding="utf-8"))
    if len(entries) < FIRST_BATCH_SIZE:
        raise ValueError(f"backlog must contain at least {FIRST_BATCH_SIZE} titled tickets")
    for expected, (actual, _) in enumerate(entries, start=1):
        if int(actual) != expected:
            raise ValueError(f"expected QT-{expected:03}, found QT-{actual}")
    return len(entries)


def main() -> None:
    if len(sys.argv) > 2:
        raise SystemExit("usage: python3 scripts/check-backlog.py [BACKLOG.md]")
    default = Path(__file__).resolve().parents[1] / "BACKLOG.md"
    try:
        count = check(Path(sys.argv[1]) if len(sys.argv) == 2 else default)
    except (OSError, ValueError) as error:
        raise SystemExit(str(error)) from error
    print(f"Backlog: {count} titled tickets in ID order")


if __name__ == "__main__":
    main()
