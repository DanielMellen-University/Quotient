#!/usr/bin/env python3
"""Web host shortcut checks: Alt+1 and Alt+2 reach the shell (QT-011)."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOST = (ROOT / "ui/web/host/host.js").read_text()


def test_focused_controls_forward_alt_digits():
    assert "const altTabDigit = e =>" in HOST
    assert "if (!e.repeat) send(ev.key, 4, altDigit)" in HOST
    handler = HOST.split("const onKeyDown = e => {", 1)[1]
    # The Alt chord is handled before the blanket modifier drop.
    assert handler.index("altTabDigit(e)") < handler.index("e.metaKey || e.altKey || e.ctrlKey")


def test_page_focus_forwards_alt_digits():
    assert "Alt+1 / Alt+2 tab shortcuts while focus is on the page" in HOST
    page = HOST.split("while focus is on the page.", 1)[1]
    assert "if (!e.repeat) send(ev.key, 4," in page.split("return", 1)[0]
    # Focused controls are handled by the access keydown handler only.
    guard = HOST.split("while focus is on the page.", 1)[0].rsplit("if (!e.defaultPrevented", 1)[1]
    assert "!(access.contains(e.target) || accessOverlay.contains(e.target))" in guard


def test_alt_digits_match_physical_keys_only_without_other_modifiers():
    helper = HOST.split("const altTabDigit = e => {", 1)[1].split("}", 1)[0]
    for code in ("Digit1", "Numpad1", "Digit2", "Numpad2"):
        assert code in helper, code
    assert "e.metaKey || e.ctrlKey || e.shiftKey" in helper
    sends = re.findall(r"send\(ev\.key, 4,", HOST)
    assert len(sends) == 2, sends


if __name__ == "__main__":
    test_focused_controls_forward_alt_digits()
    test_page_focus_forwards_alt_digits()
    test_alt_digits_match_physical_keys_only_without_other_modifiers()
    print("web host shortcut tests passed")
