"""Bounded checks for the Quotient design and decision records."""

import argparse
from pathlib import Path
import re
import sys


DEFAULT_ROOT = Path(__file__).resolve().parents[1]
DESIGN = Path("docs/DESIGN.md")
DECISION = Path("docs/adr/0001-blood-ui-and-flutter-fallback.md")
MAX_BYTES = 128 * 1024
MAX_LINE = 4096
FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")
ATX = re.compile(r"^ {0,3}(#{1,6})(?:[ \t]+(.*)|$)")


class DesignError(ValueError):
    """A document does not meet the scaffold's sanity rules."""


def read_document(root, relative):
    # Resolve before opening so links cannot select a file outside the checkout.
    path = (root / relative).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise DesignError(f"{relative}: expected a regular file inside the repository")
    with path.open("rb") as file:
        data = file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise DesignError(f"{relative}: exceeds {MAX_BYTES} byte limit")
    return data.decode("utf-8")


def prose_lines(data, relative):
    """Yield numbered prose lines, excluding fenced code and Mermaid blocks."""
    active = None
    for number, line in enumerate(data.splitlines(), 1):
        if len(line) > MAX_LINE:
            raise DesignError(f"{relative}:{number}: exceeds {MAX_LINE} character line limit")
        fence = FENCE.fullmatch(line)
        if active:
            if fence and fence[1][0] == active[0] and len(fence[1]) >= active[1] and not fence[2].strip():
                active = None
            continue
        if fence:
            active = (fence[1][0], len(fence[1]), number)
            continue
        yield number, line
    if active:
        raise DesignError(f"{relative}:{active[2]}: unclosed fenced code block")


def headings(lines, relative):
    result = []
    for number, line in lines:
        match = ATX.fullmatch(line)
        if not match:
            continue
        label = re.sub(r"[ \t]+#+[ \t]*$", "", match[2] or "").strip()
        if not label:
            raise DesignError(f"{relative}:{number}: heading has no title")
        result.append((number, len(match[1]), label))
    return result


def check_headings(lines, relative, title):
    found = headings(lines, relative)
    h1 = [(level, label) for _, level, label in found if level == 1]
    if not found or found[0][1] != 1 or h1 != [(1, title)]:
        raise DesignError(f"{relative}: expected one leading H1 titled {title!r}")
    if relative == DESIGN:
        numbers = []
        for _, level, label in found:
            if level == 2:
                match = re.fullmatch(r"([1-9][0-9]*)\. .+", label)
                numbers.append(match[1] if match else "?")
        if numbers != [str(number) for number in range(1, 12)]:
            detail = ", ".join(numbers) if numbers else "none"
            raise DesignError(f"{relative}: expected H2 sections 1 through 11 in order; got {detail}")


def check(root):
    for relative, title in (
        (DESIGN, "Quotient Design Plan"),
        (DECISION, "ADR 0001: Try Blood's UI before the Flutter fallback"),
    ):
        lines = list(prose_lines(read_document(root, relative), relative))
        check_headings(lines, relative, title)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT, help="repository or isolated fixture root")
    args = parser.parse_args()
    try:
        check(args.root.resolve(strict=True))
    except (OSError, ValueError) as error:
        print(f"Design check: {error}", file=sys.stderr)
        return 1
    print("Design check: required documents and headings are valid")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
