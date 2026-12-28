"""Check the complete, ordered Quotient backlog mirror."""

from pathlib import Path
import re
import sys


MIRROR_SIZE = 205
TICKET_PREFIX = "- **QT-"
TICKET_LINE = re.compile(r"- \*\*QT-([0-9]{3}):\*\* (\S.*)")


def check(path: Path) -> int:
    entries = []
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if not line.startswith(TICKET_PREFIX):
            continue
        match = TICKET_LINE.fullmatch(line)
        if match is None:
            raise ValueError(f"line {number}: expected a titled ticket in the form QT-NNN")
        entries.append(match.group(1))
    if len(entries) < MIRROR_SIZE:
        raise ValueError(f"backlog must contain at least {MIRROR_SIZE} titled tickets")
    for expected, actual in enumerate(entries, start=1):
        if int(actual) != expected:
            raise ValueError(f"expected QT-{expected:03}, found QT-{actual}")
    if len(entries) > MIRROR_SIZE:
        raise ValueError(f"backlog must contain exactly {MIRROR_SIZE} titled tickets")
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
