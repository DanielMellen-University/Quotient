# Blood toolchain pin

The workspace and CI use [Blood 0.0.21][release]. The [bootstrap helper](../scripts/install-blood.sh) fetches the upstream installer from the
[release tag's commit][revision] and checks its Git blob ID before running
it. It checks the Linux x86-64 archive against the recorded SHA-256 from
the release asset metadata, then passes that same digest to the installer
for verification before extraction. The helper only installs to a new
directory and does not select a global default.

The test runner additionally needs Clang 19, the WASM linker from LLD 19,
Python 3 and Node.js 22. Compiler package revisions may vary between Linux
distributions; the workflow prints both LLVM versions and tests both
compiled entry points. Blood and its archive are the exact pins. The engine
has no downloaded package dependencies, and its checks disable automatic
compiler downloads.

Release WASM builds use Binaryen 120. `scripts/optimize-wasm.py --fetch`
downloads the pinned Node distribution and verifies its SHA-256 before
extracting it into `build/tools/`. The engine checks fetch it before switching
to offline mode, and the cache is reused by later builds. The optimizer runs
with `-Os --converge`.

When upgrading Blood, verify that the official tag, installer blob, and
release archive digest are for the same version. Update the pins together
in the installer, workspace, check script, README, and CI labels. Rerun the
native and no-import WASM smoke before updating any UI dependencies.

[release]: https://github.com/anomalyco/blood/releases/tag/v0.0.21
[revision]: https://github.com/anomalyco/blood/tree/37743b769c9addf5c6ed0357caede6d6e8979992
