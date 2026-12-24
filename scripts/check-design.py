"""Bounded checks for the Quotient design and decision records."""

import argparse
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urlsplit


DEFAULT_ROOT = Path(__file__).resolve().parents[1]
DESIGN = Path("docs/DESIGN.md")
DECISION = Path("docs/adr/0001-blood-ui-and-flutter-fallback.md")
MAX_BYTES = 128 * 1024
MAX_LINE = 4096
MAX_ANCHOR_DOCUMENTS = 16
FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")
ATX = re.compile(r"^ {0,3}(#{1,6})(?:[ \t]+(.*)|$)")

INLINE_LINK = re.compile(r"(?<!\\)\[[^\[\]\n]+\]\([ \t]*")
TARGET = r'(?:<([^<>]+)>|([^\s()<>]+))'
OPTIONAL_TITLE = r"""(?:[ \t]+(?:"[^"]*"|'[^']*'))?"""
INLINE_END = re.compile(TARGET + OPTIONAL_TITLE + r"[ \t]*\)")

REFERENCE_LABEL = re.compile(r"^ {0,3}\[([^\[\]^\n]+)\]:[ \t]*")
REFERENCE_END = re.compile(TARGET + OPTIONAL_TITLE + r"[ \t]*$")
FULL_REFERENCE = re.compile(r"(?<!\\)\[([^\[\]\n]+)\]\[([^\[\]\n]*)\]")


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
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError as error:
        raise DesignError(f"{relative}: expected UTF-8 Markdown") from error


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


def without_inline_code(line):
    """Mask paired backtick runs without searching the same suffix repeatedly."""
    runs = list(re.finditer(r"\x60+", line))
    future = {}
    matches = {}
    for index in range(len(runs) - 1, -1, -1):
        length = len(runs[index][0])
        if length in future:
            matches[index] = future[length]
        future[length] = index
    index = end = 0
    parts = []
    while index < len(runs):
        if index not in matches:
            index += 1
            continue
        close = matches[index]
        start = runs[index].start()
        parts.append(line[end:start])
        end = runs[close].end()
        parts.append(" " * (end - start))
        index = close + 1
    parts.append(line[end:])
    return "".join(parts)


def markdown_anchors(root, target, cache):
    """Recognize simple GitHub-style anchors for ATX headings."""
    if target not in cache:
        if len(cache) >= MAX_ANCHOR_DOCUMENTS:
            raise DesignError(f"anchor checks exceed {MAX_ANCHOR_DOCUMENTS} distinct Markdown targets")
        relative = target.relative_to(root)
        result = set()
        next_suffix = {}
        for _, _, label in headings(prose_lines(read_document(root, relative), relative), relative):
            base = re.sub(r"[^\w -]", "", label.lower()).strip().replace(" ", "-")
            if not base:
                continue
            anchor = base
            suffix = next_suffix.get(base, 1)
            while anchor in result:
                anchor = f"{base}-{suffix}"
                suffix += 1
            next_suffix[base] = suffix
            result.add(anchor)
        cache[target] = result
    return cache[target]


def check_destination(root, relative, number, destination, anchor_cache):
    location = f"{relative}:{number}"
    if any(ord(char) < 32 or ord(char) == 127 for char in destination) or "\\" in destination:
        raise DesignError(f"{location}: malformed link destination {destination!r}")
    try:
        parsed = urlsplit(destination)
        if parsed.scheme:
            if (parsed.scheme not in {"http", "https"} or not parsed.hostname
                    or parsed.username is not None or parsed.password is not None
                    or any(char.isspace() for char in destination)):
                raise ValueError("expected an HTTP(S) URL without credentials")
            _ = parsed.port
            return
        if parsed.netloc or parsed.path.startswith("/"):
            raise ValueError("expected a repository-relative link")
        path = unquote(parsed.path, errors="strict")
        fragment = unquote(parsed.fragment, errors="strict")
        if path.startswith("/") or "\\" in path or any(ord(char) < 32 or ord(char) == 127 for char in path):
            raise ValueError("expected a repository-relative path without control characters")
    except (ValueError, UnicodeError) as error:
        raise DesignError(f"{location}: malformed link {destination!r}: {error}") from error
    target = (root / relative.parent / path).resolve() if path else (root / relative).resolve()
    if not target.is_relative_to(root):
        raise DesignError(f"{location}: link leaves the repository: {destination!r}")
    if not target.exists():
        raise DesignError(f"{location}: missing link target {destination!r}")
    if fragment and target.suffix.lower() in {'.md', '.markdown'}:
        if fragment not in markdown_anchors(root, target, anchor_cache):
            raise DesignError(f"{location}: missing heading anchor {destination!r}")


def reference_key(label):
    return " ".join(label.split()).casefold()


def check_links(root, relative, lines, anchor_cache):
    references = set()
    uses = []
    for number, line in lines:
        cleaned = without_inline_code(line)
        label = REFERENCE_LABEL.match(cleaned)
        if label:
            tail = REFERENCE_END.match(cleaned, label.end())
            if not tail:
                raise DesignError(f"{relative}:{number}: malformed Markdown reference definition")
            key = reference_key(label[1])
            if not key or key in references:
                raise DesignError(f"{relative}:{number}: empty or duplicate Markdown reference {label[1]!r}")
            references.add(key)
            check_destination(root, relative, number, tail[1] or tail[2], anchor_cache)
            continue
        for link in INLINE_LINK.finditer(cleaned):
            tail = INLINE_END.match(cleaned, link.end())
            if not tail:
                raise DesignError(f"{relative}:{number}: malformed inline Markdown link")
            check_destination(root, relative, number, tail[1] or tail[2], anchor_cache)
        for use in FULL_REFERENCE.finditer(cleaned):
            uses.append((number, use[2] or use[1]))
    for number, label in uses:
        if reference_key(label) not in references:
            raise DesignError(f"{relative}:{number}: undefined Markdown reference {label!r}")


def check(root):
    anchor_cache = {}
    for relative, title in (
        (DESIGN, "Quotient Design Plan"),
        (DECISION, "ADR 0001: Try Blood's UI before the Flutter fallback"),
    ):
        lines = list(prose_lines(read_document(root, relative), relative))
        check_headings(lines, relative, title)
        check_links(root, relative, lines, anchor_cache)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT, help="repository or isolated fixture root")
    args = parser.parse_args()
    try:
        check(args.root.resolve(strict=True))
    except (OSError, ValueError) as error:
        print(f"Design check: {error}", file=sys.stderr)
        return 1
    print("Design check: required headings and links are valid")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
