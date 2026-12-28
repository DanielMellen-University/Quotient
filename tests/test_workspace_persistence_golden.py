#!/usr/bin/env python3
"""Render and verify Notebooks & History drawer SVG goldens (QT-094).

The draw-command snapshots are pinned in ui/workspace_persistence_tests.blood
against quotient_ui.workspace_persistence.golden_drawer, which shows the
slide-over drawer open on Notebooks with two saved notebooks and two pinned
solutions. This script reads those pinned snapshots, checks every color
against ui/design.blood, and renders or checks
ui/goldens/workspace-persistence-<theme>.svg. Pass --write to regenerate
the SVGs.

It also runs a real temp-dir file round trip through the Blood filesystem
backend. The ui package declares no filesystem capability, so this script
copies the workspace sources to a temporary directory, grants the copy
test-only filesystem access, and runs a Blood test that saves and reloads
the workspace under <temp>/.local/share/quotient/. $HOME is never touched.
"""
import html
import re
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GOLDENS = ROOT / "ui" / "goldens"
DESIGN = ROOT / "ui" / "design.blood"
TESTS = ROOT / "ui" / "workspace_persistence_tests.blood"

FONT_UI = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
FONT_MATH = "STIX Two Math, STIX Two Text, Cambria Math, serif"
FONT_MONO = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
FONTS = {"ui": FONT_UI, "math": FONT_MATH, "mono": FONT_MONO}
THEMES = ("light", "dark")


def design_colors():
    text = DESIGN.read_text()
    return {f"#{v.upper()}" for v in re.findall(r"ui\.Color\.from_rgb\(0x([0-9a-fA-F]{6})u32", text)}


def pinned_snapshot(tests, theme):
    m = re.search(
        rf'test "golden drawer {theme} snapshot matches" \{{\s*provide \{{ std\.sys\.MemFs \}} \{{\s*let golden = r##"(.*?)"##',
        tests,
        re.S,
    )
    assert m, f"missing pinned {theme} snapshot in ui/workspace_persistence_tests.blood"
    return m.group(1)


def render_svg(commands, theme):
    lines = commands.strip().splitlines()
    m = re.match(
        r"(light|dark) notebooks=([0-9]+) pinned=([0-9]+) history=([0-9]+) scene=([0-9.]+)x([0-9.]+)$",
        lines[0],
    )
    assert m, f"bad header: {lines[0]}"
    assert m.group(1) == theme, f"header theme {m.group(1)} is not {theme}"
    assert (m.group(2), m.group(3), m.group(4)) == ("2", "2", "2"), f"unexpected counts: {lines[0]}"
    w, h = m.group(5), m.group(6)
    body = []
    for line in lines[1:]:
        if not line:
            continue
        if line.startswith("ui_rect "):
            _, x, y, rw, rh, rx, fill, stroke = line.split(" ")
            rx_attr = f' rx="{rx}"' if float(rx) > 0.0 else ""
            stroke_attr = f' stroke="{stroke}" stroke-width="1"' if stroke != "none" else ""
            body.append(f'<rect x="{x}" y="{y}" width="{rw}" height="{rh}"{rx_attr} fill="{fill}"{stroke_attr}/>')
        elif line.startswith("ui_text "):
            mt = re.match(r'^ui_text ([0-9.]+) ([0-9.]+) ([0-9.]+) (#[0-9A-F]{6}) (\w+) "(.*)"$', line)
            assert mt, f"bad ui_text line: {line}"
            x, y, size, fill, role, label = mt.groups()
            body.append(
                f'<text x="{x}" y="{y}" font-family="{FONTS[role]}" font-size="{size}" '
                f'fill="{fill}">{html.escape(label)}</text>'
            )
        else:
            raise AssertionError(f"unknown draw command: {line}")
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" data-theme="{theme}">\n'
        + "\n".join(body)
        + "\n</svg>\n"
    )


REAL_FS_TEST = "real temp dir file round trip restores the workspace"

REAL_FS_SOURCE = r'''
namespace quotient_ui.workspace_persistence_real_fs_tests

test "real temp dir file round trip restores the workspace" {
    provide { std.sys.Host } {
        let dir = std.sys.Env.var("QT094_DATA_DIR") ?? ""
        assert !dir.is_empty()
        let b = quotient_ui.workspace_persistence.file_backend(dir)
        let s = quotient_ui.workspace_state.new_workspace()
        let a = quotient_ui.workspace_state.add_expression(mut s, "y = a x^2")
        let _ = quotient_ui.workspace_state.add_expression(mut s, "y = sin(x)")
        let _ = quotient_ui.workspace_state.set_expression_cursor(mut s, a, 3u64)
        let _ = quotient_ui.workspace_state.set_slider(mut s, "a", 2.5)
        quotient_ui.workspace_state.record_solve(mut s, "x^2 - 5x + 6 = 0", "solve", "x = 2, x = 3", true)
        let _ = quotient_ui.workspace_state.switch_tab(mut s, quotient_ui.workspace_state.WorkspaceTab.Solve)
        let v = s.viewport
        v.x_min = -4.0
        v.x_max = 6.0
        v.y_min = -2.5
        v.y_max = 5.0
        quotient_ui.workspace_state.set_viewport(mut s, v)
        let pins: Vec<quotient_ui.workspace_persistence.PinnedSolution> = [quotient_ui.workspace_persistence.PinnedSolution { input: "x^2 - 5x + 6 = 0", result: "x = 2, x = 3" }]

        let timer = quotient_ui.workspace_persistence.autosave_with_delay(4u64)
        quotient_ui.workspace_persistence.mark_changed(mut timer, 0u64)
        assert !quotient_ui.workspace_persistence.autosave_tick(mut timer, mut b, s, pins, 3u64)
        assert quotient_ui.workspace_persistence.autosave_tick(mut timer, mut b, s, pins, 4u64)
        let saved = std.path.join(dir, "quotient.workspace.json")
        assert std.sys.Fs.exists(saved)?
        let on_disk = std.sys.Fs.read_text(saved)?
        assert on_disk.contains("\"active_tab\":\"solve\"")

        let fresh = quotient_ui.workspace_persistence.start_session(move quotient_ui.workspace_persistence.file_backend(dir), false)
        assert quotient_ui.workspace_state.same_snapshot(quotient_ui.workspace_state.snapshot(s), quotient_ui.workspace_state.snapshot(fresh.workspace))
        assert fresh.workspace.expressions[0].cursor == 3u64
        assert fresh.workspace.sliders[0].value == 2.5
        assert fresh.workspace.active_tab == quotient_ui.workspace_state.WorkspaceTab.Solve
        assert fresh.workspace.viewport.x_min == -4.0 && fresh.workspace.viewport.y_max == 5.0
        assert fresh.pinned.len() == 1u64 && fresh.pinned[0].result == "x = 2, x = 3"

        let id = quotient_ui.workspace_persistence.save_notebook(mut b, "Quadratics", s, pins, 1u64) ?? ""
        assert id == "nb-1"
        assert std.sys.Fs.exists(std.path.join(dir, "notebook.nb-1.json"))?
        assert quotient_ui.workspace_persistence.rename_notebook(mut b, id.clone(), "Algebra")
        assert quotient_ui.workspace_persistence.list_notebooks(b)[0].name == "Algebra"
        let opened = quotient_ui.workspace_persistence.open_notebook(b, id.clone())
        assert opened is .Some(_)
        if opened is .Some(doc) {
            assert quotient_ui.workspace_persistence.restore(doc).viewport.x_max == 6.0
        }
        assert quotient_ui.workspace_persistence.delete_notebook(mut b, id.clone())
        assert !std.sys.Fs.exists(std.path.join(dir, "notebook.nb-1.json"))?
    }
}
'''


def check_real_temp_dir_round_trip():
    """Run the Blood filesystem backend against a real temporary directory."""
    import os
    import shutil
    import subprocess

    blood = shutil.which("blood")
    assert blood, "blood is not on PATH"
    with tempfile.TemporaryDirectory(prefix="quotient-qt094-real-fs-") as tmp:
        copy = Path(tmp) / "src"
        copy.mkdir()
        for name in ("ui", "engine", "bench", "packs"):
            shutil.copytree(ROOT / name, copy / name, ignore=shutil.ignore_patterns(".blood"))
        for name in ("workspace.blood", "package.lock"):
            shutil.copy2(ROOT / name, copy / name)
        manifest = copy / "ui" / "package.blood"
        text = manifest.read_text()
        assert "caps: []" in text and "test_caps" not in text
        manifest.write_text(text.replace("caps: []", "caps: []\n    test_caps: [.Fs, .Env]", 1))
        (copy / "ui" / "workspace_persistence_real_fs_tests.blood").write_text(REAL_FS_SOURCE)
        env = dict(os.environ)
        env.update({"BLOOD_TOOLCHAIN_AUTO": "0", "BLOOD_CALLS": "off", "BLOOD_NO_VERDICT_CACHE": "1"})
        data_dir = Path(tmp) / "home" / ".local" / "share" / "quotient"
        env["QT094_DATA_DIR"] = str(data_dir)
        env["BLOOD_CC"] = str(ROOT / "scripts" / "clang-ui.py")
        if (ROOT / ".blood").exists():
            shutil.copytree(ROOT / ".blood", copy / ".blood", symlinks=True)
        run = subprocess.run(
            [blood, "test", "--engine", "native", "--show-output", "ui/workspace_persistence_real_fs_tests.blood"],
            cwd=copy, env=env, capture_output=True, text=True, timeout=600,
        )
        out = run.stdout + run.stderr
        ok = re.search(r"^ok listed=0 picked=1 executed=1 passed=1 failed=0 skipped=0 refused=0\s*$", out, re.M)
        direct = f"quotient_ui.workspace_persistence_real_fs_tests.{REAL_FS_TEST} (depth 0, Direct) native" in out
        if run.returncode != 0 or not ok or not direct:
            print(out)
            raise AssertionError("real temp-dir file round trip failed")
        assert (data_dir / "quotient.workspace.json").is_file(), "auto-save file was not written to the temp dir"
        assert (data_dir / "quotient.notebooks.json").is_file(), "notebook index was not written to the temp dir"
        print("workspace persistence real temp-dir file round trip: executed=1 passed=1 failed=0 skipped=0 refused=0")


def main():
    write = "--write" in sys.argv[1:]
    colors = design_colors()
    tests = TESTS.read_text()
    failed = False
    for theme in THEMES:
        svg_path = GOLDENS / f"workspace-persistence-{theme}.svg"
        commands = pinned_snapshot(tests, theme)
        assert commands.startswith(f"{theme} notebooks="), f"bad header for {theme}"
        for color in re.findall(r"#[0-9A-F]{6}", commands):
            assert color in colors, f"{color} in the {theme} snapshot is not a ui/design.blood token"
        expected = render_svg(commands, theme)
        if write:
            svg_path.write_text(expected)
            print(f"wrote {svg_path.relative_to(ROOT)}")
            svg = expected
        else:
            svg = svg_path.read_text() if svg_path.exists() else ""
            if svg != expected:
                print(f"golden drift: {svg_path.relative_to(ROOT)}")
                failed = True
        for label in ("Notebooks &amp; History", "Close", "Notebooks", "History", "Notebook name", "Save",
                      "Quadratics", "Polar roses", "Pinned solutions", "Unpin",
                      "x^2 - 5x + 6 = 0 : x = 2, x = 3", "d/dx x^3 : 3x^2", "Active tab: Solve"):
            assert f">{label}</text>" in svg, f"missing {label} in {svg_path.relative_to(ROOT)}"
        assert svg.count(">Open</text>") == 2, f"expected two Open buttons in {svg_path.relative_to(ROOT)}"
        assert svg.count(">Delete</text>") == 2, f"expected two Delete buttons in {svg_path.relative_to(ROOT)}"
        assert svg.count("<rect") >= 15, f"missing drawer panels and buttons in {svg_path.relative_to(ROOT)}"
    check_real_temp_dir_round_trip()
    if failed:
        return 1
    print("workspace persistence goldens match ui/design.blood tokens (Notebooks & History drawer, light and dark)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
