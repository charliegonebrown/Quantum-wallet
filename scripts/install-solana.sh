#!/usr/bin/env bash
# Installs the Solana tools at a pinned version from Anza's GitHub release,
# and checks the download against a pinned hash before anything in it runs.
# The SBF compiler comes with it, so the programs' toolchain is pinned too.
#
#   SOLANA_VERSION=4.3.0 scripts/install-solana.sh
set -euo pipefail
declare -A PINNED=(
  [4.3.0]=c97289a8abb1d0efb497d8b5cb285baabd9b7f8ea6647f5d145c5dc8ff3611e8
)
version="${SOLANA_VERSION:?Set SOLANA_VERSION}"
expected="${PINNED[$version]:?No pinned hash for Solana $version: add one to scripts/install-solana.sh}"
archive="${RUNNER_TEMP:-/tmp}/solana-$version.tar.bz2"
curl -sSfL --retry 3 -o "$archive" "https://github.com/anza-xyz/agave/releases/download/v$version/solana-release-x86_64-unknown-linux-gnu.tar.bz2"
actual=$(sha256sum "$archive" | cut -c1-64)
if [ "$actual" != "$expected" ]; then
  echo "::error::The Solana $version download doesn't match its pinned hash ($actual)"
  exit 1
fi
mkdir -p "$HOME/solana-$version"
tar -xjf "$archive" -C "$HOME/solana-$version"
echo "$HOME/solana-$version/solana-release/bin" >> "${GITHUB_PATH:-/dev/null}"
echo "Solana $version installed, hash checked."
