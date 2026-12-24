#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 || $(uname -sm) != "Linux x86_64" ]]; then
  echo "usage (Linux x86_64): bash scripts/install-blood.sh NEW_TOOLCHAIN_DIR" >&2
  exit 2
fi

version=0.0.21
upstream=anomalyco/blood
revision=37743b769c9addf5c6ed0357caede6d6e8979992
installer_blob=d651d7114f979a45a6c423b0840e838fb64cc187
archive="blood-$version-linux-x86_64.tar.gz"
archive_sha=d04da5052614a835d88a8b8f8e6a49d1a0351bdb8d20b0428f71d397247ab53c

# Keep the downloaded source, archive, installer temporary files and HOME isolated.
tmp=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/quotient-blood.XXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
mkdir -- "$tmp/home" "$tmp/tmp"
if [[ -e "$1" || -L "$1" ]]; then
  echo "Refusing to reuse an existing toolchain path: $1" >&2
  exit 2
fi

fetch() {
  curl -q --proto '=https' --tlsv1.2 --fail --silent --show-error --location \
    --max-redirs 5 --connect-timeout 20 --max-time 240 --retry 2 --output "$2" -- "$1"
}
fetch "https://raw.githubusercontent.com/$upstream/$revision/tools/install/install.sh" "$tmp/install.sh"
if [[ $(git hash-object "$tmp/install.sh") != "$installer_blob" ]]; then
  echo "Pinned Blood installer blob mismatch" >&2
  exit 1
fi
fetch "https://github.com/$upstream/releases/download/v$version/$archive" "$tmp/$archive"
printf '%s  %s\n' "$archive_sha" "$archive" > "$tmp/SHA256SUMS.txt"
(cd -- "$tmp" && sha256sum -c SHA256SUMS.txt)

mkdir -- "$1"
root=$(cd -- "$1" && pwd -P)
env -i PATH="$PATH" HOME="$tmp/home" TMPDIR="$tmp/tmp" sh "$tmp/install.sh" \
  --repo "$upstream" --version "$version" --root "$root" \
  --archive "$tmp/$archive" --checksums "$tmp/SHA256SUMS.txt" --no-default
